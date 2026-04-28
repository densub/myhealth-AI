import json
import logging
import os
from datetime import datetime
from typing import Optional

import firebase_admin
from cryptography.fernet import Fernet
from fastapi import Depends, Header, HTTPException, Request
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials as firebase_credentials
from sqlmodel import Session, select

from backend.models import AuditLog, ConsentRecord, ConsentStatus, FacilityUser, Resident, StaffResidentAssignment

logger = logging.getLogger(__name__)

AUTH_MODE = (os.getenv("AUTH_MODE") or "disabled").strip().lower()
FIREBASE_PROJECT_ID = (os.getenv("FIREBASE_PROJECT_ID") or "").strip()
FIREBASE_SERVICE_ACCOUNT_PATH = (os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or "").strip()
FIREBASE_SERVICE_ACCOUNT_JSON = (os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON") or "").strip()
# Alias used in some tooling
FIREBASE_CREDENTIALS_PATH = (os.getenv("FIREBASE_CREDENTIALS_PATH") or "").strip()


def _init_firebase_admin():
    if firebase_admin._apps:
        return
    if AUTH_MODE != "firebase":
        return
    cred = None
    if FIREBASE_SERVICE_ACCOUNT_JSON:
        try:
            cred = firebase_credentials.Certificate(json.loads(FIREBASE_SERVICE_ACCOUNT_JSON))
        except Exception:
            cred = None
    if cred is None and FIREBASE_SERVICE_ACCOUNT_PATH:
        cred = firebase_credentials.Certificate(FIREBASE_SERVICE_ACCOUNT_PATH)
    if cred is None and FIREBASE_CREDENTIALS_PATH and os.path.exists(FIREBASE_CREDENTIALS_PATH):
        cred = firebase_credentials.Certificate(FIREBASE_CREDENTIALS_PATH)
    if cred is None:
        raise RuntimeError(
            "AUTH_MODE=firebase requires FIREBASE_SERVICE_ACCOUNT_PATH, "
            "FIREBASE_SERVICE_ACCOUNT_JSON, or FIREBASE_CREDENTIALS_PATH"
        )
    firebase_admin.initialize_app(cred, {"projectId": FIREBASE_PROJECT_ID} if FIREBASE_PROJECT_ID else None)


def require_auth(authorization: str | None = Header(default=None)) -> dict:
    if AUTH_MODE == "disabled":
        return {"uid": "dev", "email": "dev@local"}
    if AUTH_MODE != "firebase":
        raise HTTPException(status_code=500, detail="Unknown AUTH_MODE")

    _init_firebase_admin()
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Authorization bearer token")
    token = authorization.split(" ", 1)[1].strip()
    try:
        return firebase_auth.verify_id_token(token)
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid auth token")


def uid(decoded: dict) -> str:
    return (decoded.get("uid") or decoded.get("sub") or "").strip()


# Backwards-compatible names for legacy imports from backend.app
_uid = uid


def fernet() -> Fernet:
    key = (os.getenv("DATA_ENCRYPTION_KEY") or "").strip()
    if not key:
        raise HTTPException(status_code=500, detail="Server encryption key not configured")
    try:
        return Fernet(key.encode("utf-8"))
    except Exception:
        raise HTTPException(status_code=500, detail="Invalid server encryption key")


def audit(
    session: Session,
    owner_uid: str,
    action: str,
    resource_id: str,
    request: Optional[Request] = None,
    resident_id: Optional[str] = None,
):
    try:
        session.add(
            AuditLog(
                owner_uid=owner_uid,
                resident_id=resident_id,
                action=action,
                resource_id=resource_id,
                created_at=datetime.utcnow().strftime("%Y-%m-%d %H:%M"),
                ip=(request.client.host if request and request.client else ""),
            )
        )
        session.commit()
    except Exception as e:
        logger.error(
            "AuditLog write failed: %s | action=%s | resource=%s | uid=%s",
            e,
            action,
            resource_id,
            owner_uid,
        )


_audit = audit


def get_facility_user(session: Session, user: dict) -> FacilityUser:
    """Resolve facility membership by Firebase uid, or link a pending email-only staff row on first sign-in."""
    fuid = uid(user)
    fu = session.exec(select(FacilityUser).where(FacilityUser.firebase_uid == fuid)).first()
    if fu:
        return fu
    email = (user.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=403, detail="Not associated with any facility")
    matches = session.exec(
        select(FacilityUser).where(
            FacilityUser.email == email,
            FacilityUser.role == "staff",
        )
    ).all()
    pending = [m for m in matches if str(m.firebase_uid).startswith("pending:")]
    if len(pending) != 1:
        raise HTTPException(status_code=403, detail="Not associated with any facility")
    pu = pending[0]
    old_uid = pu.firebase_uid
    pu.firebase_uid = fuid
    session.add(pu)
    for a in session.exec(
        select(StaffResidentAssignment).where(
            StaffResidentAssignment.facility_id == pu.facility_id,
            StaffResidentAssignment.staff_firebase_uid == old_uid,
        )
    ).all():
        a.staff_firebase_uid = fuid
        session.add(a)
    session.commit()
    session.refresh(pu)
    return pu


def staff_allowed_resident_ids(session: Session, fu: FacilityUser) -> set[str] | None:
    """
    None = facility admin (caller treats as all residents in facility).
    Empty set = staff with no effective residents.
    Non-empty set = allowed resident ids for this staff user.
    """
    if fu.role == "facility_admin":
        return None
    if fu.role != "staff":
        return set()
    scope = (getattr(fu, "staff_access_scope", None) or "assigned").strip().lower()
    if scope == "all_residents":
        rows = session.exec(select(Resident).where(Resident.facility_id == fu.facility_id)).all()
        return {r.id for r in rows}
    rows = session.exec(
        select(StaffResidentAssignment.resident_id).where(
            StaffResidentAssignment.facility_id == fu.facility_id,
            StaffResidentAssignment.staff_firebase_uid == fu.firebase_uid,
        )
    ).all()
    return set(rows) if rows else set()


def assert_facility_user_may_access_resident(session: Session, fu: FacilityUser, resident_id: str) -> Resident:
    """Admins: any resident in facility. Staff: assignment list or all-residents scope."""
    r = session.get(Resident, resident_id)
    if not r or r.facility_id != fu.facility_id:
        raise HTTPException(status_code=403, detail="Resident not at your facility")
    if fu.role == "facility_admin":
        return r
    if fu.role == "staff":
        allowed = staff_allowed_resident_ids(session, fu)
        if not allowed or resident_id not in allowed:
            raise HTTPException(status_code=403, detail="You are not assigned to this resident")
        return r
    raise HTTPException(status_code=403, detail="Invalid facility role")


def require_facility_access(role: str = "any"):
    from backend.db import get_session

    def dep(session: Session = Depends(get_session), user: dict = Depends(require_auth)) -> FacilityUser:
        fu = get_facility_user(session, user)
        if role != "any" and fu.role != role:
            raise HTTPException(status_code=403, detail=f"Role '{role}' required")
        return fu

    return dep


def require_resident_access(role: str = "any"):
    """
    Use as Depends(require_resident_access()).
    The route must declare a path/query parameter named ``resident_id`` so FastAPI can inject it.
    """

    from backend.db import get_session

    def dep(
        resident_id: str,
        session: Session = Depends(get_session),
        user: dict = Depends(require_auth),
    ) -> FacilityUser:
        fu = get_facility_user(session, user)
        if role != "any" and fu.role != role:
            raise HTTPException(status_code=403, detail=f"Role '{role}' required")
        assert_facility_user_may_access_resident(session, fu, resident_id)
        return fu

    return dep


def require_caretaker_access():
    """Depends(require_caretaker_access()) — route must expose ``resident_id`` (path param)."""

    from backend.db import get_session

    def dep(
        resident_id: str,
        session: Session = Depends(get_session),
        user: dict = Depends(require_auth),
    ) -> ConsentRecord:
        caretaker_uid = uid(user)
        consent = session.exec(
            select(ConsentRecord)
            .where(ConsentRecord.caretaker_uid == caretaker_uid)
            .where(ConsentRecord.resident_id == resident_id)
            .where(ConsentRecord.status == ConsentStatus.active)
        ).first()
        if not consent:
            raise HTTPException(status_code=403, detail="Access not authorized")
        if consent.expires_at and datetime.utcnow() > consent.expires_at:
            raise HTTPException(status_code=403, detail="Access has expired")
        return consent

    return dep
