import os
import json
import uuid
from datetime import datetime
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from tinydb import TinyDB, Query
from pydantic import BaseModel
from openai import OpenAI
import chromadb
from dotenv import load_dotenv

load_dotenv()

app = FastAPI()

DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS)
    return [origin.strip() for origin in raw.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# load clients & DBs
timeline_db = TinyDB(os.getenv("TIMELINE_DB_PATH", "timeline.json"))
patient_db = TinyDB(os.getenv("PATIENT_DB_PATH", "patient_data.json"))
conversations_t = patient_db.table("conversations")
notes_t = patient_db.table("notes")
access_requests_t = patient_db.table("access_requests")
openai = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
chroma = chromadb.PersistentClient(path=os.getenv("CHROMA_DB_PATH", "./chroma_db"))
collection = chroma.get_or_create_collection(name="health_records")

class Q(BaseModel):
    question: str

class ChatPayload(BaseModel):
    question: str
    conversation_id: str | None = None
    workspace_id: str = "personal"
    patient_id: str = "self"
    viewer_role: str = "patient"

class ClinicAccessRequestPayload(BaseModel):
    clinic_name: str
    event_id: str
    reason: str = ""
    requested_scope: str = "record_review"

class AccessDecisionPayload(BaseModel):
    decision: str

class ClinicRecordQueryPayload(BaseModel):
    clinic_name: str
    question: str

# Anatomical body areas (specific parts for body diagram)
SUMMARY_TO_BODY = {
    "head": ["head", "headache", "skull", "brain", "mri brain", "ct head", "head ct", "sinus", "face", "facial"],
    "brain": ["brain", "mri brain", "ct brain", "head ct", "headache", "neurolog"],
    "eye": ["eye", "vision", "ocular", "retina", "glaucoma"],
    "ear": ["ear", "hearing", "otolaryngologist", "ent", "tympanic"],
    "neck": ["neck", "cervical", "thyroid", "throat"],
    "shoulder": ["shoulder", "rotator cuff", "clavicle"],
    "chest": ["chest", "thorax", "rib", "breast", "x-ray chest", "chest x-ray"],
    "heart": ["heart", "cardiac", "ecg", "echocardiogram", "cardiovascular"],
    "lungs": ["lung", "pulmonary", "respiratory", "copd", "asthma", "breath"],
    "spine": ["spine", "spinal", "back", "vertebra", "disc", "lumbar", "thoracic spine", "cervical spine"],
    "abdomen": ["abdomen", "abdominal", "belly", "gi ", "colon", "intestine"],
    "liver": ["liver", "hepatic", "alt", "ast", "jaundice"],
    "stomach": ["stomach", "gastric", "gerd", "ulcer", "endoscopy"],
    "kidney": ["kidney", "renal", "dialysis", "creatinine", "urinary"],
    "pelvis": ["pelvis", "pelvic", "hip bone", "sacrum"],
    "hip": ["hip", "hip joint", "hip pain"],
    "elbow": ["elbow", "ulnar", "tennis elbow"],
    "wrist": ["wrist", "carpal", "carpal tunnel"],
    "hand": ["hand", "finger", "thumb", "hand pain"],
    "thigh": ["thigh", "femur", "quadriceps", "hamstring"],
    "knee": ["knee", "knee joint", "acl", "meniscus", "patella", "orthopedic", "knee evaluation", "knee pain"],
    "ankle": ["ankle", "talus", "ankle sprain"],
    "foot": ["foot", "heel", "plantar", "bunion", "toe", "lower extremity"],
    "general": ["covid", "physical", "vaccination", "referral", "ambulatory", "summary", "cbc", "blood test", "lab"],
}

def _body_areas_for_summary(summary: str) -> list:
    s = summary.lower()
    out = []
    for area, keywords in SUMMARY_TO_BODY.items():
        if any(k in s for k in keywords):
            out.append(area)
    return out if out else ["general"]

def _category_for_summary(summary: str) -> str:
    s = summary.lower()
    if any(x in s for x in ["blood", "cbc", "lab", "test result"]): return "Lab Results"
    if any(x in s for x in ["ct", "mri", "x-ray", "scan", "imaging"]): return "Imaging"
    if any(x in s for x in ["evaluation", "consultation", "referral", "visit", "exam"]): return "Consultation"
    if any(x in s for x in ["covid", "history", "summary", "ambulatory"]): return "History & Records"
    return "General"

def _doctor_for_summary(summary: str, source_file: str) -> str:
    s = summary.lower()
    if "orthopedic" in s or "knee" in s: return "Orthopedist"
    if "head" in s or "headache" in s or "ct head" in s: return "Neurologist / Imaging"
    if "blood" in s or "cbc" in s: return "Primary Care / Lab"
    if "otolaryngologist" in s or "ent" in s: return "ENT Specialist"
    if "referral" in s: return "Referred Specialist"
    return "Primary Care"

def _location_from_source(source_file: str) -> str:
    if not source_file: return "Medical Facility"
    s = source_file.lower()
    if "saint" in s or "francis" in s: return "Saint Francis"
    if "jackson" in s: return "Jackson"
    if "mychart" in s: return "MyChart / Portal"
    return "Medical Facility"

# Imaging: check if an image file exists for an event (same base name in records/)
RECORDS_DIR = os.getenv("RECORDS_DIR", "records")
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".gif", ".bmp", ".dcm", ".webp")

def _imaging_type(summary: str) -> str:
    s = summary.lower()
    if "ct" in s: return "CT"
    if "mri" in s: return "MRI"
    if "x-ray" in s or "xray" in s: return "X-Ray"
    if "ultrasound" in s: return "Ultrasound"
    if "scan" in s: return "Scan"
    return "Imaging"

def _find_image_for_event(source_file: str):
    """If an image file exists in records/ with same base name as source_file, return (True, filename)."""
    if not source_file:
        return False, None
    base_name = os.path.splitext(source_file)[0]
    if not os.path.isdir(RECORDS_DIR):
        return False, None
    for ext in IMAGE_EXTENSIONS:
        candidate = base_name + ext
        path = os.path.join(RECORDS_DIR, candidate)
        if os.path.isfile(path):
            return True, candidate
    # Also check if source_file itself is an image
    if source_file.lower().endswith(IMAGE_EXTENSIONS):
        path = os.path.join(RECORDS_DIR, source_file)
        if os.path.isfile(path):
            return True, source_file
    return False, None

def _sort_key(event):
    date = event.get("date", "unknown")
    return "00000000" if date == "unknown" else date

def _serialize_event(event: dict, include_imaging: bool = False) -> dict:
    summary = event.get("summary", "")
    source_file = event.get("source_file", "")
    payload = {
        "event_id": event.get("event_id"),
        "date": event.get("date", "unknown"),
        "summary": summary,
        "body_areas": _body_areas_for_summary(summary),
        "category": _category_for_summary(summary),
        "doctor": _doctor_for_summary(summary, source_file),
        "location": _location_from_source(source_file),
    }
    if include_imaging:
        has_image, _ = _find_image_for_event(source_file)
        payload.update({
            "imaging_type": _imaging_type(summary),
            "has_image": has_image,
        })
    return payload

def _sorted_serialized_events() -> list:
    events = sorted(timeline_db.all(), key=_sort_key, reverse=True)
    return [_serialize_event(event) for event in events]

def _get_raw_event(event_id: str):
    return next((event for event in timeline_db.all() if event.get("event_id") == event_id), None)

def _discoverable_record(event: dict, clinic_name: str | None = None) -> dict:
    serialized = _serialize_event(event, include_imaging=True)
    category = serialized.get("category", "Record")
    record_label = (
        f"{serialized['imaging_type']} record available"
        if category == "Imaging"
        else f"{category} record available"
    )
    status = "not_requested"
    request_id = None
    if clinic_name:
        latest = _latest_access_request(event.get("event_id"), clinic_name)
        if latest:
            status = latest.get("status", "pending")
            request_id = latest.get("id")
    return {
        "event_id": serialized["event_id"],
        "date": serialized["date"],
        "category": serialized["category"],
        "doctor": serialized["doctor"],
        "location": serialized["location"],
        "body_areas": serialized["body_areas"],
        "record_label": record_label,
        "imaging_type": serialized.get("imaging_type"),
        "has_image": serialized.get("has_image", False),
        "access_status": status,
        "latest_request_id": request_id,
    }

def _latest_access_request(event_id: str, clinic_name: str):
    Access = Query()
    requests = access_requests_t.search(
        (Access.event_id == event_id) & (Access.clinic_name == clinic_name)
    )
    if not requests:
        return None
    requests.sort(key=lambda item: item.get("requested_at", ""), reverse=True)
    return requests[0]

def _approved_request(event_id: str, clinic_name: str):
    latest = _latest_access_request(event_id, clinic_name)
    if latest and latest.get("status") == "approved":
        return latest
    return None

def _serialize_access_request(request: dict) -> dict:
    event = _get_raw_event(request.get("event_id"))
    discoverable = _discoverable_record(event, request.get("clinic_name")) if event else None
    approved_record = _serialize_event(event, include_imaging=True) if event and request.get("status") == "approved" else None
    return {
        "id": request.get("id"),
        "clinic_name": request.get("clinic_name"),
        "event_id": request.get("event_id"),
        "requested_scope": request.get("requested_scope"),
        "reason": request.get("reason", ""),
        "status": request.get("status", "pending"),
        "requested_at": request.get("requested_at", ""),
        "decided_at": request.get("decided_at", ""),
        "record": approved_record or discoverable,
    }

def _ask_llm_for_record(event_id: str, question: str) -> str:
    resp = openai.embeddings.create(
        model="text-embedding-3-small",
        input=question
    )
    query_embedding = resp.data[0].embedding
    hits = collection.query(
        query_embeddings=[query_embedding],
        n_results=5,
        where={"event_id": event_id}
    )
    context = "\n---\n".join(hits['documents'][0])
    prompt = f"You are a medical assistant. Context:\n{context}\nQuestion: {question}"
    resp = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=[{"role": "user", "content": prompt}]
    )
    return resp.choices[0].message.content

@app.get("/imaging")
def get_imaging():
    """List all imaging studies with has_image and download info."""
    events = timeline_db.all()
    imaging_events = []
    for e in events:
        cat = _category_for_summary(e.get("summary", ""))
        if cat != "Imaging":
            continue
        imaging_events.append(_serialize_event(e, include_imaging=True))
    imaging_events.sort(key=_sort_key, reverse=True)
    return imaging_events

@app.get("/imaging/{event_id}/download")
def download_imaging_image(event_id: str):
    """Serve the image file for this imaging event if it exists."""
    events = timeline_db.all()
    event = next((e for e in events if e.get("event_id") == event_id), None)
    if not event or _category_for_summary(event.get("summary", "")) != "Imaging":
        raise HTTPException(status_code=404, detail="Imaging record not found")
    has_image, image_filename = _find_image_for_event(event.get("source_file", ""))
    if not has_image or not image_filename:
        raise HTTPException(status_code=404, detail="No image file available for this study")
    path = os.path.join(RECORDS_DIR, image_filename)
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Image file not found")
    return FileResponse(path, filename=image_filename, media_type="application/octet-stream")

@app.get("/timeline")
def get_timeline():
    return _sorted_serialized_events()

@app.get("/body-areas")
def get_body_areas():
    """Aggregate events by body area for the body diagram (problem zones)."""
    events = timeline_db.all()
    area_to_events = {}
    for e in events:
        serialized = _serialize_event(e)
        areas = _body_areas_for_summary(e.get("summary", ""))
        for a in areas:
            area_to_events.setdefault(a, []).append(serialized)
    return [{"area": k, "events": v} for k, v in area_to_events.items()]

@app.get("/doctors")
def get_doctors():
    events = timeline_db.all()
    by_doctor = {}
    for e in events:
        serialized = _serialize_event(e)
        d = _doctor_for_summary(e.get("summary", ""), e.get("source_file", ""))
        by_doctor.setdefault(d, []).append(serialized)
    return [{"name": k, "events": v} for k, v in by_doctor.items()]

@app.get("/locations")
def get_locations():
    events = timeline_db.all()
    by_loc = {}
    for e in events:
        serialized = _serialize_event(e)
        loc = _location_from_source(e.get("source_file", ""))
        by_loc.setdefault(loc, []).append(serialized)
    return [{"name": k, "events": v} for k, v in by_loc.items()]

@app.get("/categories")
def get_categories():
    events = timeline_db.all()
    by_cat = {}
    for e in events:
        serialized = _serialize_event(e)
        c = _category_for_summary(e.get("summary", ""))
        by_cat.setdefault(c, []).append(serialized)
    return [{"name": k, "events": v} for k, v in by_cat.items()]

@app.post("/event/{event_id}/query")
def event_query(event_id: str, payload: Q):
    return {"answer": _ask_llm_for_record(event_id, payload.question)}

# ----- Global chat: context from records, imaging, and persistent notes -----

def _build_timeline_summary(events: list, max_items: int = 20) -> str:
    """Short summary of recent timeline events for the prompt."""
    lines = []
    for e in events[:max_items]:
        date = e.get("date", "unknown")
        summary = e.get("summary", "")[:200]
        cat = e.get("category", "")
        lines.append(f"- {date} [{cat}]: {summary}")
    return "\n".join(lines) if lines else "No timeline events on file."

def _build_imaging_summary(events: list) -> str:
    """Summary of imaging studies (dates, types, findings if in summary)."""
    imaging = [e for e in events if _category_for_summary(e.get("summary", "")) == "Imaging"]
    if not imaging:
        return "No imaging studies on file."
    lines = []
    for e in sorted(imaging, key=lambda x: x.get("date", ""), reverse=True)[:15]:
        date = e.get("date", "unknown")
        summary = e.get("summary", "")[:180]
        img_type = _imaging_type(e.get("summary", ""))
        lines.append(f"- {date} ({img_type}): {summary}")
    return "\n".join(lines)

def _build_notes_context(workspace_id: str, patient_id: str) -> str:
    """All stored concerns, visit summaries, analyses, feedback for the prompt."""
    Note = Query()
    all_notes = notes_t.search(
        (Note.workspace_id == workspace_id) & (Note.patient_id == patient_id)
    )
    if not all_notes:
        return "No prior concerns or visit notes on file."
    by_type = {}
    for n in all_notes:
        t = n.get("type", "note")
        by_type.setdefault(t, []).append(n)
    parts = []
    if by_type.get("concern"):
        parts.append("Patient-reported concerns:\n" + "\n".join(
            f"- [{n.get('category', 'general')}] {n.get('content', '')} (recorded {n.get('created_at', '')})"
            for n in sorted(by_type["concern"], key=lambda x: x.get("created_at", ""), reverse=True)[:30]
        ))
    if by_type.get("visit_summary"):
        parts.append("Visit / session summaries:\n" + "\n".join(
            f"- {n.get('content', '')} ({n.get('created_at', '')})"
            for n in sorted(by_type["visit_summary"], key=lambda x: x.get("created_at", ""), reverse=True)[:20]
        ))
    if by_type.get("analysis"):
        parts.append("Clinical notes / analyses:\n" + "\n".join(
            f"- {n.get('content', '')} ({n.get('created_at', '')})"
            for n in sorted(by_type["analysis"], key=lambda x: x.get("created_at", ""), reverse=True)[:20]
        ))
    if by_type.get("feedback"):
        parts.append("Patient feedback (e.g. OTC, follow-up):\n" + "\n".join(
            f"- {n.get('content', '')} ({n.get('created_at', '')})"
            for n in sorted(by_type["feedback"], key=lambda x: x.get("created_at", ""), reverse=True)[:20]
        ))
    return "\n\n".join(parts) if parts else "No prior notes."

def _extract_and_save_notes(user_message: str, assistant_message: str, workspace_id: str, patient_id: str, viewer_role: str):
    """Call LLM to extract concerns, visit summary, feedback; persist to notes."""
    try:
        prompt = """Based on this exchange, extract structured information. Reply with valid JSON only, no markdown.
- "concerns": list of { "text": "...", "category": "headache|pain|medication|general|follow_up" } from what the PATIENT said (e.g. "getting headaches recently").
- "visit_summary": one short sentence summarizing this exchange for the record (e.g. "Discussed headaches; recent MRI clear; advised to track location and OTC use.").
- "feedback": list of any patient feedback (e.g. "took ibuprofen", "feeling better"). If none, use [].

User: """ + user_message[:800] + """

Assistant: """ + assistant_message[:1200] + """

JSON:"""
        resp = openai.chat.completions.create(
            model="gpt-3.5-turbo",
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
        )
        raw = resp.choices[0].message.content.strip()
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        data = json.loads(raw)
        now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
        for c in data.get("concerns", [])[:5]:
            notes_t.insert({
                "type": "concern",
                "category": (c.get("category") or "general").lower().replace(" ", "_")[:32],
                "content": (c.get("text") or "")[:500],
                "created_at": now,
                "workspace_id": workspace_id,
                "patient_id": patient_id,
                "viewer_role": viewer_role,
                "metadata": {},
            })
        if data.get("visit_summary"):
            notes_t.insert({
                "type": "visit_summary",
                "category": "",
                "content": str(data["visit_summary"])[:600],
                "created_at": now,
                "workspace_id": workspace_id,
                "patient_id": patient_id,
                "viewer_role": viewer_role,
                "metadata": {},
            })
        for fb in data.get("feedback", [])[:5]:
            notes_t.insert({
                "type": "feedback",
                "category": "feedback",
                "content": (fb if isinstance(fb, str) else fb.get("text", ""))[:400],
                "created_at": now,
                "workspace_id": workspace_id,
                "patient_id": patient_id,
                "viewer_role": viewer_role,
                "metadata": {},
            })
    except Exception:
        pass  # non-fatal

@app.post("/chat")
def global_query(payload: ChatPayload):
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="question is required")
    if len(question) > 1500:
        raise HTTPException(status_code=400, detail="question is too long")

    # Get or create conversation
    conv_id = payload.conversation_id
    workspace_id = payload.workspace_id or "personal"
    patient_id = payload.patient_id or "self"
    viewer_role = payload.viewer_role or "patient"
    Conv = Query()
    if conv_id:
        conv_docs = conversations_t.search(Conv.id == conv_id)
        conv = conv_docs[0] if conv_docs else None
    else:
        conv = None
    is_new_conversation = conv is None
    if conv and (
        conv.get("workspace_id") != workspace_id
        or conv.get("patient_id") != patient_id
        or conv.get("viewer_role") != viewer_role
    ):
        conv = None
        is_new_conversation = True
    if conv is None:
        conv_id = str(uuid.uuid4())
        conv = {
            "id": conv_id,
            "workspace_id": workspace_id,
            "patient_id": patient_id,
            "viewer_role": viewer_role,
            "messages": [],
            "created_at": "",
            "updated_at": "",
        }
    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    if not conv.get("created_at"):
        conv["created_at"] = now
    conv["updated_at"] = now
    messages = list(conv.get("messages", []))

    # Build context: timeline, imaging, notes, and vector retrieval
    events = timeline_db.all()
    timeline_summary = _build_timeline_summary(
        sorted(events, key=lambda e: e.get("date", "00000000"), reverse=True)
    )
    imaging_summary = _build_imaging_summary(events)
    notes_context = _build_notes_context(workspace_id, patient_id)

    resp = openai.embeddings.create(
        model="text-embedding-3-small",
        input=question,
    )
    query_embedding = resp.data[0].embedding
    hits = collection.query(query_embeddings=[query_embedding], n_results=5)
    retrieval_context = "\n---\n".join(hits["documents"][0]) if hits["documents"][0] else ""

    system_content = f"""You are a caring, reassuring medical assistant. Your goals:
1. Always use the patient's own records and imaging when relevant. For example: "Your recent MRI from [date] was clear — nothing major to worry about."
2. Be comforting and factual. If they mention symptoms (e.g. headaches), reference any relevant imaging or visits, then ask clarifying questions (which side, how long, any triggers) and gather enough information before giving guidance.
3. Do not diagnose. Encourage follow-up with a doctor when appropriate. Use the following patient context.

--- TIMELINE (recent events) ---
{timeline_summary}

--- IMAGING STUDIES ---
{imaging_summary}

--- PRIOR CONCERNS, VISIT SUMMARIES & FEEDBACK (use these when they return or give follow-up) ---
{notes_context}

--- RELEVANT RECORD EXCERPTS (semantic search) ---
{retrieval_context}
"""

    openai_messages = [{"role": "system", "content": system_content}]
    for m in messages[-24:]:  # last 12 turns
        openai_messages.append({"role": m["role"], "content": m["content"]})
    openai_messages.append({"role": "user", "content": question})

    resp = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=openai_messages,
        temperature=0.5,
    )
    answer = resp.choices[0].message.content

    # Persist conversation
    messages.append({"role": "user", "content": question, "timestamp": now})
    messages.append({"role": "assistant", "content": answer, "timestamp": now})
    conv["messages"] = messages
    if is_new_conversation:
        doc_id = conversations_t.insert(conv)
        conversations_t.update({"doc_id": doc_id}, doc_ids=[doc_id])
        conv["doc_id"] = doc_id
    elif conv.get("doc_id") is not None:
        conversations_t.update(conv, doc_ids=[conv["doc_id"]])
    elif conv.get("id"):
        conversations_t.update(conv, Conv.id == conv["id"])

    # Extract and save concerns / visit summary / feedback
    _extract_and_save_notes(question, answer, workspace_id, patient_id, viewer_role)

    return {"answer": answer, "conversation_id": conv_id}


@app.get("/chat/conversation/{conversation_id}")
def get_conversation(conversation_id: str):
    """Return messages for this conversation so the frontend can restore the thread."""
    Conv = Query()
    docs = conversations_t.search(Conv.id == conversation_id)
    if not docs:
        return {"messages": []}
    conv = docs[0]
    return {"messages": conv.get("messages", [])}

@app.get("/clinic/summary")
def get_clinic_summary(clinic_name: str = "My Clinic"):
    events = _sorted_serialized_events()
    discoverable = [_discoverable_record(_get_raw_event(event["event_id"]), clinic_name) for event in events[:8]]
    Note = Query()
    concerns = notes_t.search(Note.type == "concern")
    recent_concerns = sorted(
        concerns,
        key=lambda note: note.get("created_at", ""),
        reverse=True,
    )[:6]
    flagged_follow_ups = [
        note for note in recent_concerns
        if note.get("category") in {"follow_up", "headache", "pain", "medication"}
    ]
    Access = Query()
    pending_requests = access_requests_t.search(
        (Access.clinic_name == clinic_name) & (Access.status == "pending")
    )
    approved_requests = access_requests_t.search(
        (Access.clinic_name == clinic_name) & (Access.status == "approved")
    )
    return {
        "patient_count": 1,
        "record_count": len(events),
        "discoverable_records": discoverable,
        "pending_request_count": len(pending_requests),
        "approved_record_count": len(approved_requests),
        "recent_concerns": [
            {
                "content": note.get("content", ""),
                "category": note.get("category", "general"),
                "created_at": note.get("created_at", ""),
            }
            for note in recent_concerns
        ],
        "flagged_follow_ups": [
            {
                "content": note.get("content", ""),
                "category": note.get("category", "general"),
                "created_at": note.get("created_at", ""),
            }
            for note in flagged_follow_ups
        ],
    }

@app.get("/clinic/discoverable-records")
def get_clinic_discoverable_records(clinic_name: str = "My Clinic"):
    events = sorted(timeline_db.all(), key=_sort_key, reverse=True)
    return [_discoverable_record(event, clinic_name) for event in events]

@app.post("/clinic/access-requests")
def create_clinic_access_request(payload: ClinicAccessRequestPayload):
    event = _get_raw_event(payload.event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Record not found")
    existing = _latest_access_request(payload.event_id, payload.clinic_name)
    if existing and existing.get("status") == "pending":
        return {"request": _serialize_access_request(existing)}

    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    request_doc = {
        "id": str(uuid.uuid4()),
        "clinic_name": payload.clinic_name.strip() or "My Clinic",
        "event_id": payload.event_id,
        "requested_scope": payload.requested_scope,
        "reason": payload.reason[:500],
        "status": "pending",
        "requested_at": now,
        "decided_at": "",
    }
    access_requests_t.insert(request_doc)
    return {"request": _serialize_access_request(request_doc)}

@app.get("/clinic/access-requests")
def get_clinic_access_requests(clinic_name: str = "My Clinic"):
    Access = Query()
    requests = access_requests_t.search(Access.clinic_name == clinic_name)
    requests.sort(key=lambda item: item.get("requested_at", ""), reverse=True)
    return [_serialize_access_request(item) for item in requests]

@app.get("/patient/access-requests")
def get_patient_access_requests():
    requests = access_requests_t.all()
    requests.sort(key=lambda item: item.get("requested_at", ""), reverse=True)
    return [_serialize_access_request(item) for item in requests]

@app.post("/patient/access-requests/{request_id}/decision")
def decide_access_request(request_id: str, payload: AccessDecisionPayload):
    decision = payload.decision.strip().lower()
    if decision not in {"approved", "declined"}:
        raise HTTPException(status_code=400, detail="decision must be approved or declined")

    Access = Query()
    docs = access_requests_t.search(Access.id == request_id)
    if not docs:
        raise HTTPException(status_code=404, detail="Access request not found")

    request_doc = docs[0]
    request_doc["status"] = decision
    request_doc["decided_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    access_requests_t.update(request_doc, Access.id == request_id)
    return {"request": _serialize_access_request(request_doc)}

@app.get("/clinic/approved-records")
def get_clinic_approved_records(clinic_name: str = "My Clinic"):
    Access = Query()
    approved = access_requests_t.search(
        (Access.clinic_name == clinic_name) & (Access.status == "approved")
    )
    seen = set()
    output = []
    for request_doc in sorted(approved, key=lambda item: item.get("decided_at", ""), reverse=True):
        event_id = request_doc.get("event_id")
        if event_id in seen:
            continue
        seen.add(event_id)
        event = _get_raw_event(event_id)
        if not event:
            continue
        record = _serialize_event(event, include_imaging=True)
        record["approved_at"] = request_doc.get("decided_at", "")
        record["clinic_name"] = clinic_name
        output.append(record)
    return output

@app.post("/clinic/records/{event_id}/query")
def clinic_record_query(event_id: str, payload: ClinicRecordQueryPayload):
    if not _approved_request(event_id, payload.clinic_name):
        raise HTTPException(status_code=403, detail="Clinic does not have approved access to this record")
    return {"answer": _ask_llm_for_record(event_id, payload.question)}

@app.get("/clinic/records/{event_id}/download")
def clinic_download_record_image(event_id: str, clinic_name: str = "My Clinic"):
    if not _approved_request(event_id, clinic_name):
        raise HTTPException(status_code=403, detail="Clinic does not have approved access to this record")
    return download_imaging_image(event_id)