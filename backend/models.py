import os
import uuid
from datetime import datetime
from enum import Enum
from typing import Optional

from sqlalchemy import Column
from sqlalchemy.dialects.postgresql import BYTEA
from sqlalchemy.types import LargeBinary
from sqlmodel import Field, SQLModel

_DB_URL = os.getenv("DATABASE_URL", "sqlite:///./data/app.db")
_IS_PG = _DB_URL.startswith("postgres")


def _binary_col():
    return Column(BYTEA if _IS_PG else LargeBinary)


# ---------------------------------------------------------------------------
# Platform models (new)
# ---------------------------------------------------------------------------

class Facility(SQLModel, table=True):
    id: str = Field(primary_key=True, default_factory=lambda: str(uuid.uuid4()))
    name: str
    address: Optional[str] = None
    ehr_system: str = Field(default="manual")  # "pointclickcare" | "matrixcare" | "manual"
    ehr_api_token: Optional[bytes] = Field(default=None, sa_column=_binary_col())
    ehr_token_expires_at: Optional[datetime] = None
    baa_signed_at: Optional[datetime] = None
    last_ingested_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)


class FacilityUser(SQLModel, table=True):
    id: str = Field(primary_key=True, default_factory=lambda: str(uuid.uuid4()))
    facility_id: str = Field(index=True)
    firebase_uid: str = Field(index=True)
    role: str  # "facility_admin" | "staff"
    # Staff onboarded by admin email (Google sign-in links on first successful auth when token email matches).
    email: Optional[str] = Field(default=None, index=True)
    # staff only: "assigned" (StaffResidentAssignment rows) | "all_residents" (entire facility census for ops staff).
    staff_access_scope: str = Field(default="assigned")
    # Mock duty role for UX / future RBAC (care_staff | nurse | activities | read_only).
    mock_staff_role: str = Field(default="care_staff")
    created_at: datetime = Field(default_factory=datetime.utcnow)


class StaffResidentAssignment(SQLModel, table=True):
    """Which residents a staff member may view and act on (admins are not listed; they see all)."""

    id: str = Field(primary_key=True, default_factory=lambda: str(uuid.uuid4()))
    facility_id: str = Field(index=True)
    staff_firebase_uid: str = Field(index=True)
    resident_id: str = Field(index=True)
    created_at: datetime = Field(default_factory=datetime.utcnow)


class Resident(SQLModel, table=True):
    id: str = Field(primary_key=True, default_factory=lambda: str(uuid.uuid4()))
    facility_id: str = Field(index=True)
    name: str
    dob: Optional[str] = None
    room_number: Optional[str] = None
    ehr_resident_id: Optional[str] = None
    status: str = Field(default="active")  # "active" | "deceased" | "discharged"
    created_at: datetime = Field(default_factory=datetime.utcnow)


class ConsentStatus(str, Enum):
    pending_invite = "pending_invite"
    pending_consent = "pending_consent"
    pending_approval = "pending_approval"
    active = "active"
    revoked = "revoked"
    expired = "expired"


class ConsentRecord(SQLModel, table=True):
    id: str = Field(primary_key=True, default_factory=lambda: str(uuid.uuid4()))
    resident_id: str = Field(index=True)
    # Populated when the invitee completes the consent form with Firebase; placeholder until then.
    caretaker_uid: str = Field(default="", index=True)
    granted_by_uid: str = Field(default="")
    guardian_mode: bool = Field(default=False)
    status: ConsentStatus = Field(default=ConsentStatus.pending_invite)
    invite_email: Optional[str] = Field(default=None, index=True)
    invite_token: Optional[str] = Field(default=None, index=True)  # time-limited token in email link
    invite_token_expires_at: Optional[datetime] = None
    granted_at: Optional[datetime] = None
    revoked_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None  # set on death: now + 30 days
    reject_reason: Optional[str] = Field(default=None)
    created_at: datetime = Field(default_factory=datetime.utcnow)


class AlertPreference(SQLModel, table=True):
    id: str = Field(primary_key=True, default_factory=lambda: str(uuid.uuid4()))
    caretaker_uid: str = Field(index=True)
    resident_id: str = Field(index=True)
    min_criticality: str = Field(default="urgent")  # "urgent" | "routine"
    email: str = Field(default="")
    created_at: datetime = Field(default_factory=datetime.utcnow)


# ---------------------------------------------------------------------------
# Existing models (extended with resident_id, keeping owner_uid for compat)
# ---------------------------------------------------------------------------

class Event(SQLModel, table=True):
    event_id: str = Field(primary_key=True)
    owner_uid: str = Field(index=True, default="")
    resident_id: Optional[str] = Field(default=None, index=True)
    date: str = Field(default="unknown", index=True)
    summary: str = Field(default="")
    source_file: str = Field(default="")
    category: str = Field(default="")
    source_event_id: Optional[str] = Field(default=None, index=True)  # EHR idempotency key


class Conversation(SQLModel, table=True):
    id: str = Field(primary_key=True)
    owner_uid: str = Field(index=True, default="")
    resident_id: Optional[str] = Field(default=None, index=True)
    workspace_id: str = Field(index=True, default="personal")
    patient_id: str = Field(index=True, default="self")
    viewer_role: str = Field(index=True, default="patient")
    thread_type: str = Field(default="ai_chat")  # "ai_chat" | "care_team"
    messages_json: str = Field(default="[]")
    created_at: str = Field(default="")
    updated_at: str = Field(default="")


class Note(SQLModel, table=True):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), primary_key=True)
    owner_uid: str = Field(index=True, default="")
    resident_id: Optional[str] = Field(default=None, index=True)
    type: str = Field(index=True, default="note")
    category: str = Field(index=True, default="")
    content: str = Field(default="")
    is_family_note: bool = Field(default=False)  # visible to family group only, not staff
    created_at: str = Field(default="")
    workspace_id: str = Field(index=True, default="personal")
    patient_id: str = Field(index=True, default="self")
    viewer_role: str = Field(index=True, default="patient")
    metadata_json: str = Field(default="{}")


class Document(SQLModel, table=True):
    id: str = Field(primary_key=True)
    owner_uid: str = Field(index=True)
    resident_id: Optional[str] = Field(default=None, index=True)
    filename: str = Field(default="")
    content_type: str = Field(default="")
    comment: str = Field(default="")
    created_at: str = Field(default="")
    sha256: str = Field(default="", index=True)
    encrypted_bytes: Optional[bytes] = Field(default=None, sa_column=_binary_col())


class AuditLog(SQLModel, table=True):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), primary_key=True)
    owner_uid: str = Field(index=True, default="")
    resident_id: Optional[str] = Field(default=None, index=True)
    action: str = Field(index=True, default="")
    resource_id: str = Field(index=True, default="")
    created_at: str = Field(default="")
    ip: str = Field(default="")


class Insurance(SQLModel, table=True):
    id: str = Field(primary_key=True)
    owner_uid: str = Field(index=True)
    resident_id: Optional[str] = Field(default=None, index=True)
    created_at: str = Field(default="")
    updated_at: str = Field(default="")
    payer_name: str = Field(default="", index=True)
    member_id_last4: str = Field(default="")
    encrypted_json: Optional[bytes] = Field(default=None, sa_column=_binary_col())


class Provider(SQLModel, table=True):
    id: str = Field(primary_key=True)
    resident_id: Optional[str] = Field(default=None, index=True)
    name: str = Field(index=True)
    specialty: str = Field(index=True, default="")
    phone: str = Field(default="")
    address: str = Field(default="")
    city: str = Field(default="")
    state: str = Field(default="")
    zip: str = Field(index=True, default="")
    lat: float = Field(default=0.0)
    lng: float = Field(default=0.0)
    accepted_payers_json: str = Field(default="[]")
    accepts_new_patients: bool = Field(default=True)
    booking_url: str = Field(default="")


class AppointmentRequest(SQLModel, table=True):
    id: str = Field(primary_key=True)
    owner_uid: str = Field(index=True)
    resident_id: Optional[str] = Field(default=None, index=True)
    created_at: str = Field(default="")
    chief_complaint: str = Field(default="")
    diagnosis_hint: str = Field(default="")
    max_distance_km: float = Field(default=25.0)
    preferred_zip: str = Field(default="")
    insurance_required: bool = Field(default=True)
    recommendations_json: str = Field(default="[]")


class Appointment(SQLModel, table=True):
    id: str = Field(primary_key=True)
    owner_uid: str = Field(index=True)
    resident_id: Optional[str] = Field(default=None, index=True)
    created_at: str = Field(default="")
    provider_id: str = Field(index=True)
    scheduled_time: str = Field(default="")
    status: str = Field(default="scheduled")  # scheduled|requested|confirmed|cancelled
    notes: str = Field(default="")


