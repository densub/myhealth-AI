import hashlib
import json
import logging
import math
import os
import secrets
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta

import chromadb
import firebase_admin
from cryptography.fernet import InvalidToken
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from openai import OpenAI
from pydantic import BaseModel
from sqlmodel import Session, or_, select
from tinydb import TinyDB

from backend import alerts
from backend.expire_consents import expire_stale_consent_records
from backend.auth import (
    AUTH_MODE,
    FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON,
    FIREBASE_SERVICE_ACCOUNT_PATH,
    assert_facility_user_may_access_resident,
    audit as _audit,
    fernet as _fernet,
    get_facility_user,
    require_auth,
    require_caretaker_access,
    require_facility_access,
    require_resident_access,
    staff_allowed_resident_ids,
    uid as _uid,
)
from backend.db import engine, get_session, init_db
from backend.models import (
    AlertPreference,
    Appointment,
    AppointmentRequest,
    ConsentRecord,
    ConsentStatus,
    Conversation,
    Document,
    Event,
    Facility,
    FacilityUser,
    Insurance,
    Note,
    Provider,
    Resident,
    StaffResidentAssignment,
)

load_dotenv()

app = FastAPI()

# Re-exports for MCP server and tooling that imports firebase helpers from app.
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials as firebase_credentials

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

def _timeline_event_owner_clause(uid: str):
    """Events tied to this Firebase uid plus pre-migration / TinyDB-import rows."""
    return or_(Event.owner_uid == uid, Event.owner_uid == "legacy")


def _note_owner_clause(uid: str):
    return or_(Note.owner_uid == uid, Note.owner_uid == "legacy")


def _maybe_import_legacy_tinydb(session: Session):
    """One-time import from TinyDB timeline.json if Events table is empty."""
    has_any = session.exec(select(Event).limit(1)).first()
    if has_any:
        return
    legacy_path = os.getenv("TIMELINE_DB_PATH", "timeline.json")
    if not os.path.exists(legacy_path):
        return
    try:
        legacy = TinyDB(legacy_path)
        legacy_events = legacy.all()
        for e in legacy_events:
            if not e.get("event_id"):
                continue
            session.merge(
                Event(
                    event_id=e.get("event_id"),
                    owner_uid="legacy",
                    date=e.get("date", "unknown"),
                    summary=e.get("summary", ""),
                    source_file=e.get("source_file", ""),
                )
            )
        session.commit()
    except Exception:
        # non-fatal: app can still run without legacy import
        pass


init_db()

openai = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
chroma = chromadb.PersistentClient(path=os.getenv("CHROMA_DB_PATH", "./chroma_db"))
collection = chroma.get_or_create_collection(name="health_records")

def _maybe_index_extracted_text(
    *,
    event_id: str,
    owner_uid: str,
    resident_id: str | None,
    document_id: str,
    summary: str,
    filename: str,
    extracted_text: str,
):
    """Best-effort vector indexing. Safe to call in dev/test with no OpenAI key."""
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        return
    if not extracted_text or not extracted_text.strip():
        return
    day = datetime.utcnow().strftime("%Y%m%d")
    try:
        for idx, chunk in enumerate(_chunk_text(extracted_text)):
            if not chunk.strip():
                continue
            resp = openai.embeddings.create(model="text-embedding-3-small", input=chunk)
            vec = resp.data[0].embedding
            chunk_id = f"{event_id}-{idx}"
            meta = {
                "owner_uid": owner_uid,
                "event_id": event_id,
                "date": day,
                "summary": summary,
                "document_id": document_id,
                "filename": filename,
            }
            if resident_id:
                meta["resident_id"] = resident_id
            collection.add(ids=[chunk_id], documents=[chunk], embeddings=[vec], metadatas=[meta])
    except Exception:
        # Non-fatal: app should keep working without embeddings.
        return


def _now() -> str:
    return datetime.utcnow().strftime("%Y-%m-%d %H:%M")


# --- Request/response models (must be defined before endpoints) ---

class Q(BaseModel):
    question: str


class ChatPayload(BaseModel):
    question: str
    conversation_id: str | None = None
    workspace_id: str = "personal"
    patient_id: str = "self"
    viewer_role: str = "patient"


class InsurancePayload(BaseModel):
    payer_name: str
    plan_name: str | None = None
    member_id: str
    group_id: str | None = None
    phone: str | None = None
    policy_holder: str | None = None
    comment: str | None = None


class RecommendPayload(BaseModel):
    chief_complaint: str
    preferred_zip: str = ""
    max_distance_km: float = 25.0
    insurance_required: bool = True
    clinic_name: str = "My Clinic"


class SchedulePayload(BaseModel):
    appointment_request_id: str
    provider_id: str
    scheduled_time: str  # ISO string
    note: str = ""


class ResidentCreatePayload(BaseModel):
    name: str
    dob: str | None = None
    room_number: str | None = None


class ResidentUpdatePayload(BaseModel):
    name: str | None = None
    dob: str | None = None
    room_number: str | None = None
    status: str | None = None  # active|deceased|discharged
    ehr_resident_id: str | None = None


MOCK_STAFF_ROLES = ("care_staff", "nurse", "activities", "read_only", "admin")


class AdminStaffInvitePayload(BaseModel):
    """Admins onboard staff by work email; first Google sign-in with that email links the account (mock / MVP)."""

    email: str | None = None
    firebase_uid: str | None = None  # legacy: pre-linked UID (e.g. testers)
    role: str = "staff"
    staff_access_scope: str = "assigned"  # assigned | all_residents
    mock_staff_role: str = "care_staff"


class AdminStaffPayload(BaseModel):
    """Deprecated: use AdminStaffInvitePayload with email for staff."""

    firebase_uid: str
    role: str = "staff"


class StaffAssignmentsPayload(BaseModel):
    """Maps each staff Firebase UID to the list of resident IDs they may access."""

    by_staff: dict[str, list[str]] = {}


class DailyLogPayload(BaseModel):
    summary: str
    category: str = "general"


class ConsentInvitePayload(BaseModel):
    invite_email: str


class ConsentSubmitPayload(BaseModel):
    guardian_mode: bool = False


class CareTeamMessagePayload(BaseModel):
    body: str


class StaffReplyPayload(BaseModel):
    body: str


class AlertPrefsPayload(BaseModel):
    min_criticality: str = "urgent"  # urgent | routine
    email: str | None = None


class ResidentAiChatPayload(BaseModel):
    question: str
    conversation_id: str | None = None


class EhrIngestEventPayload(BaseModel):
    resident_ehr_id: str
    source_event_id: str
    date: str
    summary: str
    category: str = "general"


class EhrIngestBodyPayload(BaseModel):
    events: list[EhrIngestEventPayload]


class ConsentRejectPayload(BaseModel):
    reason: str = ""


_log = logging.getLogger(__name__)


def _mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    local, _, domain = email.partition("@")
    if len(local) <= 2:
        return f"*{domain}"
    return f"{local[0]}…{local[-1]}@{domain}"


def _send_consent_invite_email(to_email: str, token: str) -> None:
    base = (os.getenv("FRONTEND_PUBLIC_URL") or "http://localhost:3000").rstrip("/")
    link = f"{base}/consent/{token}"
    if not os.getenv("SENDGRID_API_KEY"):
        _log.info("Consent invite email (configure SENDGRID to send): %s -> %s", to_email, link)
        return
    try:
        import sendgrid
        from sendgrid.helpers.mail import Mail

        from_email = os.getenv("SENDGRID_FROM_EMAIL", "alerts@myhealthai.app")
        message = Mail(
            from_email=from_email,
            to_emails=to_email.strip(),
            subject="You're invited to follow a loved one's care updates",
            plain_text_content=(
                f"You've been invited to access a resident's transparency timeline.\n\n"
                f"Open this link to review and sign consent:\n{link}\n\n"
                "If you did not expect this message, you can ignore it."
            ),
        )
        sendgrid.SendGridAPIClient(api_key=os.getenv("SENDGRID_API_KEY")).send(message)
    except Exception as e:
        _log.error("Consent invite SendGrid failure: %s", e)


def require_internal_ehr_key(x_internal_key: str | None = Header(default=None, alias="X-Internal-Key")):
    secret = (os.getenv("INTERNAL_INGEST_SECRET") or "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="INTERNAL_INGEST_SECRET is not configured")
    if (x_internal_key or "").strip() != secret:
        raise HTTPException(status_code=401, detail="Unauthorized")
    return True


def _care_team_conversation_id(resident_id: str) -> str:
    return f"care_team:{resident_id}"


def _get_or_create_care_team_conversation(session: Session, resident_id: str) -> Conversation:
    cid = _care_team_conversation_id(resident_id)
    conv = session.get(Conversation, cid)
    if conv:
        return conv
    now = _now()
    conv = Conversation(
        id=cid,
        owner_uid="",
        resident_id=resident_id,
        workspace_id=resident_id,
        patient_id="care_team",
        viewer_role="mixed",
        thread_type="care_team",
        messages_json="[]",
        created_at=now,
        updated_at=now,
    )
    session.add(conv)
    session.commit()
    session.refresh(conv)
    return conv


def _parse_json_messages(raw: str) -> list:
    try:
        return json.loads(raw or "[]")
    except Exception:
        return []


def _send_appointment_confirmation_emails(session: Session, appt: Appointment, resident: Resident) -> None:
    if not os.getenv("SENDGRID_API_KEY"):
        _log.info("Appointment confirmed (configure SENDGRID to email family): appt=%s", appt.id)
        return
    try:
        import sendgrid
        from sendgrid.helpers.mail import Mail

        from_email = os.getenv("SENDGRID_FROM_EMAIL", "alerts@myhealthai.app")
        p = session.get(Provider, appt.provider_id)
        pname = p.name if p else "your provider"
        body = (
            f"A visit for {resident.name} has been confirmed.\n\n"
            f"When: {appt.scheduled_time}\n"
            f"Provider: {pname}\n"
            f"Notes: {appt.notes or '(none)'}\n"
        )
        consents = session.exec(
            select(ConsentRecord).where(
                ConsentRecord.resident_id == resident.id,
                ConsentRecord.status == ConsentStatus.active,
            )
        ).all()
        sg = sendgrid.SendGridAPIClient(api_key=os.getenv("SENDGRID_API_KEY"))
        for c in consents:
            to = (c.invite_email or "").strip()
            if not to or "@" not in to:
                to = alerts.caretaker_contact_email(c.caretaker_uid)
            if not to:
                continue
            message = Mail(
                from_email=from_email,
                to_emails=to,
                subject=f"Visit confirmed for {resident.name}",
                plain_text_content=body,
            )
            try:
                sg.send(message)
            except Exception as e:
                _log.error("Appointment confirmation email failed: %s", e)
    except Exception as e:
        _log.error("Appointment confirmation SendGrid setup failed: %s", e)


def _todays_ai_summary(session: Session, resident_id: str) -> str | None:
    prefix = datetime.utcnow().strftime("%Y-%m-%d")
    rows = session.exec(select(Note).where(Note.resident_id == resident_id, Note.type == "ai_summary")).all()
    for n in sorted(rows, key=lambda x: x.created_at or "", reverse=True):
        if (n.created_at or "").startswith(prefix):
            return (n.content or "").strip() or None
    return None


def _ensure_ai_summary_for_timeline(session: Session, resident_id: str) -> str | None:
    cached = _todays_ai_summary(session, resident_id)
    if cached:
        return cached
    cutoff = (datetime.utcnow() - timedelta(days=7)).strftime("%Y%m%d")
    events = session.exec(
        select(Event)
        .where(Event.resident_id == resident_id)
        .where(Event.date >= cutoff)
        .order_by(Event.date.desc())
        .limit(40)
    ).all()
    if not events:
        return None
    lines = "\n".join(f"- [{e.date}] {(e.category or 'general')}: {e.summary}" for e in events)
    try:
        resp = openai.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {
                    "role": "system",
                    "content": "You summarize recent facility health events for a family member in 3-5 short bullet sentences. "
                    "No diagnosis; plain English; no markdown headers.",
                },
                {"role": "user", "content": f"Last 7 days of events:\n{lines}"},
            ],
            temperature=0.3,
            timeout=25,
        )
        text = (resp.choices[0].message.content or "").strip()[:2000]
        if not text:
            return None
        now = _now()
        session.add(
            Note(
                owner_uid="system",
                resident_id=resident_id,
                type="ai_summary",
                category="timeline",
                content=text,
                created_at=now,
                workspace_id=resident_id,
                patient_id="resident",
                viewer_role="family",
                metadata_json=json.dumps({"kind": "daily_timeline_summary"}),
            )
        )
        session.commit()
        return text
    except Exception as e:
        _log.warning("AI timeline summary skipped: %s", e)
        return None


# Tokenizer for chunking (shared with ingest)
try:
    import tiktoken
    _enc = tiktoken.encoding_for_model("text-embedding-3-small")
except Exception:
    _enc = None


def _chunk_text(text: str, max_tokens: int = 500, overlap: int = 50) -> list[str]:
    if not text:
        return []
    if _enc is None:
        # fallback: naive chunking
        step = 2000
        return [text[i:i + step] for i in range(0, len(text), step)]
    tokens = _enc.encode(text)
    chunks = []
    start = 0
    while start < len(tokens):
        end = start + max_tokens
        chunks.append(_enc.decode(tokens[start:end]))
        start += max_tokens - overlap
    return chunks


def _extract_text_from_upload(filename: str, content_type: str, raw: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith(".pdf") or content_type == "application/pdf":
        try:
            import fitz  # pymupdf
            doc = fitz.open(stream=raw, filetype="pdf")
            out = []
            for page in doc:
                out.append(page.get_text("text"))
            return "\n".join(out)
        except Exception:
            return ""
    if content_type.startswith("text/") or name.endswith(".txt") or name.endswith(".md"):
        try:
            return raw.decode("utf-8", errors="ignore")
        except Exception:
            return ""
    # For images/unknown: skip OCR in prod image by default (would require tesseract in container)
    return ""


@app.post("/documents/upload")
def upload_document(
    request: Request,
    file: UploadFile = File(...),
    comment: str = Form(""),
    resident_id: str = Form(""),
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    """Staff/facility admin: upload an encrypted record for a specific resident (required)."""
    uid = fu.firebase_uid
    if not file or not file.filename:
        raise HTTPException(status_code=400, detail="file is required")

    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="empty file")
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="file too large (max 25MB)")

    rid = (resident_id or "").strip() or None
    if not rid:
        raise HTTPException(status_code=400, detail="resident_id is required")
    assert_facility_user_may_access_resident(session, fu, rid)
    r = session.get(Resident, rid)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=403, detail="resident not at your facility")

    sha = hashlib.sha256(raw).hexdigest()
    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    doc_id = str(uuid.uuid4())

    encrypted = _fernet().encrypt(raw)
    session.add(
        Document(
            id=doc_id,
            owner_uid=uid,
            resident_id=rid,
            filename=file.filename[:200],
            content_type=(file.content_type or "application/octet-stream")[:120],
            comment=(comment or "")[:600],
            created_at=now,
            sha256=sha,
            encrypted_bytes=encrypted,
        )
    )

    summary = (comment or "").strip()[:120] or f"Uploaded record: {file.filename[:90]}"
    event_id = str(uuid.uuid4())
    session.add(
        Event(
            event_id=event_id,
            owner_uid=uid,
            resident_id=rid,
            date=datetime.utcnow().strftime("%Y%m%d"),
            summary=summary,
            source_file=doc_id,
            category="document",
        )
    )
    session.commit()

    _audit(session, uid, "document_upload", doc_id, request=request, resident_id=rid)

    extracted_text = _extract_text_from_upload(file.filename, file.content_type or "", raw)
    _maybe_index_extracted_text(
        event_id=event_id,
        owner_uid=uid,
        resident_id=rid,
        document_id=doc_id,
        summary=summary,
        filename=file.filename,
        extracted_text=extracted_text,
    )

    if rid:
        ev = session.get(Event, event_id)
        if ev:
            alerts.analyze_and_alert(rid, [ev], session)

    return {"document_id": doc_id, "event_id": event_id, "summary": summary}


@app.get("/admin/residents/{resident_id}/documents")
def admin_list_resident_documents(
    resident_id: str,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    r = session.get(Resident, resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=404, detail="resident not found")
    docs = session.exec(
        select(Document).where(Document.resident_id == resident_id).order_by(Document.created_at.desc())
    ).all()
    return [
        {
            "id": d.id,
            "filename": d.filename,
            "content_type": d.content_type,
            "comment": d.comment,
            "created_at": d.created_at,
            "sha256": d.sha256,
            "resident_id": d.resident_id,
        }
        for d in docs
    ]


@app.post("/admin/residents/{resident_id}/documents/upload")
def admin_upload_resident_document(
    request: Request,
    resident_id: str,
    file: UploadFile = File(...),
    comment: str = Form(""),
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    """Facility admins can upload medical records for a resident."""
    uid = fu.firebase_uid
    if not file or not file.filename:
        raise HTTPException(status_code=400, detail="file is required")
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="empty file")
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="file too large (max 25MB)")

    r = session.get(Resident, resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=404, detail="resident not found")

    sha = hashlib.sha256(raw).hexdigest()
    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    doc_id = str(uuid.uuid4())
    encrypted = _fernet().encrypt(raw)
    session.add(
        Document(
            id=doc_id,
            owner_uid=uid,
            resident_id=resident_id,
            filename=file.filename[:200],
            content_type=(file.content_type or "application/octet-stream")[:120],
            comment=(comment or "")[:600],
            created_at=now,
            sha256=sha,
            encrypted_bytes=encrypted,
        )
    )

    summary = (comment or "").strip()[:120] or f"Admin upload: {file.filename[:90]}"
    event_id = str(uuid.uuid4())
    session.add(
        Event(
            event_id=event_id,
            owner_uid=uid,
            resident_id=resident_id,
            date=datetime.utcnow().strftime("%Y%m%d"),
            summary=summary,
            source_file=doc_id,
            category="document",
        )
    )
    session.commit()

    _audit(session, uid, "admin_document_upload", doc_id, request=request, resident_id=resident_id)

    extracted_text = _extract_text_from_upload(file.filename, file.content_type or "", raw)
    _maybe_index_extracted_text(
        event_id=event_id,
        owner_uid=uid,
        resident_id=resident_id,
        document_id=doc_id,
        summary=summary,
        filename=file.filename,
        extracted_text=extracted_text,
    )

    ev = session.get(Event, event_id)
    if ev:
        alerts.analyze_and_alert(resident_id, [ev], session)

    return {"document_id": doc_id, "event_id": event_id, "summary": summary}


@app.get("/documents")
def list_documents(
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
):
    uid = _uid(_user)
    try:
        fu = get_facility_user(session, _user)
    except HTTPException:
        fu = None
    if fu:
        if fu.role == "facility_admin":
            rids = [r.id for r in session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()]
        else:
            rids = list(staff_allowed_resident_ids(session, fu) or [])
        if rids:
            docs = session.exec(
                select(Document)
                .where(Document.resident_id.in_(rids))
                .order_by(Document.created_at.desc())
            ).all()
        else:
            docs = []
    else:
        docs = session.exec(
            select(Document).where(Document.owner_uid == uid).order_by(Document.created_at.desc())
        ).all()
    return [
        {
            "id": d.id,
            "filename": d.filename,
            "content_type": d.content_type,
            "comment": d.comment,
            "created_at": d.created_at,
            "sha256": d.sha256,
            "resident_id": d.resident_id,
        }
        for d in docs
    ]


@app.get("/documents/{document_id}/download")
def download_document(
    document_id: str,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
):
    uid = _uid(_user)
    doc = session.get(Document, document_id)
    if not doc or not doc.encrypted_bytes:
        raise HTTPException(status_code=404, detail="Document not found")
    allowed = doc.owner_uid == uid
    if not allowed and doc.resident_id:
        fu = get_facility_user(session, _user)
        if fu:
            r = session.get(Resident, doc.resident_id)
            if r and r.facility_id == fu.facility_id:
                try:
                    assert_facility_user_may_access_resident(session, fu, doc.resident_id)
                    allowed = True
                except HTTPException:
                    allowed = False
        if not allowed:
            consent = session.exec(
                select(ConsentRecord).where(
                    ConsentRecord.caretaker_uid == uid,
                    ConsentRecord.resident_id == doc.resident_id,
                    ConsentRecord.status == ConsentStatus.active,
                )
            ).first()
            if consent and (not consent.expires_at or datetime.utcnow() <= consent.expires_at):
                allowed = True
    if not allowed:
        raise HTTPException(status_code=404, detail="Document not found")
    try:
        raw = _fernet().decrypt(doc.encrypted_bytes)
    except InvalidToken:
        raise HTTPException(status_code=500, detail="Could not decrypt document")

    _audit(session, uid, "document_download", document_id, request=request)
    return Response(
        content=raw,
        media_type=doc.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{doc.filename or "document"}"'
        },
    )


@app.get("/insurance")
def get_insurance(session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    row = session.exec(select(Insurance).where(Insurance.owner_uid == uid)).first()
    if not row or not row.encrypted_json:
        return {"insurance": None}
    try:
        raw = _fernet().decrypt(row.encrypted_json)
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        return {"insurance": None}
    masked = _insurance_payload_mask(payload)
    masked["updated_at"] = row.updated_at
    return {"insurance": masked}


@app.post("/insurance")
def upsert_insurance(payload: InsurancePayload, request: Request, session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    now = _now()
    blob = json.dumps(payload.model_dump(), ensure_ascii=False).encode("utf-8")
    encrypted = _fernet().encrypt(blob)
    existing = session.exec(select(Insurance).where(Insurance.owner_uid == uid)).first()
    member_last4 = payload.member_id[-4:] if payload.member_id else ""
    if existing:
        existing.updated_at = now
        existing.payer_name = (payload.payer_name or "")[:120]
        existing.member_id_last4 = member_last4
        existing.encrypted_json = encrypted
        session.add(existing)
        session.commit()
        _audit(session, uid, "insurance_update", existing.id, request=request)
        return {"ok": True}

    ins = Insurance(
        id=str(uuid.uuid4()),
        owner_uid=uid,
        created_at=now,
        updated_at=now,
        payer_name=(payload.payer_name or "")[:120],
        member_id_last4=member_last4,
        encrypted_json=encrypted,
    )
    session.add(ins)
    session.commit()
    _audit(session, uid, "insurance_create", ins.id, request=request)
    return {"ok": True}


def _insurance_payer_for_scopes(session: Session, uid: str, resident_id: str | None) -> str:
    """Prefer resident-scoped insurance, then the signed-in user's insurance."""
    if resident_id:
        ins = session.exec(select(Insurance).where(Insurance.resident_id == resident_id)).first()
        if ins and ins.encrypted_json:
            try:
                raw = _fernet().decrypt(ins.encrypted_json)
                data = json.loads(raw.decode("utf-8"))
                return str(data.get("payer_name") or "").strip()
            except Exception:
                pass
    ins = session.exec(select(Insurance).where(Insurance.owner_uid == uid)).first()
    if ins and ins.encrypted_json:
        try:
            raw = _fernet().decrypt(ins.encrypted_json)
            data = json.loads(raw.decode("utf-8"))
            return str(data.get("payer_name") or "").strip()
        except Exception:
            pass
    return ""


def _compute_top_provider_recommendations(
    session: Session,
    chief: str,
    preferred_zip: str,
    max_distance_km: float,
    insurance_required: bool,
    payer: str,
    seed_user: dict,
) -> list[dict]:
    if not session.exec(select(Provider).limit(1)).first():
        seed_providers(session, seed_user)

    user_loc = _zip_to_latlng(preferred_zip) if preferred_zip else None
    providers = session.exec(select(Provider).where(Provider.accepts_new_patients == True)).all()  # noqa: E712

    s = chief.lower()
    if any(k in s for k in ["headache", "migraine", "seizure", "neurolog"]):
        desired_specialties = ["Neurology"]
    elif any(k in s for k in ["knee", "shoulder", "orthopedic", "joint"]):
        desired_specialties = ["Orthopedics", "Sports Medicine"]
    elif any(k in s for k in ["skin", "rash", "derm"]):
        desired_specialties = ["Dermatology"]
    else:
        desired_specialties = ["Primary Care"]

    scored = []
    for p in providers:
        try:
            payers = json.loads(p.accepted_payers_json or "[]")
        except Exception:
            payers = []

        insurance_ok = True
        if insurance_required and payer:
            insurance_ok = any(str(x).lower() == payer.lower() for x in payers)

        if insurance_required and payer and not insurance_ok:
            continue

        dist_km = None
        if user_loc:
            dist_km = _haversine_km(user_loc[0], user_loc[1], p.lat, p.lng)
            if dist_km > float(max_distance_km or 25.0):
                continue

        score = 0.0
        if any(ds.lower() in (p.specialty or "").lower() for ds in desired_specialties):
            score += 5.0
        if insurance_ok and payer:
            score += 3.0
        if dist_km is not None:
            score += max(0.0, 4.0 - (dist_km / max(1.0, float(max_distance_km or 25.0))) * 4.0)

        scored.append((score, dist_km, p))

    scored.sort(key=lambda x: (x[0], -(x[1] or 0)), reverse=True)
    top = scored[:3]

    recs = []
    for score, dist_km, p in top:
        recs.append({
            "provider_id": p.id,
            "name": p.name,
            "specialty": p.specialty,
            "phone": p.phone,
            "address": ", ".join([p.address, f"{p.city}, {p.state} {p.zip}"]).strip(", "),
            "distance_km": round(dist_km, 1) if dist_km is not None else None,
            "score": round(score, 2),
            "reason": "Matched your complaint, location, and insurance." if payer else "Matched your complaint and location.",
        })
    return recs


@app.post("/providers/seed")
def seed_providers(session: Session = Depends(get_session), _user=Depends(require_auth)):
    # Seed a tiny directory for demos. Replace with real directory ingestion later.
    existing = session.exec(select(Provider).limit(1)).first()
    if existing:
        return {"ok": True, "seeded": 0}
    demo = [
        Provider(
            id=str(uuid.uuid4()),
            name="Northside Primary Care",
            specialty="Primary Care",
            phone="(555) 010-1000",
            address="100 Main St",
            city="New York",
            state="NY",
            zip="10001",
            lat=40.7506,
            lng=-73.9972,
            accepted_payers_json=json.dumps(["Aetna", "Cigna", "UnitedHealthcare"]),
            booking_url="",
        ),
        Provider(
            id=str(uuid.uuid4()),
            name="Downtown Neurology Clinic",
            specialty="Neurology",
            phone="(555) 010-2000",
            address="22 Park Ave",
            city="New York",
            state="NY",
            zip="10001",
            lat=40.7521,
            lng=-73.9915,
            accepted_payers_json=json.dumps(["UnitedHealthcare", "Blue Cross"]),
            booking_url="",
        ),
        Provider(
            id=str(uuid.uuid4()),
            name="City Imaging Center",
            specialty="Radiology / Imaging",
            phone="(555) 010-3000",
            address="9 7th Ave",
            city="New York",
            state="NY",
            zip="10001",
            lat=40.7487,
            lng=-74.0020,
            accepted_payers_json=json.dumps(["Aetna", "Blue Cross", "Humana"]),
            booking_url="",
        ),
    ]
    for p in demo:
        session.add(p)
    session.commit()
    return {"ok": True, "seeded": len(demo)}


@app.post("/appointments/recommend")
def recommend_providers(payload: RecommendPayload, request: Request, session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    chief = (payload.chief_complaint or "").strip()
    if not chief:
        raise HTTPException(status_code=400, detail="chief_complaint is required")

    payer = _insurance_payer_for_scopes(session, uid, None) if payload.insurance_required else ""
    recs = _compute_top_provider_recommendations(
        session,
        chief,
        payload.preferred_zip or "",
        float(payload.max_distance_km or 25.0),
        bool(payload.insurance_required),
        payer,
        _user,
    )

    ar_id = str(uuid.uuid4())
    ar = AppointmentRequest(
        id=ar_id,
        owner_uid=uid,
        resident_id=None,
        created_at=_now(),
        chief_complaint=chief[:600],
        diagnosis_hint="",
        max_distance_km=float(payload.max_distance_km or 25.0),
        preferred_zip=(payload.preferred_zip or "")[:12],
        insurance_required=bool(payload.insurance_required),
        recommendations_json=json.dumps(recs),
    )
    session.add(ar)
    session.commit()
    _audit(session, uid, "appointment_recommend", ar_id, request=request)
    return {"appointment_request_id": ar_id, "top3": recs}


@app.post("/appointments/schedule")
def schedule_appointment(payload: SchedulePayload, request: Request, session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    ar = session.exec(
        select(AppointmentRequest).where(AppointmentRequest.id == payload.appointment_request_id, AppointmentRequest.owner_uid == uid)
    ).first()
    if not ar:
        raise HTTPException(status_code=404, detail="appointment request not found")

    provider = session.get(Provider, payload.provider_id)
    if not provider:
        raise HTTPException(status_code=404, detail="provider not found")

    appt_id = str(uuid.uuid4())
    appt_status = "requested" if ar.resident_id else "scheduled"
    appt = Appointment(
        id=appt_id,
        owner_uid=uid,
        resident_id=ar.resident_id,
        created_at=_now(),
        provider_id=provider.id,
        scheduled_time=str(payload.scheduled_time)[:64],
        status=appt_status,
        notes=(payload.note or "")[:800],
    )
    session.add(appt)
    session.commit()
    _audit(session, uid, "appointment_schedule", appt_id, request=request)
    return {
        "appointment_id": appt_id,
        "scheduled_time": appt.scheduled_time,
        "provider": {"id": provider.id, "name": provider.name, "specialty": provider.specialty, "phone": provider.phone},
        "status": appt.status,
    }

def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * (math.sin(dlng / 2) ** 2)
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return r * c


def _zip_to_latlng(zip_code: str) -> tuple[float, float] | None:
    # Minimal built-in mapping for demo; replace with real geocoding in production.
    demo = {
        "10001": (40.7506, -73.9972),  # NYC
        "94105": (37.7898, -122.3942),  # SF
        "60601": (41.8853, -87.6229),  # Chicago
        "30301": (33.7529, -84.3925),  # Atlanta
        "98101": (47.6101, -122.3364),  # Seattle
    }
    return demo.get((zip_code or "").strip())


def _insurance_payload_mask(payload: dict) -> dict:
    # Return non-sensitive view for UI.
    member_id = str(payload.get("member_id") or "")
    return {
        "payer_name": payload.get("payer_name") or "",
        "plan_name": payload.get("plan_name") or "",
        "member_id_last4": member_id[-4:] if len(member_id) >= 4 else "",
        "group_id": (payload.get("group_id") or "")[:6] + "…" if payload.get("group_id") else "",
    }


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

def _event_dict(e: Event) -> dict:
    return {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}


def _ask_llm_for_record(event_id: str, question: str, owner_uid: str | None = None) -> str:
    resp = openai.embeddings.create(
        model="text-embedding-3-small",
        input=question
    )
    query_embedding = resp.data[0].embedding
    where = {"event_id": event_id}
    if owner_uid:
        where["owner_uid"] = owner_uid
    hits = collection.query(query_embeddings=[query_embedding], n_results=5, where=where)
    context = "\n---\n".join(hits['documents'][0])
    prompt = f"You are a medical assistant. Context:\n{context}\nQuestion: {question}"
    resp = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=[{"role": "user", "content": prompt}]
    )
    return resp.choices[0].message.content

@app.get("/imaging")
def get_imaging(session: Session = Depends(get_session), _user=Depends(require_auth)):
    """List all imaging studies with has_image and download info."""
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    imaging_events = []
    for e in events:
        cat = _category_for_summary(e.get("summary", ""))
        if cat != "Imaging":
            continue
        imaging_events.append(_serialize_event(e, include_imaging=True))
    imaging_events.sort(key=_sort_key, reverse=True)
    return imaging_events

@app.get("/imaging/{event_id}/download")
def download_imaging_image(event_id: str, session: Session = Depends(get_session), _user=Depends(require_auth)):
    """Serve the image file for this imaging event if it exists."""
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    e = session.exec(
        select(Event).where(Event.event_id == event_id, _timeline_event_owner_clause(uid))
    ).first()
    event = {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file} if e else None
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
def get_timeline(session: Session = Depends(get_session), _user=Depends(require_auth)):
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    events.sort(key=_sort_key, reverse=True)
    return [_serialize_event(event) for event in events]

@app.get("/body-areas")
def get_body_areas(session: Session = Depends(get_session), _user=Depends(require_auth)):
    """Aggregate events by body area for the body diagram (problem zones)."""
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    area_to_events = {}
    for e in events:
        serialized = _serialize_event(e)
        areas = _body_areas_for_summary(e.get("summary", ""))
        for a in areas:
            area_to_events.setdefault(a, []).append(serialized)
    return [{"area": k, "events": v} for k, v in area_to_events.items()]

@app.get("/doctors")
def get_doctors(session: Session = Depends(get_session), _user=Depends(require_auth)):
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    by_doctor = {}
    for e in events:
        serialized = _serialize_event(e)
        d = _doctor_for_summary(e.get("summary", ""), e.get("source_file", ""))
        by_doctor.setdefault(d, []).append(serialized)
    return [{"name": k, "events": v} for k, v in by_doctor.items()]

@app.get("/locations")
def get_locations(session: Session = Depends(get_session), _user=Depends(require_auth)):
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    by_loc = {}
    for e in events:
        serialized = _serialize_event(e)
        loc = _location_from_source(e.get("source_file", ""))
        by_loc.setdefault(loc, []).append(serialized)
    return [{"name": k, "events": v} for k, v in by_loc.items()]

@app.get("/categories")
def get_categories(session: Session = Depends(get_session), _user=Depends(require_auth)):
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    by_cat = {}
    for e in events:
        serialized = _serialize_event(e)
        c = _category_for_summary(e.get("summary", ""))
        by_cat.setdefault(c, []).append(serialized)
    return [{"name": k, "events": v} for k, v in by_cat.items()]

@app.post("/event/{event_id}/query")
def event_query(event_id: str, payload: Q, session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    _audit(session, uid, "record_query", event_id, request=None)
    return {"answer": _ask_llm_for_record(event_id, payload.question, owner_uid=uid)}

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


def _format_notes_context(all_notes: list) -> str:
    """Format stored concerns, visit summaries, analyses, feedback for the system prompt."""
    if not all_notes:
        return "No prior concerns or visit notes on file."
    by_type: dict[str, list] = {}
    for n in all_notes:
        by_type.setdefault(n.get("type", "note"), []).append(n)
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


def _recent_record_anchor_instruction(events: list[dict]) -> str:
    ev = sorted(events, key=lambda e: e.get("date", "00000000"), reverse=True)
    if not ev:
        return (
            "RECORD ANCHOR: There are no dated timeline items on file. Say that once in plain, kind language, "
            "then ask one specific question about what they want help with today. Do not imply you see prior visits."
        )
    top = ev[0]
    dt, sm = top.get("date", "?"), (top.get("summary") or "")[:240]
    return (
        f'RECORD ANCHOR (most recent on-file entry): {dt} — "{sm}". '
        "When the user is vague (e.g. “last time”, “the same thing”), open by briefly reflecting this anchor "
        "or the closest matching TIMELINE / NOTE before asking for new detail."
    )


def _concern_patterns_line(all_notes: list) -> str:
    concerns = [n for n in all_notes if n.get("type") == "concern" and (n.get("content") or "").strip()]
    if len(concerns) < 2:
        return ""
    cats = Counter((c.get("category") or "general").lower() for c in concerns)
    top = cats.most_common(4)
    if not top:
        return ""
    bits = ", ".join(f"{k} ({n} saved)" for k, n in top)
    return (
        f"RECURRING THEMES (saved concerns by category): {bits}. "
        "When the user is non-specific, echo the strongest on-file theme before asking a clarifier."
    )


def _infer_chat_scenario(question: str) -> str:
    low = question.lower()
    if any(
        x in low
        for x in (
            "last time",
            "same thing",
            "same as",
            "again",
            "follow-up",
            "follow up",
            "still ",
            "ongoing",
            "keeps coming",
            "recurr",
        )
    ):
        return "follow_up"
    if any(
        x in low
        for x in (
            "schedule",
            "appointment",
            "book",
            "see a doctor",
            "referral",
            "urgent care",
            "clinic",
        )
    ):
        return "scheduling"
    if any(x in low for x in ("worried", "anxious", "scared", "afraid", "panic", "freaking", "stressed")):
        return "worry"
    if any(x in low for x in ("mri", " ct", "ct ", "x-ray", "xray", "scan", "ultrasound", "imaging", "radiology")):
        return "imaging"
    if any(
        x in low
        for x in ("pain", "hurt", "ache", "symptom", "feel sick", "nausea", "fever", "headache", "dizzy")
    ):
        return "symptom"
    return "general"


def _scenario_playbook(scenario: str) -> str:
    rows = {
        "follow_up": (
            "SCENARIO: follow-up / “same as before”. Read TIMELINE, NOTES, and IMAGING first. "
            "Summarize what is on file (most recent date + theme) in one or two warm sentences. "
            "Only ask a clarifying question if something essential is missing — do not ask them to “remind you” "
            "what last time was about when any note or timeline line already states it."
        ),
        "scheduling": (
            "SCENARIO: scheduling / care navigation. Use timeline and notes for context; suggest sensible escalation "
            "(primary vs urgent vs ER) without inventing availability. Do not diagnose."
        ),
        "worry": (
            "SCENARIO: worry or anxiety. Pair emotional validation with concrete reassurance FROM their records "
            "(e.g. prior benign imaging) when present. If records are thin, validate first, then one targeted question."
        ),
        "imaging": (
            "SCENARIO: imaging question. Quote or paraphrase the IMAGING section and closest TIMELINE entries. "
            "If studies are absent or unclear, say so and suggest discussing with their clinician."
        ),
        "symptom": (
            "SCENARIO: symptom discussion. Cross-check timeline / imaging / notes; balanced lay guidance and red-flag "
            "criteria; at most one focused follow-up question at a time."
        ),
        "general": (
            "SCENARIO: general. Still ground the reply in TIMELINE / NOTES when they exist before broad reassurance."
        ),
    }
    return rows.get(scenario, rows["general"])


def _chroma_chat_documents(query_embedding: list[float], uid: str) -> str:
    """Merge semantic hits for this uid and shared legacy ingest (pre-owner_uid embeddings)."""
    chunks: list[str] = []
    seen: set[str] = set()
    for ow in (uid, "legacy"):
        try:
            h = collection.query(
                query_embeddings=[query_embedding],
                n_results=6,
                where={"owner_uid": ow},
            )
        except Exception:
            continue
        row0 = (h.get("documents") or [[]])[0]
        for d in row0:
            if not d or d in seen:
                continue
            seen.add(d)
            chunks.append(d)
        if len(chunks) >= 10:
            break
    return "\n---\n".join(chunks[:10])


@app.post("/chat")
def global_query(payload: ChatPayload, session: Session = Depends(get_session), _user=Depends(require_auth)):
    _maybe_import_legacy_tinydb(session)
    uid = _uid(_user)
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
    conv = session.get(Conversation, conv_id) if conv_id else None
    is_new_conversation = conv is None
    if conv and (
        conv.owner_uid != uid
        or conv.workspace_id != workspace_id
        or conv.patient_id != patient_id
        or conv.viewer_role != viewer_role
    ):
        conv = None
        is_new_conversation = True
    if conv is None:
        conv_id = str(uuid.uuid4())
        conv = Conversation(
            id=conv_id,
            owner_uid=uid,
            workspace_id=workspace_id,
            patient_id=patient_id,
            viewer_role=viewer_role,
            messages_json="[]",
            created_at="",
            updated_at="",
        )
    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    if not conv.created_at:
        conv.created_at = now
    conv.updated_at = now
    try:
        messages = json.loads(conv.messages_json or "[]")
    except Exception:
        messages = []

    # Build context: timeline, imaging, notes, and vector retrieval
    events = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
        for e in session.exec(select(Event).where(_timeline_event_owner_clause(uid))).all()
    ]
    timeline_summary = _build_timeline_summary(
        sorted(events, key=lambda e: e.get("date", "00000000"), reverse=True)
    )
    imaging_summary = _build_imaging_summary(events)
    notes = session.exec(
        select(Note).where(
            _note_owner_clause(uid),
            Note.workspace_id == workspace_id,
            Note.patient_id == patient_id,
        )
    ).all()
    all_notes = [
        {
            "type": n.type,
            "category": n.category,
            "content": n.content,
            "created_at": n.created_at,
        }
        for n in notes
    ]
    notes_context = _format_notes_context(all_notes)
    anchor_instruction = _recent_record_anchor_instruction(events)
    concern_line = _concern_patterns_line(all_notes)
    scenario = _infer_chat_scenario(question)
    scenario_line = _scenario_playbook(scenario)

    resp = openai.embeddings.create(
        model="text-embedding-3-small",
        input=question,
    )
    query_embedding = resp.data[0].embedding
    retrieval_context = _chroma_chat_documents(query_embedding, uid)

    system_content = f"""You are a caring, reassuring medical assistant for this one patient. Your goals:
1. Ground every reply in their own data below when it is relevant. Prefer citing dates and short paraphrases from TIMELINE, IMAGING, or NOTES over generic reassurance.
2. Be warm and steady. If they mention symptoms, tie them to any matching imaging or visits on file, then add at most one focused clarifying question if needed.
3. Do not diagnose or prescribe. Encourage in-person care when appropriate.

STRICT GROUNDING RULES:
- If TIMELINE, NOTES, or RELEVANT EXCERPTS contain substantive entries, you MUST NOT claim you lack their records or prior visits. Reflect what is on file first.
- Never use boilerplate such as asking them to “remind you” what last time was about when NOTES or TIMELINE already describe it.
- Only when timeline, notes, and excerpts are all effectively empty may you ask what they mean — keep it to ONE clear question and stay kind.

{anchor_instruction}
{concern_line}
{scenario_line}

--- TIMELINE (recent events) ---
{timeline_summary}

--- IMAGING STUDIES ---
{imaging_summary}

--- PRIOR CONCERNS, VISIT SUMMARIES & FEEDBACK ---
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
    conv.messages_json = json.dumps(messages)
    session.add(conv)
    session.commit()

    # Extract and save concerns / visit summary / feedback
    try:
        prompt = """Based on this exchange, extract structured information. Reply with valid JSON only, no markdown.
- "concerns": list of { "text": "...", "category": "headache|pain|medication|general|follow_up" } from what the PATIENT said.
- "visit_summary": one short sentence summarizing this exchange for the record.
- "feedback": list of any patient feedback (e.g. "took ibuprofen", "feeling better"). If none, use [].

User: """ + question[:800] + """

Assistant: """ + answer[:1200] + """

JSON:"""
        resp2 = openai.chat.completions.create(
            model="gpt-3.5-turbo",
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
        )
        raw = resp2.choices[0].message.content.strip()
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        data = json.loads(raw)
        now2 = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
        for c in data.get("concerns", [])[:5]:
            session.add(Note(
                owner_uid=uid,
                type="concern",
                category=(c.get("category") or "general").lower().replace(" ", "_")[:32],
                content=(c.get("text") or "")[:500],
                created_at=now2,
                workspace_id=workspace_id,
                patient_id=patient_id,
                viewer_role=viewer_role,
                metadata_json="{}",
            ))
        if data.get("visit_summary"):
            session.add(Note(
                owner_uid=uid,
                type="visit_summary",
                category="",
                content=str(data["visit_summary"])[:600],
                created_at=now2,
                workspace_id=workspace_id,
                patient_id=patient_id,
                viewer_role=viewer_role,
                metadata_json="{}",
            ))
        for fb in data.get("feedback", [])[:5]:
            session.add(Note(
                owner_uid=uid,
                type="feedback",
                category="feedback",
                content=(fb if isinstance(fb, str) else fb.get("text", ""))[:400],
                created_at=now2,
                workspace_id=workspace_id,
                patient_id=patient_id,
                viewer_role=viewer_role,
                metadata_json="{}",
            ))
        session.commit()
    except Exception:
        pass

    return {"answer": answer, "conversation_id": conv_id}


@app.get("/chat/conversation/{conversation_id}")
def get_conversation(conversation_id: str, session: Session = Depends(get_session), _user=Depends(require_auth)):
    """Return messages for this conversation so the frontend can restore the thread."""
    uid = _uid(_user)
    conv = session.exec(
        select(Conversation).where(Conversation.id == conversation_id, Conversation.owner_uid == uid)
    ).first()
    if not conv:
        return {"messages": []}
    try:
        return {"messages": json.loads(conv.messages_json or "[]")}
    except Exception:
        return {"messages": []}

# ----- Facility pivot: admin CRM + staff daily log (engineering plan) -----


@app.post("/admin/bootstrap")
def admin_bootstrap(session: Session = Depends(get_session), _user=Depends(require_auth)):
    """Create a default Facility + facility_admin for the signed-in user if none exists."""
    uid = _uid(_user)
    existing = session.exec(select(FacilityUser).where(FacilityUser.firebase_uid == uid)).first()
    if existing:
        return {"ok": True, "facility_id": existing.facility_id, "role": existing.role}
    fid = str(uuid.uuid4())
    session.add(Facility(id=fid, name="Default Facility"))
    session.add(
        FacilityUser(
            id=str(uuid.uuid4()),
            facility_id=fid,
            firebase_uid=uid,
            role="facility_admin",
            email=None,
            staff_access_scope="full",
            mock_staff_role="admin",
        )
    )
    session.commit()
    _audit(session, uid, "facility_bootstrap", fid, request=None)
    return {"ok": True, "facility_id": fid, "role": "facility_admin"}


@app.get("/auth/me")
def auth_me(session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    try:
        fu = get_facility_user(session, _user)
    except HTTPException:
        return {
            "firebase_uid": uid,
            "role": "family",
            "facility_id": None,
            "email": None,
            "staff_access_scope": None,
            "mock_staff_role": None,
            "staff_record_id": None,
        }
    return {
        "firebase_uid": uid,
        "role": fu.role,
        "facility_id": fu.facility_id,
        "email": fu.email,
        "staff_access_scope": getattr(fu, "staff_access_scope", None) or ("assigned" if fu.role == "staff" else "full"),
        "mock_staff_role": getattr(fu, "mock_staff_role", None) or ("admin" if fu.role == "facility_admin" else "care_staff"),
        "staff_record_id": fu.id if fu.role == "staff" else None,
    }


@app.post("/admin/staff")
def admin_add_staff(
    payload: AdminStaffInvitePayload,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    role = (payload.role or "staff").strip()
    if role not in ("facility_admin", "staff"):
        raise HTTPException(status_code=400, detail="role must be facility_admin or staff")
    scope = (payload.staff_access_scope or "assigned").strip().lower()
    if scope not in ("assigned", "all_residents"):
        raise HTTPException(status_code=400, detail="staff_access_scope must be assigned or all_residents")
    mock_r = (payload.mock_staff_role or "care_staff").strip()
    if mock_r not in MOCK_STAFF_ROLES:
        raise HTTPException(status_code=400, detail=f"mock_staff_role must be one of {MOCK_STAFF_ROLES}")

    email_n = (payload.email or "").strip().lower() or None
    fu_id_in = (payload.firebase_uid or "").strip() or None

    if role == "facility_admin":
        if not fu_id_in:
            raise HTTPException(status_code=400, detail="firebase_uid is required when adding a facility admin")
        if session.exec(select(FacilityUser).where(FacilityUser.firebase_uid == fu_id_in)).first():
            raise HTTPException(status_code=409, detail="user already registered at a facility")
        session.add(
            FacilityUser(
                id=str(uuid.uuid4()),
                facility_id=fu.facility_id,
                firebase_uid=fu_id_in,
                role="facility_admin",
                email=email_n,
                staff_access_scope="full",
                mock_staff_role="admin",
            )
        )
        session.commit()
        _audit(session, fu.firebase_uid, "staff_add", fu_id_in, request=None)
        return {"ok": True, "firebase_uid": fu_id_in}

    # role == staff
    if email_n:
        dup = session.exec(
            select(FacilityUser).where(
                FacilityUser.facility_id == fu.facility_id,
                FacilityUser.email == email_n,
            )
        ).first()
        if dup:
            raise HTTPException(status_code=409, detail="staff with this email already exists at this facility")
        place = f"pending:{uuid.uuid4()}"
        session.add(
            FacilityUser(
                id=str(uuid.uuid4()),
                facility_id=fu.facility_id,
                firebase_uid=place,
                role="staff",
                email=email_n,
                staff_access_scope=scope,
                mock_staff_role=mock_r,
            )
        )
        session.commit()
        _audit(session, fu.firebase_uid, "staff_invite_email", email_n, request=None)
        return {"ok": True, "firebase_uid": place, "email": email_n, "onboarding": "pending_google_signin"}

    if fu_id_in:
        if session.exec(select(FacilityUser).where(FacilityUser.firebase_uid == fu_id_in)).first():
            raise HTTPException(status_code=409, detail="user already registered at a facility")
        session.add(
            FacilityUser(
                id=str(uuid.uuid4()),
                facility_id=fu.facility_id,
                firebase_uid=fu_id_in,
                role="staff",
                email=None,
                staff_access_scope=scope,
                mock_staff_role=mock_r,
            )
        )
        session.commit()
        _audit(session, fu.firebase_uid, "staff_add", fu_id_in, request=None)
        return {"ok": True, "firebase_uid": fu_id_in}

    raise HTTPException(status_code=400, detail="email is required to onboard staff (or pass firebase_uid for legacy testers)")


@app.get("/admin/staff")
def admin_list_staff(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    rows = session.exec(select(FacilityUser).where(FacilityUser.facility_id == fu.facility_id)).all()
    return [
        {
            "id": u.id,
            "firebase_uid": u.firebase_uid,
            "role": u.role,
            "email": u.email,
            "staff_access_scope": getattr(u, "staff_access_scope", None) or "assigned",
            "mock_staff_role": getattr(u, "mock_staff_role", None) or "care_staff",
            "onboarded": not str(u.firebase_uid).startswith("pending:"),
            "created_at": u.created_at.isoformat() if u.created_at else None,
        }
        for u in rows
    ]


@app.delete("/admin/staff/{firebase_uid}")
def admin_remove_staff(
    firebase_uid: str,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    target_uid = firebase_uid.strip()
    if target_uid == fu.firebase_uid:
        raise HTTPException(status_code=400, detail="cannot remove yourself")
    row = session.exec(
        select(FacilityUser).where(
            FacilityUser.facility_id == fu.facility_id,
            FacilityUser.firebase_uid == target_uid,
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="staff not found")
    if row.role == "facility_admin":
        admins = session.exec(
            select(FacilityUser).where(
                FacilityUser.facility_id == fu.facility_id,
                FacilityUser.role == "facility_admin",
            )
        ).all()
        if len(admins) <= 1:
            raise HTTPException(status_code=400, detail="cannot remove the last facility admin")
    for a in session.exec(
        select(StaffResidentAssignment).where(
            StaffResidentAssignment.facility_id == fu.facility_id,
            StaffResidentAssignment.staff_firebase_uid == target_uid,
        )
    ).all():
        session.delete(a)
    session.delete(row)
    session.commit()
    _audit(session, fu.firebase_uid, "staff_remove", target_uid, request=request)
    return {"ok": True}


@app.delete("/admin/staff/record/{staff_record_id}")
def admin_remove_staff_by_record_id(
    staff_record_id: str,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    row = session.get(FacilityUser, staff_record_id)
    if not row or row.facility_id != fu.facility_id:
        raise HTTPException(status_code=404, detail="staff record not found")
    if row.firebase_uid == fu.firebase_uid:
        raise HTTPException(status_code=400, detail="cannot remove yourself")
    if row.role == "facility_admin":
        admins = session.exec(
            select(FacilityUser).where(
                FacilityUser.facility_id == fu.facility_id,
                FacilityUser.role == "facility_admin",
            )
        ).all()
        if len(admins) <= 1:
            raise HTTPException(status_code=400, detail="cannot remove the last facility admin")
    target_uid = row.firebase_uid
    for a in session.exec(
        select(StaffResidentAssignment).where(
            StaffResidentAssignment.facility_id == fu.facility_id,
            StaffResidentAssignment.staff_firebase_uid == target_uid,
        )
    ).all():
        session.delete(a)
    session.delete(row)
    session.commit()
    _audit(session, fu.firebase_uid, "staff_remove", target_uid, request=request)
    return {"ok": True}


@app.get("/admin/staff-assignments")
def admin_get_staff_assignments(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    residents = session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()
    users = session.exec(select(FacilityUser).where(FacilityUser.facility_id == fu.facility_id)).all()
    staff_uids = [u.firebase_uid for u in users if u.role == "staff"]
    assignments: dict[str, list[str]] = {s: [] for s in staff_uids}
    rows = session.exec(select(StaffResidentAssignment).where(StaffResidentAssignment.facility_id == fu.facility_id)).all()
    for row in rows:
        if row.staff_firebase_uid in assignments:
            assignments[row.staff_firebase_uid].append(row.resident_id)
    return {
        "residents": [{"id": r.id, "name": r.name, "room_number": r.room_number} for r in residents],
        "staff_firebase_uids": staff_uids,
        "assignments": assignments,
    }


@app.put("/admin/staff-assignments")
def admin_put_staff_assignments(
    payload: StaffAssignmentsPayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    by_staff = payload.by_staff or {}
    valid_residents = {
        r.id for r in session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()
    }
    valid_staff = {
        u.firebase_uid
        for u in session.exec(
            select(FacilityUser).where(
                FacilityUser.facility_id == fu.facility_id,
                FacilityUser.role == "staff",
            )
        ).all()
    }
    for staff_uid, rids in by_staff.items():
        if staff_uid not in valid_staff:
            raise HTTPException(status_code=400, detail=f"Unknown staff uid: {staff_uid}")
        for rid in rids:
            if rid not in valid_residents:
                raise HTTPException(status_code=400, detail=f"Unknown resident id for {staff_uid}: {rid}")
    for row in session.exec(select(StaffResidentAssignment).where(StaffResidentAssignment.facility_id == fu.facility_id)).all():
        session.delete(row)
    session.commit()
    for staff_uid, rids in by_staff.items():
        for rid in rids:
            session.add(
                StaffResidentAssignment(
                    id=str(uuid.uuid4()),
                    facility_id=fu.facility_id,
                    staff_firebase_uid=staff_uid,
                    resident_id=rid,
                )
            )
    session.commit()
    _audit(session, fu.firebase_uid, "staff_assignments_replace", fu.facility_id, request=request)
    return {"ok": True}


@app.get("/admin/residents")
def admin_list_residents(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    rows = session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "room_number": r.room_number,
            "status": r.status,
            "dob": r.dob,
        }
        for r in rows
    ]


@app.post("/admin/residents")
def admin_create_resident(
    payload: ResidentCreatePayload,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    rid = str(uuid.uuid4())
    session.add(
        Resident(
            id=rid,
            facility_id=fu.facility_id,
            name=payload.name.strip(),
            dob=payload.dob,
            room_number=(payload.room_number or "").strip() or None,
        )
    )
    session.commit()
    _audit(session, fu.firebase_uid, "resident_create", rid, request=None, resident_id=rid)
    return {"ok": True, "resident_id": rid}


@app.get("/admin/residents/{resident_id}")
def admin_get_resident(
    resident_id: str,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access()),
):
    r = session.get(Resident, resident_id)
    if not r:
        raise HTTPException(status_code=404, detail="resident not found")
    return {
        "id": r.id,
        "name": r.name,
        "dob": r.dob,
        "room_number": r.room_number,
        "status": r.status,
        "ehr_resident_id": r.ehr_resident_id,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@app.put("/admin/residents/{resident_id}")
def admin_update_resident(
    resident_id: str,
    payload: ResidentUpdatePayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    r = session.get(Resident, resident_id)
    if not r:
        raise HTTPException(status_code=404, detail="resident not found")
    if payload.name is not None:
        r.name = payload.name.strip()[:200]
    if payload.dob is not None:
        r.dob = payload.dob[:32] if payload.dob else None
    if payload.room_number is not None:
        r.room_number = (payload.room_number or "").strip()[:32] or None
    if payload.status is not None:
        st = payload.status.strip().lower()
        if st not in ("active", "deceased", "discharged"):
            raise HTTPException(status_code=400, detail="invalid status")
        prev = r.status
        r.status = st
        if st == "deceased" and prev != "deceased":
            exp = datetime.utcnow() + timedelta(days=30)
            for c in session.exec(
                select(ConsentRecord).where(
                    ConsentRecord.resident_id == resident_id,
                    ConsentRecord.status == ConsentStatus.active,
                )
            ).all():
                c.expires_at = exp
                session.add(c)
    if payload.ehr_resident_id is not None:
        r.ehr_resident_id = (payload.ehr_resident_id or "").strip()[:120] or None
    session.add(r)
    session.commit()
    _audit(session, fu.firebase_uid, "resident_update", resident_id, request=request, resident_id=resident_id)
    return {"ok": True}


@app.delete("/admin/residents/{resident_id}")
def admin_archive_resident(
    resident_id: str,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    r = session.get(Resident, resident_id)
    if not r:
        raise HTTPException(status_code=404, detail="resident not found")
    r.status = "discharged"
    session.add(r)
    session.commit()
    _audit(session, fu.firebase_uid, "resident_discharge", resident_id, request=request, resident_id=resident_id)
    return {"ok": True, "status": "discharged"}


@app.post("/admin/residents/{resident_id}/consent")
def admin_invite_caretaker(
    resident_id: str,
    payload: ConsentInvitePayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    email = (payload.invite_email or "").strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="valid invite_email is required")
    cid = str(uuid.uuid4())
    raw_token = secrets.token_urlsafe(32)
    days = int(os.getenv("CONSENT_INVITE_EXPIRY_DAYS", "14"))
    exp = datetime.utcnow() + timedelta(days=days)
    session.add(
        ConsentRecord(
            id=cid,
            resident_id=resident_id,
            caretaker_uid=f"invite:{cid}",
            granted_by_uid=fu.firebase_uid,
            status=ConsentStatus.pending_invite,
            invite_email=email[:320],
            invite_token=raw_token,
            invite_token_expires_at=exp,
        )
    )
    session.commit()
    _send_consent_invite_email(email, raw_token)
    _audit(session, fu.firebase_uid, "consent_invite", cid, request=request, resident_id=resident_id)
    return {"ok": True, "consent_id": cid, "invite_token": raw_token}  # token also emailed; returned for dev/demo


@app.get("/admin/residents/{resident_id}/consent")
def admin_list_resident_consents(
    resident_id: str,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access()),
):
    rows = session.exec(select(ConsentRecord).where(ConsentRecord.resident_id == resident_id)).all()
    rows.sort(key=lambda c: c.created_at or datetime.min, reverse=True)
    out = []
    for c in rows:
        linked = bool(c.caretaker_uid and not c.caretaker_uid.startswith("invite:"))
        out.append(
            {
                "id": c.id,
                "invite_email": c.invite_email,
                "status": c.status.value if isinstance(c.status, ConsentStatus) else str(c.status),
                "caretaker_linked": linked,
                "caretaker_uid": c.caretaker_uid if linked else None,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
        )
    return out


@app.delete("/admin/residents/{resident_id}/consent/{consent_id}")
def admin_revoke_consent(
    resident_id: str,
    consent_id: str,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    c = session.get(ConsentRecord, consent_id)
    if not c or c.resident_id != resident_id:
        raise HTTPException(status_code=404, detail="consent not found")
    c.status = ConsentStatus.revoked
    c.revoked_at = datetime.utcnow()
    session.add(c)
    session.commit()
    _audit(session, fu.firebase_uid, "consent_revoke", consent_id, request=request, resident_id=resident_id)
    return {"ok": True}


@app.get("/admin/consent/pending")
def admin_pending_consents(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    rows = session.exec(
        select(ConsentRecord)
        .join(Resident, ConsentRecord.resident_id == Resident.id)
        .where(Resident.facility_id == fu.facility_id)
        .where(ConsentRecord.status == ConsentStatus.pending_approval)
    ).all()
    out = []
    for c in rows:
        r = session.get(Resident, c.resident_id)
        out.append(
            {
                "consent_id": c.id,
                "resident_id": c.resident_id,
                "resident_name": r.name if r else "",
                "invite_email": c.invite_email,
                "caretaker_uid": c.caretaker_uid,
                "guardian_mode": c.guardian_mode,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
        )
    return out


@app.post("/admin/consent/{consent_id}/approve")
def admin_approve_consent(
    consent_id: str,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    c = session.get(ConsentRecord, consent_id)
    if not c:
        raise HTTPException(status_code=404, detail="consent not found")
    r = session.get(Resident, c.resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=403, detail="consent not at your facility")
    if c.status != ConsentStatus.pending_approval:
        raise HTTPException(status_code=400, detail="consent is not awaiting approval")
    c.status = ConsentStatus.active
    c.granted_at = datetime.utcnow()
    session.add(c)
    session.commit()
    _audit(session, fu.firebase_uid, "consent_approve", consent_id, request=request, resident_id=c.resident_id)
    return {"ok": True}


@app.post("/admin/consent/{consent_id}/reject")
def admin_reject_consent(
    consent_id: str,
    payload: ConsentRejectPayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access("facility_admin")),
):
    c = session.get(ConsentRecord, consent_id)
    if not c:
        raise HTTPException(status_code=404, detail="consent not found")
    r = session.get(Resident, c.resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=403, detail="consent not at your facility")
    if c.status != ConsentStatus.pending_approval:
        raise HTTPException(status_code=400, detail="consent is not awaiting approval")
    c.status = ConsentStatus.revoked
    c.revoked_at = datetime.utcnow()
    c.reject_reason = (payload.reason or "")[:500]
    session.add(c)
    session.commit()
    _audit(session, fu.firebase_uid, "consent_reject", consent_id, request=request, resident_id=c.resident_id)
    return {"ok": True}


@app.get("/consent/{token}")
def public_consent_form(token: str, session: Session = Depends(get_session)):
    c = session.exec(select(ConsentRecord).where(ConsentRecord.invite_token == token)).first()
    if not c:
        raise HTTPException(status_code=404, detail="invalid invite link")
    if c.invite_token_expires_at and datetime.utcnow() > c.invite_token_expires_at:
        raise HTTPException(status_code=410, detail="this invite has expired")
    if c.status in (ConsentStatus.revoked, ConsentStatus.expired):
        raise HTTPException(status_code=410, detail="this invite is no longer valid")
    if c.status == ConsentStatus.pending_invite:
        c.status = ConsentStatus.pending_consent
        session.add(c)
        session.commit()
    res = session.get(Resident, c.resident_id)
    first = (res.name or "Resident").strip().split()[0] if res else "Resident"
    return {
        "status": c.status.value if isinstance(c.status, ConsentStatus) else str(c.status),
        "resident_display_name": first,
        "invite_email_hint": _mask_email(c.invite_email),
    }


@app.post("/consent/{token}")
async def public_consent_submit(
    token: str,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
):
    uid = _uid(_user)
    if not uid:
        raise HTTPException(status_code=401, detail="Unauthorized")
    c = session.exec(select(ConsentRecord).where(ConsentRecord.invite_token == token)).first()
    if not c:
        raise HTTPException(status_code=404, detail="invalid invite link")
    if c.invite_token_expires_at and datetime.utcnow() > c.invite_token_expires_at:
        raise HTTPException(status_code=410, detail="this invite has expired")
    if c.status not in (ConsentStatus.pending_invite, ConsentStatus.pending_consent):
        raise HTTPException(status_code=400, detail="this invite cannot be submitted in its current state")

    guardian_mode = False
    poa_file = None
    ct = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in ct:
        form = await request.form()
        guardian_mode = str(form.get("guardian_mode") or "").lower() in ("1", "true", "yes", "on")
        poa_file = form.get("poa_document")
    else:
        try:
            body = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="expected JSON or multipart form data")
        payload = ConsentSubmitPayload.model_validate(body)
        guardian_mode = bool(payload.guardian_mode)

    c.caretaker_uid = uid
    c.guardian_mode = guardian_mode
    c.status = ConsentStatus.pending_approval
    session.add(c)
    session.commit()

    if poa_file is not None and hasattr(poa_file, "read"):
        raw = await poa_file.read()
        if raw and len(raw) <= 25 * 1024 * 1024 and getattr(poa_file, "filename", None):
            doc_id = str(uuid.uuid4())
            now = _now()
            enc = _fernet().encrypt(raw)
            session.add(
                Document(
                    id=doc_id,
                    owner_uid=uid,
                    resident_id=c.resident_id,
                    filename=(poa_file.filename or "poa")[:200],
                    content_type=(getattr(poa_file, "content_type", None) or "application/octet-stream")[:120],
                    comment="consent_poa",
                    created_at=now,
                    sha256=hashlib.sha256(raw).hexdigest(),
                    encrypted_bytes=enc,
                )
            )
            session.commit()
            _audit(session, uid, "consent_poa_upload", doc_id, request=request, resident_id=c.resident_id)

    return {"ok": True, "status": "pending_approval"}


@app.get("/caretaker/residents")
def caretaker_list_residents(session: Session = Depends(get_session), _user=Depends(require_auth)):
    uid = _uid(_user)
    rows = session.exec(
        select(ConsentRecord).where(
            ConsentRecord.caretaker_uid == uid,
            ConsentRecord.status == ConsentStatus.active,
        )
    ).all()
    out = []
    for c in rows:
        r = session.get(Resident, c.resident_id)
        if not r:
            continue
        out.append(
            {
                "resident_id": r.id,
                "name": r.name,
                "room_number": r.room_number,
                "status": r.status,
            }
        )
    return out


@app.get("/staff/residents")
def staff_list_residents(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    if fu.role not in ("staff", "facility_admin"):
        raise HTTPException(status_code=403, detail="staff or facility_admin role required")
    if fu.role == "facility_admin":
        rows = session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()
    else:
        rids = list(staff_allowed_resident_ids(session, fu) or [])
        rows = [session.get(Resident, rid) for rid in rids]
        rows = [r for r in rows if r and r.facility_id == fu.facility_id]
    return [
        {
            "id": r.id,
            "name": r.name,
            "room_number": r.room_number,
            "status": r.status,
            "dob": r.dob,
        }
        for r in rows
    ]


@app.get("/staff/appointments")
def staff_list_pending_appointments(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    if fu.role not in ("staff", "facility_admin"):
        raise HTTPException(status_code=403, detail="staff or facility_admin role required")
    allowed_rids = None
    if fu.role == "staff":
        allowed_rids = staff_allowed_resident_ids(session, fu)
    appts = session.exec(select(Appointment)).all()
    out = []
    for a in appts:
        if a.status != "requested" or not a.resident_id:
            continue
        if allowed_rids is not None and (not allowed_rids or a.resident_id not in allowed_rids):
            continue
        r = session.get(Resident, a.resident_id)
        if not r or r.facility_id != fu.facility_id:
            continue
        p = session.get(Provider, a.provider_id)
        out.append(
            {
                "id": a.id,
                "resident_id": a.resident_id,
                "scheduled_time": a.scheduled_time,
                "notes": a.notes,
                "owner_uid": a.owner_uid,
                "provider": {"id": p.id, "name": p.name, "specialty": p.specialty, "phone": p.phone} if p else None,
            }
        )
    out.sort(key=lambda x: x.get("scheduled_time") or "", reverse=True)
    return {"pending": out}


@app.put("/staff/appointments/{appointment_id}/confirm")
def staff_confirm_appointment(
    appointment_id: str,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    if fu.role not in ("staff", "facility_admin"):
        raise HTTPException(status_code=403, detail="staff or facility_admin role required")
    appt = session.get(Appointment, appointment_id)
    if not appt or not appt.resident_id:
        raise HTTPException(status_code=404, detail="appointment not found")
    r = session.get(Resident, appt.resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=403, detail="appointment not at your facility")
    assert_facility_user_may_access_resident(session, fu, appt.resident_id)
    if appt.status != "requested":
        raise HTTPException(status_code=400, detail="appointment is not awaiting confirmation")
    appt.status = "confirmed"
    session.add(appt)
    session.commit()
    _send_appointment_confirmation_emails(session, appt, r)
    _audit(session, fu.firebase_uid, "appointment_confirm", appointment_id, request=request, resident_id=appt.resident_id)
    return {"ok": True, "appointment_id": appointment_id, "status": appt.status}


@app.post("/staff/residents/{resident_id}/daily-log")
def staff_daily_log(
    resident_id: str,
    payload: DailyLogPayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access()),
):
    if fu.role not in ("staff", "facility_admin"):
        raise HTTPException(status_code=403, detail="staff or facility_admin role required")
    eid = str(uuid.uuid4())
    day = datetime.utcnow().strftime("%Y%m%d")
    session.add(
        Event(
            event_id=eid,
            owner_uid=fu.firebase_uid,
            resident_id=resident_id,
            date=day,
            summary=(payload.summary or "")[:800],
            category=(payload.category or "general")[:64],
            source_file="daily_log",
        )
    )
    session.commit()
    ev = session.get(Event, eid)
    if ev:
        alerts.analyze_and_alert(resident_id, [ev], session)
    _audit(session, fu.firebase_uid, "daily_log", eid, request=request, resident_id=resident_id)
    return {"ok": True, "event_id": eid}


@app.get("/caretaker/residents/{resident_id}/timeline")
def caretaker_resident_timeline(
    resident_id: str,
    session: Session = Depends(get_session),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    events = session.exec(select(Event).where(Event.resident_id == resident_id)).all()
    ev_out = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "category": e.category or ""}
        for e in sorted(events, key=lambda x: x.date or "", reverse=True)
    ]
    ai_summary = _ensure_ai_summary_for_timeline(session, resident_id)
    return {"events": ev_out, "ai_summary": ai_summary}


def _event_looks_like_medication(summary: str, category: str) -> bool:
    cat = (category or "").lower()
    if cat == "medication":
        return True
    s = (summary or "").lower()
    keys = (
        " mg",
        " mcg",
        "tablet",
        "capsule",
        "insulin",
        "prescription",
        "lisinopril",
        "metformin",
        "aspirin",
        "ibuprofen",
        "acetaminophen",
        "omeprazole",
        "medication",
        "dose",
        "pill",
        " refill",
    )
    return any(k in s for k in keys)


@app.get("/caretaker/residents/{resident_id}/medications")
def caretaker_resident_medications(
    resident_id: str,
    session: Session = Depends(get_session),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    notes = session.exec(
        select(Note).where(
            Note.resident_id == resident_id,
            or_(Note.type == "medication", Note.category == "medication"),
        )
    ).all()
    events = session.exec(select(Event).where(Event.resident_id == resident_id)).all()
    items = []
    for n in notes:
        items.append(
            {
                "source": "note",
                "id": n.id,
                "text": n.content,
                "category": n.category,
                "recorded_at": n.created_at,
            }
        )
    for e in events:
        if _event_looks_like_medication(e.summary, e.category or ""):
            items.append(
                {
                    "source": "timeline",
                    "event_id": e.event_id,
                    "text": e.summary,
                    "category": e.category or "general",
                    "recorded_at": e.date,
                }
            )
    items.sort(key=lambda x: str(x.get("recorded_at") or ""), reverse=True)
    return {"medications": items}


@app.get("/caretaker/residents/{resident_id}/providers")
def caretaker_resident_providers(
    resident_id: str,
    session: Session = Depends(get_session),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    rows = session.exec(
        select(Provider).where(
            or_(Provider.resident_id == resident_id, Provider.resident_id.is_(None))
        )
    ).all()
    out = []
    for p in rows:
        out.append(
            {
                "id": p.id,
                "name": p.name,
                "specialty": p.specialty,
                "phone": p.phone,
                "address": ", ".join([p.address, f"{p.city}, {p.state} {p.zip}"]).strip(", "),
                "accepts_new_patients": p.accepts_new_patients,
                "booking_url": p.booking_url or "",
                "resident_specific": p.resident_id == resident_id,
            }
        )
    return {"providers": out}


@app.get("/caretaker/residents/{resident_id}/appointments")
def caretaker_resident_appointments(
    resident_id: str,
    session: Session = Depends(get_session),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    rows = session.exec(select(Appointment).where(Appointment.resident_id == resident_id)).all()
    rows.sort(key=lambda a: a.created_at or "", reverse=True)
    out = []
    for a in rows:
        p = session.get(Provider, a.provider_id)
        out.append(
            {
                "id": a.id,
                "status": a.status,
                "scheduled_time": a.scheduled_time,
                "notes": a.notes,
                "provider": {"id": p.id, "name": p.name, "specialty": p.specialty, "phone": p.phone} if p else None,
            }
        )
    return {"appointments": out}


@app.post("/caretaker/residents/{resident_id}/appointments")
def caretaker_request_appointment(
    resident_id: str,
    payload: RecommendPayload,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    uid = _uid(_user)
    chief = (payload.chief_complaint or "").strip()
    if not chief:
        raise HTTPException(status_code=400, detail="chief_complaint is required")
    payer = _insurance_payer_for_scopes(session, uid, resident_id) if payload.insurance_required else ""
    recs = _compute_top_provider_recommendations(
        session,
        chief,
        payload.preferred_zip or "",
        float(payload.max_distance_km or 25.0),
        bool(payload.insurance_required),
        payer,
        _user,
    )
    ar_id = str(uuid.uuid4())
    ar = AppointmentRequest(
        id=ar_id,
        owner_uid=uid,
        resident_id=resident_id,
        created_at=_now(),
        chief_complaint=chief[:600],
        diagnosis_hint="",
        max_distance_km=float(payload.max_distance_km or 25.0),
        preferred_zip=(payload.preferred_zip or "")[:12],
        insurance_required=bool(payload.insurance_required),
        recommendations_json=json.dumps(recs),
    )
    session.add(ar)
    session.commit()
    _audit(session, uid, "caretaker_appointment_request", ar_id, request=request, resident_id=resident_id)
    return {"appointment_request_id": ar_id, "top3": recs}


@app.get("/caretaker/residents/{resident_id}/insurance")
def caretaker_get_resident_insurance(
    resident_id: str,
    session: Session = Depends(get_session),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    row = session.exec(select(Insurance).where(Insurance.resident_id == resident_id)).first()
    if not row or not row.encrypted_json:
        return {"insurance": None}
    try:
        raw = _fernet().decrypt(row.encrypted_json)
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        return {"insurance": None}
    masked = _insurance_payload_mask(payload)
    masked["updated_at"] = row.updated_at
    return {"insurance": masked}


@app.put("/caretaker/residents/{resident_id}/insurance")
def caretaker_put_resident_insurance(
    resident_id: str,
    payload: InsurancePayload,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    uid = _uid(_user)
    now = _now()
    blob = json.dumps(payload.model_dump(), ensure_ascii=False).encode("utf-8")
    encrypted = _fernet().encrypt(blob)
    existing = session.exec(select(Insurance).where(Insurance.resident_id == resident_id)).first()
    member_last4 = payload.member_id[-4:] if payload.member_id else ""
    if existing:
        existing.updated_at = now
        existing.owner_uid = uid
        existing.payer_name = (payload.payer_name or "")[:120]
        existing.member_id_last4 = member_last4
        existing.encrypted_json = encrypted
        session.add(existing)
        session.commit()
        _audit(session, uid, "caretaker_insurance_update", existing.id, request=request, resident_id=resident_id)
        return {"ok": True}
    ins = Insurance(
        id=str(uuid.uuid4()),
        owner_uid=uid,
        resident_id=resident_id,
        created_at=now,
        updated_at=now,
        payer_name=(payload.payer_name or "")[:120],
        member_id_last4=member_last4,
        encrypted_json=encrypted,
    )
    session.add(ins)
    session.commit()
    _audit(session, uid, "caretaker_insurance_create", ins.id, request=request, resident_id=resident_id)
    return {"ok": True}


@app.get("/caretaker/residents/{resident_id}/documents")
def caretaker_list_resident_documents(
    resident_id: str,
    session: Session = Depends(get_session),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    docs = session.exec(
        select(Document).where(Document.resident_id == resident_id).order_by(Document.created_at.desc())
    ).all()
    return [
        {
            "id": d.id,
            "filename": d.filename,
            "content_type": d.content_type,
            "comment": d.comment,
            "created_at": d.created_at,
            "resident_id": d.resident_id,
        }
        for d in docs
    ]


@app.post("/caretaker/residents/{resident_id}/documents/upload")
def caretaker_upload_resident_document(
    request: Request,
    resident_id: str,
    file: UploadFile = File(...),
    comment: str = Form(""),
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    """Family/caretaker upload for a consented resident (same indexing path as staff uploads)."""
    uid = _uid(_user)
    if not file or not file.filename:
        raise HTTPException(status_code=400, detail="file is required")
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="empty file")
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="file too large (max 25MB)")

    sha = hashlib.sha256(raw).hexdigest()
    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    doc_id = str(uuid.uuid4())
    encrypted = _fernet().encrypt(raw)
    session.add(
        Document(
            id=doc_id,
            owner_uid=uid,
            resident_id=resident_id,
            filename=file.filename[:200],
            content_type=(file.content_type or "application/octet-stream")[:120],
            comment=(comment or "")[:600],
            created_at=now,
            sha256=sha,
            encrypted_bytes=encrypted,
        )
    )
    summary = (comment or "").strip()[:120] or f"Family upload: {file.filename[:90]}"
    event_id = str(uuid.uuid4())
    session.add(
        Event(
            event_id=event_id,
            owner_uid=uid,
            resident_id=resident_id,
            date=datetime.utcnow().strftime("%Y%m%d"),
            summary=summary,
            source_file=doc_id,
            category="document",
        )
    )
    session.commit()
    _audit(session, uid, "caretaker_document_upload", doc_id, request=request, resident_id=resident_id)

    extracted_text = _extract_text_from_upload(file.filename, file.content_type or "", raw)
    _maybe_index_extracted_text(
        event_id=event_id,
        owner_uid=uid,
        resident_id=resident_id,
        document_id=doc_id,
        summary=summary,
        filename=file.filename,
        extracted_text=extracted_text,
    )
    ev = session.get(Event, event_id)
    if ev:
        alerts.analyze_and_alert(resident_id, [ev], session)
    return {"document_id": doc_id, "event_id": event_id, "summary": summary}


def _normalize_ehr_event_date(raw: str) -> str:
    s = (raw or "").strip().replace("-", "")[:8]
    if len(s) >= 8 and s.isdigit():
        return s[:8]
    return datetime.utcnow().strftime("%Y%m%d")


def _resident_ai_chat_conv_id(resident_id: str, caretaker_uid: str) -> str:
    return f"ai_res:{resident_id}:{caretaker_uid}"

def _admin_resident_ai_chat_conv_id(resident_id: str, admin_uid: str) -> str:
    return f"ai_admin_res:{resident_id}:{admin_uid}"


@app.get("/admin/residents/{resident_id}/timeline")
def admin_resident_timeline(
    resident_id: str,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    r = session.get(Resident, resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=404, detail="resident not found")
    events = session.exec(select(Event).where(Event.resident_id == resident_id)).all()
    ev_out = [
        {"event_id": e.event_id, "date": e.date, "summary": e.summary, "category": e.category or ""}
        for e in sorted(events, key=lambda x: x.date or "", reverse=True)
    ]
    ai_summary = _ensure_ai_summary_for_timeline(session, resident_id)
    return {"events": ev_out, "ai_summary": ai_summary}


@app.get("/admin/residents/{resident_id}/ai/chat")
def admin_resident_ai_chat_get(
    resident_id: str,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    r = session.get(Resident, resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=404, detail="resident not found")
    uid = fu.firebase_uid
    cid = _admin_resident_ai_chat_conv_id(resident_id, uid)
    conv = session.get(Conversation, cid)
    if not conv:
        return {"conversation_id": cid, "messages": []}
    return {"conversation_id": cid, "messages": _parse_json_messages(conv.messages_json)}


@app.post("/admin/residents/{resident_id}/ai/chat")
def admin_resident_ai_chat_post(
    resident_id: str,
    payload: ResidentAiChatPayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_resident_access("facility_admin")),
):
    r = session.get(Resident, resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=404, detail="resident not found")
    uid = fu.firebase_uid
    expected = _admin_resident_ai_chat_conv_id(resident_id, uid)
    cid = (payload.conversation_id or "").strip() or expected
    if cid != expected:
        raise HTTPException(status_code=400, detail="invalid conversation_id")
    q = (payload.question or "").strip()
    if not q:
        raise HTTPException(status_code=400, detail="question is required")
    if len(q) > 2000:
        raise HTTPException(status_code=400, detail="question is too long")

    conv = session.get(Conversation, cid)
    now = _now()
    if conv is None:
        conv = Conversation(
            id=cid,
            owner_uid=uid,
            resident_id=resident_id,
            workspace_id=resident_id,
            patient_id="resident_ai",
            viewer_role="admin",
            thread_type="ai_chat",
            messages_json="[]",
            created_at=now,
            updated_at=now,
        )
        session.add(conv)
    msgs = _parse_json_messages(conv.messages_json)

    cutoff = (datetime.utcnow() - timedelta(days=14)).strftime("%Y%m%d")
    events = session.exec(
        select(Event)
        .where(Event.resident_id == resident_id)
        .where(Event.date >= cutoff)
        .order_by(Event.date.desc())
        .limit(50)
    ).all()
    timeline_txt = "\n".join(f"- [{e.date}] {(e.category or '')}: {e.summary}" for e in events) or "No recent events."

    retrieval = ""
    try:
        emb = openai.embeddings.create(model="text-embedding-3-small", input=q)
        vec = emb.data[0].embedding
        hits = collection.query(
            query_embeddings=[vec],
            n_results=6,
            where={"resident_id": resident_id},
        )
        retrieval = "\n---\n".join((hits.get("documents") or [[]])[0] or [])
    except Exception:
        pass

    system = (
        "You are an assistant helping a facility admin understand resident records. Use only the context provided. "
        "Do not diagnose or prescribe. If data is missing, say so.\n"
        "When asked 'what happened', summarize recent relevant timeline items first."
        f"\n\n--- Recent timeline ---\n{timeline_txt}\n\n--- Semantic excerpts ---\n{retrieval or '(none)'}"
    )
    openai_messages = [{"role": "system", "content": system}]
    for m in msgs[-20:]:
        role = m.get("role", "user")
        if role not in ("user", "assistant"):
            continue
        openai_messages.append({"role": role, "content": str(m.get("content", ""))[:8000]})
    openai_messages.append({"role": "user", "content": q})

    try:
        resp = openai.chat.completions.create(
            model="gpt-4o-mini",
            messages=openai_messages,
            temperature=0.3,
            timeout=30,
        )
        answer = (resp.choices[0].message.content or "").strip()
    except Exception as e:
        _log.warning("Admin resident AI chat failed: %s", e)
        answer = "I'm sorry, I could not generate a reply right now. Please try again later."

    msgs.append({"role": "user", "content": q, "at": now})
    msgs.append({"role": "assistant", "content": answer, "at": now})
    conv.messages_json = json.dumps(msgs)
    conv.updated_at = now
    if not conv.created_at:
        conv.created_at = now
    session.add(conv)
    session.commit()
    _audit(session, uid, "admin_ai_chat", cid, request=request, resident_id=resident_id)
    return {"answer": answer, "conversation_id": cid}


@app.get("/caretaker/residents/{resident_id}/messages")
def caretaker_get_care_team_messages(
    resident_id: str,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    conv = _get_or_create_care_team_conversation(session, resident_id)
    return {"thread_id": conv.id, "messages": _parse_json_messages(conv.messages_json)}


@app.post("/caretaker/residents/{resident_id}/messages")
def caretaker_post_care_team_message(
    resident_id: str,
    payload: CareTeamMessagePayload,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    body = (payload.body or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="body is required")
    if len(body) > 8000:
        raise HTTPException(status_code=400, detail="body is too long")
    uid = _uid(_user)
    conv = _get_or_create_care_team_conversation(session, resident_id)
    msgs = _parse_json_messages(conv.messages_json)
    msgs.append(
        {
            "role": "family",
            "author_uid": uid,
            "body": body,
            "at": _now(),
            "read_by_staff": False,
        }
    )
    conv.messages_json = json.dumps(msgs)
    conv.updated_at = _now()
    session.add(conv)
    session.commit()
    _audit(session, uid, "care_team_message_family", conv.id, request=request, resident_id=resident_id)
    return {"ok": True, "thread_id": conv.id}


@app.get("/caretaker/residents/{resident_id}/ai/chat")
def caretaker_resident_ai_chat_get(
    resident_id: str,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    uid = _uid(_user)
    cid = _resident_ai_chat_conv_id(resident_id, uid)
    conv = session.get(Conversation, cid)
    if not conv:
        return {"conversation_id": cid, "messages": []}
    return {"conversation_id": cid, "messages": _parse_json_messages(conv.messages_json)}


@app.post("/caretaker/residents/{resident_id}/ai/chat")
def caretaker_resident_ai_chat_post(
    resident_id: str,
    payload: ResidentAiChatPayload,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    uid = _uid(_user)
    expected = _resident_ai_chat_conv_id(resident_id, uid)
    cid = (payload.conversation_id or "").strip() or expected
    if cid != expected:
        raise HTTPException(status_code=400, detail="invalid conversation_id")
    q = (payload.question or "").strip()
    if not q:
        raise HTTPException(status_code=400, detail="question is required")
    if len(q) > 2000:
        raise HTTPException(status_code=400, detail="question is too long")

    conv = session.get(Conversation, cid)
    now = _now()
    is_new = conv is None
    if is_new:
        conv = Conversation(
            id=cid,
            owner_uid=uid,
            resident_id=resident_id,
            workspace_id=resident_id,
            patient_id="resident_ai",
            viewer_role="family",
            thread_type="ai_chat",
            messages_json="[]",
            created_at=now,
            updated_at=now,
        )
        session.add(conv)
    msgs = _parse_json_messages(conv.messages_json)

    cutoff = (datetime.utcnow() - timedelta(days=14)).strftime("%Y%m%d")
    events = session.exec(
        select(Event)
        .where(Event.resident_id == resident_id)
        .where(Event.date >= cutoff)
        .order_by(Event.date.desc())
        .limit(50)
    ).all()
    timeline_txt = "\n".join(f"- [{e.date}] {(e.category or '')}: {e.summary}" for e in events) or "No recent events."

    retrieval = ""
    try:
        emb = openai.embeddings.create(model="text-embedding-3-small", input=q)
        vec = emb.data[0].embedding
        hits = collection.query(
            query_embeddings=[vec],
            n_results=6,
            where={"resident_id": resident_id},
        )
        retrieval = "\n---\n".join((hits.get("documents") or [[]])[0] or [])
    except Exception:
        pass

    system = (
        "You are a supportive assistant helping a family member understand recent records about a loved one "
        "in senior living. Use only the context provided. Do not diagnose or prescribe. If data is missing, say so."
        f"\n\n--- Recent timeline ---\n{timeline_txt}\n\n--- Semantic excerpts ---\n{retrieval or '(none)'}"
    )
    openai_messages = [{"role": "system", "content": system}]
    for m in msgs[-20:]:
        role = m.get("role", "user")
        if role not in ("user", "assistant"):
            continue
        openai_messages.append({"role": role, "content": str(m.get("content", ""))[:8000]})
    openai_messages.append({"role": "user", "content": q})

    try:
        resp = openai.chat.completions.create(
            model="gpt-4o-mini",
            messages=openai_messages,
            temperature=0.4,
            timeout=30,
        )
        answer = (resp.choices[0].message.content or "").strip()
    except Exception as e:
        _log.warning("Resident AI chat failed: %s", e)
        answer = "I'm sorry, I could not generate a reply right now. Please try again later."

    msgs.append({"role": "user", "content": q, "at": now})
    msgs.append({"role": "assistant", "content": answer, "at": now})
    conv.messages_json = json.dumps(msgs)
    conv.updated_at = now
    if not conv.created_at:
        conv.created_at = now
    session.add(conv)
    session.commit()
    _audit(session, uid, "caretaker_ai_chat", cid, request=request, resident_id=resident_id)
    return {"answer": answer, "conversation_id": cid}


@app.get("/caretaker/residents/{resident_id}/alert-prefs")
def caretaker_get_alert_prefs(
    resident_id: str,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    uid = _uid(_user)
    pref = session.exec(
        select(AlertPreference).where(
            AlertPreference.caretaker_uid == uid,
            AlertPreference.resident_id == resident_id,
        )
    ).first()
    if pref:
        return {"min_criticality": pref.min_criticality, "email": pref.email or alerts.caretaker_contact_email(uid)}
    return {"min_criticality": "urgent", "email": alerts.caretaker_contact_email(uid)}


@app.put("/caretaker/residents/{resident_id}/alert-prefs")
def caretaker_put_alert_prefs(
    resident_id: str,
    payload: AlertPrefsPayload,
    request: Request,
    session: Session = Depends(get_session),
    _user=Depends(require_auth),
    _consent: ConsentRecord = Depends(require_caretaker_access()),
):
    uid = _uid(_user)
    mc = (payload.min_criticality or "urgent").strip().lower()
    if mc not in ("urgent", "routine"):
        raise HTTPException(status_code=400, detail="min_criticality must be urgent or routine")
    email = (payload.email or "").strip() or alerts.caretaker_contact_email(uid)
    pref = session.exec(
        select(AlertPreference).where(
            AlertPreference.caretaker_uid == uid,
            AlertPreference.resident_id == resident_id,
        )
    ).first()
    if pref:
        pref.min_criticality = mc
        pref.email = email[:320]
        session.add(pref)
    else:
        session.add(
            AlertPreference(
                caretaker_uid=uid,
                resident_id=resident_id,
                min_criticality=mc,
                email=email[:320],
            )
        )
    session.commit()
    _audit(session, uid, "alert_prefs_update", resident_id, request=request, resident_id=resident_id)
    return {"ok": True, "min_criticality": mc, "email": email}


@app.get("/staff/messages")
def staff_list_care_team_messages(
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    if fu.role not in ("staff", "facility_admin"):
        raise HTTPException(status_code=403, detail="staff or facility_admin role required")
    if fu.role == "facility_admin":
        rows = session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()
    else:
        rids = list(staff_allowed_resident_ids(session, fu) or [])
        rows = [session.get(Resident, rid) for rid in rids]
        rows = [r for r in rows if r and r.facility_id == fu.facility_id]
    threads = []
    for r in rows:
        cid = _care_team_conversation_id(r.id)
        conv = session.get(Conversation, cid)
        if not conv:
            continue
        msgs = _parse_json_messages(conv.messages_json)
        if not msgs:
            continue
        unread = sum(1 for m in msgs if m.get("role") == "family" and not m.get("read_by_staff"))
        threads.append(
            {
                "thread_id": cid,
                "resident_id": r.id,
                "resident_name": r.name,
                "unread_count": unread,
                "last_message": msgs[-1],
            }
        )
    threads.sort(key=lambda t: (t.get("last_message") or {}).get("at", ""), reverse=True)
    return {"threads": threads}


@app.post("/staff/messages/{thread_id}/reply")
def staff_reply_care_team(
    thread_id: str,
    payload: StaffReplyPayload,
    request: Request,
    session: Session = Depends(get_session),
    fu: FacilityUser = Depends(require_facility_access()),
):
    if fu.role not in ("staff", "facility_admin"):
        raise HTTPException(status_code=403, detail="staff or facility_admin role required")
    if not thread_id.startswith("care_team:"):
        raise HTTPException(status_code=404, detail="thread not found")
    resident_id = thread_id.split(":", 1)[1]
    res = session.get(Resident, resident_id)
    if not res or res.facility_id != fu.facility_id:
        raise HTTPException(status_code=403, detail="thread not at your facility")
    assert_facility_user_may_access_resident(session, fu, resident_id)
    body = (payload.body or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="body is required")
    conv = _get_or_create_care_team_conversation(session, resident_id)
    msgs = _parse_json_messages(conv.messages_json)
    for m in msgs:
        if m.get("role") == "family":
            m["read_by_staff"] = True
    msgs.append(
        {
            "role": "staff",
            "author_uid": fu.firebase_uid,
            "body": body[:8000],
            "at": _now(),
            "read_by_staff": True,
        }
    )
    conv.messages_json = json.dumps(msgs)
    conv.updated_at = _now()
    session.add(conv)
    session.commit()
    _audit(session, fu.firebase_uid, "care_team_message_staff", thread_id, request=request, resident_id=resident_id)
    return {"ok": True}


@app.post("/internal/ehr/ingest/{facility_id}")
def internal_ehr_ingest(
    facility_id: str,
    body: EhrIngestBodyPayload,
    session: Session = Depends(get_session),
    _authorized: bool = Depends(require_internal_ehr_key),
):
    _ = _authorized
    fac = session.get(Facility, facility_id)
    if not fac:
        raise HTTPException(status_code=404, detail="facility not found")
    created = 0
    skipped = 0
    touched: dict[str, list[Event]] = defaultdict(list)
    for ev in body.events:
        rid_ehr = (ev.resident_ehr_id or "").strip()
        if not rid_ehr:
            skipped += 1
            continue
        r = session.exec(
            select(Resident).where(Resident.facility_id == facility_id, Resident.ehr_resident_id == rid_ehr)
        ).first()
        if not r:
            skipped += 1
            continue
        se = (ev.source_event_id or "").strip()
        if se:
            ex = session.exec(
                select(Event).where(Event.resident_id == r.id, Event.source_event_id == se)
            ).first()
            if ex:
                skipped += 1
                continue
        eid = str(uuid.uuid4())
        day = _normalize_ehr_event_date(ev.date)
        event_row = Event(
            event_id=eid,
            owner_uid="ehr_ingest",
            resident_id=r.id,
            date=day,
            summary=(ev.summary or "")[:800],
            category=(ev.category or "general")[:64],
            source_file="ehr",
            source_event_id=se or None,
        )
        session.add(event_row)
        created += 1
        touched[r.id].append(event_row)
    fac.last_ingested_at = datetime.utcnow()
    session.add(fac)
    session.commit()
    for res_id, evs in touched.items():
        if not evs:
            continue
        ids = [e.event_id for e in evs]
        fresh = list(session.exec(select(Event).where(Event.event_id.in_(ids))).all())
        alerts.analyze_and_alert(res_id, fresh, session)
    return {"ok": True, "created": created, "skipped": skipped}


@app.post("/internal/cron/expire-consents")
def internal_expire_consents(
    session: Session = Depends(get_session),
    _authorized: bool = Depends(require_internal_ehr_key),
):
    _ = _authorized
    n = expire_stale_consent_records(session)
    return {"ok": True, "expired_count": n}