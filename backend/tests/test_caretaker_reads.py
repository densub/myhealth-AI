"""Caretaker-scoped read APIs (medications, providers, appointments)."""

import uuid

from backend.models import ConsentRecord, ConsentStatus


def _active_consent_r(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "Res A"}).json()["resident_id"]
    cid = str(uuid.uuid4())
    db_session.add(
        ConsentRecord(
            id=cid,
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="facility_admin",
            status=ConsentStatus.active,
        )
    )
    db_session.commit()
    return rid


def test_caretaker_medications_and_providers(client, db_session):
    rid = _active_consent_r(client, db_session)
    assert client.post("/providers/seed").status_code == 200
    m = client.get(f"/caretaker/residents/{rid}/medications")
    assert m.status_code == 200
    assert "medications" in m.json()
    p = client.get(f"/caretaker/residents/{rid}/providers")
    assert p.status_code == 200
    assert len(p.json().get("providers", [])) >= 1


def test_caretaker_appointments_flow(client, db_session):
    rid = _active_consent_r(client, db_session)
    assert client.post("/providers/seed").status_code == 200
    rec = client.post(
        f"/caretaker/residents/{rid}/appointments",
        json={
            "chief_complaint": "follow-up headache",
            "preferred_zip": "10001",
            "max_distance_km": 40,
            "insurance_required": False,
            "clinic_name": "My Clinic",
        },
    )
    assert rec.status_code == 200
    ar_id = rec.json()["appointment_request_id"]
    top = rec.json()["top3"]
    assert len(top) >= 1
    pid = top[0]["provider_id"]
    sch = client.post(
        "/appointments/schedule",
        json={
            "appointment_request_id": ar_id,
            "provider_id": pid,
            "scheduled_time": "2026-05-01T10:00:00",
            "note": "Caretaker-requested",
        },
    )
    assert sch.status_code == 200
    lst = client.get(f"/caretaker/residents/{rid}/appointments")
    assert lst.status_code == 200
    appts = lst.json().get("appointments", [])
    assert len(appts) >= 1
    assert appts[0].get("status") == "requested"
    appt_id = appts[0]["id"]
    conf = client.put(f"/staff/appointments/{appt_id}/confirm")
    assert conf.status_code == 200
    lst2 = client.get(f"/caretaker/residents/{rid}/appointments")
    statuses = {a["id"]: a["status"] for a in lst2.json().get("appointments", [])}
    assert statuses.get(appt_id) == "confirmed"
