"""
Minimal MCP server (stdio JSON-RPC) layered on top of the existing backend.

Run:
  python -m backend.mcp_server

This is intentionally dependency-free (no extra MCP SDK) and exposes a small set
of tools that wrap the existing DB + Chroma capabilities.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime

from sqlmodel import Session, select

from backend.auth import (  # noqa: E402
    AUTH_MODE,
    FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON,
    FIREBASE_SERVICE_ACCOUNT_PATH,
    audit as _audit,
)
from backend.app import (  # noqa: E402
    _ask_llm_for_record,
    _build_imaging_summary,
    _build_timeline_summary,
    _category_for_summary,
    _imaging_type,
    _serialize_event,
    chroma,
    collection,
    openai,
)
from backend.db import engine
from backend.models import AuditLog, Conversation, Document, Event, Note

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials as firebase_credentials


def _init_firebase():
    if AUTH_MODE != "firebase":
        return
    if firebase_admin._apps:
        return
    cred = None
    if FIREBASE_SERVICE_ACCOUNT_JSON:
        cred = firebase_credentials.Certificate(json.loads(FIREBASE_SERVICE_ACCOUNT_JSON))
    elif FIREBASE_SERVICE_ACCOUNT_PATH:
        cred = firebase_credentials.Certificate(FIREBASE_SERVICE_ACCOUNT_PATH)
    if cred is None:
        raise RuntimeError("AUTH_MODE=firebase requires FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON")
    firebase_admin.initialize_app(cred, {"projectId": FIREBASE_PROJECT_ID} if FIREBASE_PROJECT_ID else None)


def _uid_from_token(id_token: str | None) -> str:
    if AUTH_MODE == "disabled":
        return "dev"
    if AUTH_MODE != "firebase":
        raise RuntimeError("Unknown AUTH_MODE")
    if not id_token:
        raise ValueError("Missing id_token")
    _init_firebase()
    decoded = firebase_auth.verify_id_token(id_token)
    return (decoded.get("uid") or decoded.get("sub") or "").strip()


def _now() -> str:
    return datetime.utcnow().strftime("%Y-%m-%d %H:%M")


def _write(obj: dict):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def _result(id_: int | str | None, payload: dict):
    _write({"jsonrpc": "2.0", "id": id_, "result": payload})


def _error(id_: int | str | None, code: int, message: str):
    _write({"jsonrpc": "2.0", "id": id_, "error": {"code": code, "message": message}})


TOOLS = [
    {
        "name": "timeline.list",
        "description": "List timeline events for the authenticated user.",
        "inputSchema": {
            "type": "object",
            "properties": {"id_token": {"type": "string"}},
            "required": ["id_token"],
        },
    },
    {
        "name": "imaging.list",
        "description": "List imaging events for the authenticated user.",
        "inputSchema": {
            "type": "object",
            "properties": {"id_token": {"type": "string"}},
            "required": ["id_token"],
        },
    },
    {
        "name": "records.search",
        "description": "Semantic search across indexed record chunks (Chroma) for the authenticated user.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id_token": {"type": "string"},
                "query": {"type": "string"},
                "n_results": {"type": "integer", "default": 5},
            },
            "required": ["id_token", "query"],
        },
    },
    {
        "name": "chat.global",
        "description": "Ask the global assistant grounded in the user's records.",
        "inputSchema": {
            "type": "object",
            "properties": {"id_token": {"type": "string"}, "question": {"type": "string"}},
            "required": ["id_token", "question"],
        },
    },
    {
        "name": "clinic.summary",
        "description": "Clinic workspace summary for a clinic name (uses user's accessible data).",
        "inputSchema": {
            "type": "object",
            "properties": {"id_token": {"type": "string"}, "clinic_name": {"type": "string"}},
            "required": ["id_token", "clinic_name"],
        },
    },
    {
        "name": "insurance.upsert",
        "description": "Store insurance info (encrypted) for scheduling and eligibility.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id_token": {"type": "string"},
                "payer_name": {"type": "string"},
                "plan_name": {"type": "string"},
                "member_id": {"type": "string"},
                "group_id": {"type": "string"},
                "phone": {"type": "string"},
            },
            "required": ["id_token", "payer_name", "member_id"],
        },
    },
    {
        "name": "appointments.recommend",
        "description": "Recommend top 3 providers based on complaint, proximity, and insurance acceptance.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id_token": {"type": "string"},
                "chief_complaint": {"type": "string"},
                "preferred_zip": {"type": "string"},
                "max_distance_km": {"type": "number"},
                "insurance_required": {"type": "boolean"},
            },
            "required": ["id_token", "chief_complaint"],
        },
    },
    {
        "name": "appointments.schedule",
        "description": "Schedule an appointment for a chosen provider (mock booking).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id_token": {"type": "string"},
                "appointment_request_id": {"type": "string"},
                "provider_id": {"type": "string"},
                "scheduled_time": {"type": "string"},
                "note": {"type": "string"},
            },
            "required": ["id_token", "appointment_request_id", "provider_id", "scheduled_time"],
        },
    },
]


def _tool_timeline_list(uid: str):
    with Session(engine) as session:
        events = [
            {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
            for e in session.exec(select(Event).where(Event.owner_uid == uid)).all()
        ]
        events.sort(key=lambda e: ("00000000" if e.get("date") == "unknown" else e.get("date", "")), reverse=True)
        return [_serialize_event(e) for e in events]


def _tool_imaging_list(uid: str):
    items = _tool_timeline_list(uid)
    return [e for e in items if e.get("category") == "Imaging"]


def _tool_records_search(uid: str, query: str, n_results: int):
    resp = openai.embeddings.create(model="text-embedding-3-small", input=query)
    vec = resp.data[0].embedding
    hits = collection.query(query_embeddings=[vec], n_results=max(1, min(10, int(n_results))), where={"owner_uid": uid})
    docs = hits.get("documents", [[]])[0] or []
    metas = hits.get("metadatas", [[]])[0] or []
    out = []
    for d, m in zip(docs, metas):
        out.append({"text": d, "metadata": m})
    return out


def _tool_chat_global(uid: str, question: str):
    # A lightweight variant of the /chat logic for MCP usage.
    with Session(engine) as session:
        events = [
            {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
            for e in session.exec(select(Event).where(Event.owner_uid == uid)).all()
        ]
        timeline_summary = _build_timeline_summary(sorted(events, key=lambda e: e.get("date", "00000000"), reverse=True))
        imaging_summary = _build_imaging_summary(events)
        notes = session.exec(select(Note).where(Note.owner_uid == uid)).all()
        notes_lines = "\n".join(f"- [{n.type}] {n.content} ({n.created_at})" for n in notes[:30]) or "No notes."

    resp = openai.embeddings.create(model="text-embedding-3-small", input=question)
    vec = resp.data[0].embedding
    hits = collection.query(query_embeddings=[vec], n_results=5, where={"owner_uid": uid})
    retrieval = "\n---\n".join((hits.get("documents", [[]])[0] or [])[:5])

    system = f"""You are a caring, reassuring medical assistant. Use the patient's records when relevant.

--- TIMELINE ---
{timeline_summary}

--- IMAGING ---
{imaging_summary}

--- NOTES ---
{notes_lines}

--- RELEVANT EXCERPTS ---
{retrieval}
"""
    chat = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=[{"role": "system", "content": system}, {"role": "user", "content": question}],
        temperature=0.4,
    )
    return chat.choices[0].message.content


def _tool_clinic_summary(uid: str, clinic_name: str):
    with Session(engine) as session:
        events = [
            {"event_id": e.event_id, "date": e.date, "summary": e.summary, "source_file": e.source_file}
            for e in session.exec(select(Event).where(Event.owner_uid == uid)).all()
        ]
        events.sort(key=lambda e: ("00000000" if e.get("date") == "unknown" else e.get("date", "")), reverse=True)
        serialized = [_serialize_event(e) for e in events]

        imaging = []
        for e in events:
            if _category_for_summary(e.get("summary", "")) == "Imaging":
                payload = _serialize_event(e, include_imaging=True)
                payload["imaging_type"] = _imaging_type(e.get("summary", ""))
                imaging.append(payload)
        imaging = imaging[:5]

        return {
            "clinic_name": clinic_name,
            "record_count": len(serialized),
            "recent_imaging": imaging,
            "pending_request_count": 0,
            "approved_record_count": 0,
            "note": "Clinic access-request flow removed; facility uses ConsentRecord.",
        }


def _handle_tools_call(name: str, args: dict):
    id_token = args.get("id_token")
    uid = _uid_from_token(id_token)

    if name == "timeline.list":
        return _tool_timeline_list(uid)
    if name == "imaging.list":
        return _tool_imaging_list(uid)
    if name == "records.search":
        return _tool_records_search(uid, str(args.get("query") or ""), int(args.get("n_results") or 5))
    if name == "chat.global":
        return _tool_chat_global(uid, str(args.get("question") or ""))
    if name == "clinic.summary":
        return _tool_clinic_summary(uid, str(args.get("clinic_name") or "My Clinic"))
    if name == "insurance.upsert":
        from backend.app import InsurancePayload, upsert_insurance  # lazy import
        payload = InsurancePayload(
            payer_name=str(args.get("payer_name") or ""),
            plan_name=args.get("plan_name"),
            member_id=str(args.get("member_id") or ""),
            group_id=args.get("group_id"),
            phone=args.get("phone"),
        )
        with Session(engine) as session:
            # Call underlying logic directly (no FastAPI Request in MCP path)
            now = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
            blob = json.dumps(payload.model_dump(), ensure_ascii=False).encode("utf-8")
            from backend.app import Insurance, _fernet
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
            return {"ok": True}
    if name == "appointments.recommend":
        from backend.app import RecommendPayload, recommend_providers  # noqa
        rp = RecommendPayload(
            chief_complaint=str(args.get("chief_complaint") or ""),
            preferred_zip=str(args.get("preferred_zip") or ""),
            max_distance_km=float(args.get("max_distance_km") or 25.0),
            insurance_required=bool(args.get("insurance_required") if args.get("insurance_required") is not None else True),
        )
        with Session(engine) as session:
            # Call the underlying function directly (Request/audit IP omitted in MCP context).
            return recommend_providers(rp, None, session, {"uid": uid})
    if name == "appointments.schedule":
        from backend.app import SchedulePayload, schedule_appointment  # noqa
        sp = SchedulePayload(
            appointment_request_id=str(args.get("appointment_request_id") or ""),
            provider_id=str(args.get("provider_id") or ""),
            scheduled_time=str(args.get("scheduled_time") or ""),
            note=str(args.get("note") or ""),
        )
        with Session(engine) as session:
            return schedule_appointment(sp, None, session, {"uid": uid})
    raise ValueError("Unknown tool")


def main():
    # MCP initialize handshake (we accept but don't require it).
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            _error(None, -32700, "Parse error")
            continue

        method = msg.get("method")
        id_ = msg.get("id")
        params = msg.get("params") or {}

        try:
            if method == "initialize":
                _result(id_, {"capabilities": {"tools": {}}, "serverInfo": {"name": "myhealthai-mcp", "version": "0.1.0"}})
                continue
            if method == "tools/list":
                _result(id_, {"tools": TOOLS})
                continue
            if method == "tools/call":
                tool_name = params.get("name")
                args = params.get("arguments") or {}
                data = _handle_tools_call(tool_name, args)
                # MCP tool response format: list of content blocks.
                _result(id_, {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]})
                continue

            _error(id_, -32601, "Method not found")
        except ValueError as e:
            _error(id_, -32602, str(e))
        except Exception as e:
            _error(id_, -32000, f"Server error: {e}")


if __name__ == "__main__":
    main()

