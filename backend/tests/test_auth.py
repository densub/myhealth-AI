"""Authorization helpers for facility staff vs family caretakers (engineering plan)."""

import uuid

from sqlmodel import select

from backend.auth import get_facility_user, staff_allowed_resident_ids
from backend.models import ConsentRecord, ConsentStatus, Facility, FacilityUser, Resident, StaffResidentAssignment


def _bootstrap_facility_and_resident(client):
    assert client.post("/admin/bootstrap").status_code == 200
    r = client.post("/admin/residents", json={"name": "Test Resident", "room_number": "101"})
    assert r.status_code == 200
    return r.json()["resident_id"]


def test_require_caretaker_access_valid_consent(client, db_session):
    rid = _bootstrap_facility_and_resident(client)
    db_session.add(
        ConsentRecord(
            id=str(uuid.uuid4()),
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="facility_admin",
            status=ConsentStatus.active,
        )
    )
    db_session.commit()
    res = client.get(f"/caretaker/residents/{rid}/timeline")
    assert res.status_code == 200
    data = res.json()
    assert isinstance(data.get("events"), list)


def test_require_caretaker_access_revoked(client, db_session):
    rid = _bootstrap_facility_and_resident(client)
    db_session.add(
        ConsentRecord(
            id=str(uuid.uuid4()),
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="facility_admin",
            status=ConsentStatus.revoked,
        )
    )
    db_session.commit()
    assert client.get(f"/caretaker/residents/{rid}/timeline").status_code == 403


def test_require_caretaker_access_wrong_resident(client, db_session):
    rid = _bootstrap_facility_and_resident(client)
    db_session.add(
        ConsentRecord(
            id=str(uuid.uuid4()),
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="facility_admin",
            status=ConsentStatus.active,
        )
    )
    db_session.commit()
    assert client.get("/caretaker/residents/other-id/timeline").status_code == 403


def test_require_caretaker_access_no_consent(client):
    rid = _bootstrap_facility_and_resident(client)
    assert client.get(f"/caretaker/residents/{rid}/timeline").status_code == 403


def test_require_facility_access_correct_facility(client):
    client.post("/admin/bootstrap")
    r = client.get("/admin/residents")
    assert r.status_code == 200
    assert r.json() == []


def test_require_facility_access_wrong_facility_unregistered(client, db_session):
    """User with no FacilityUser row cannot access facility endpoints."""
    db_session.add(Facility(id="f-other", name="Other"))
    db_session.add(
        FacilityUser(
            id=str(uuid.uuid4()),
            facility_id="f-other",
            firebase_uid="someone-else",
            role="facility_admin",
        )
    )
    db_session.commit()
    assert client.get("/admin/residents").status_code == 403


def test_pending_staff_link_migrates_resident_assignments(db_session):
    """Pre-sign-in assignments use pending:{uuid}; linking staff to Firebase UID must preserve them."""
    fid = str(uuid.uuid4())
    rid = str(uuid.uuid4())
    pending_uid = f"pending:{uuid.uuid4()}"
    db_session.add(Facility(id=fid, name="Link test"))
    db_session.add(
        FacilityUser(
            id=str(uuid.uuid4()),
            facility_id=fid,
            firebase_uid="admin-test",
            role="facility_admin",
            staff_access_scope="full",
            mock_staff_role="admin",
        )
    )
    db_session.add(
        FacilityUser(
            id=str(uuid.uuid4()),
            facility_id=fid,
            firebase_uid=pending_uid,
            role="staff",
            email="nurse@facility.test",
            staff_access_scope="assigned",
            mock_staff_role="nurse",
        )
    )
    db_session.add(Resident(id=rid, facility_id=fid, name="R"))
    aid = str(uuid.uuid4())
    db_session.add(
        StaffResidentAssignment(
            id=aid,
            facility_id=fid,
            staff_firebase_uid=pending_uid,
            resident_id=rid,
        )
    )
    db_session.commit()

    fu = get_facility_user(db_session, {"uid": "linked-staff-uid", "email": "nurse@facility.test"})
    assert fu.firebase_uid == "linked-staff-uid"
    rows = db_session.exec(select(StaffResidentAssignment).where(StaffResidentAssignment.id == aid)).all()
    assert len(rows) == 1
    assert rows[0].staff_firebase_uid == "linked-staff-uid"
    allowed = staff_allowed_resident_ids(db_session, fu)
    assert allowed == {rid}
