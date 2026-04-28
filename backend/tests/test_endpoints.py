"""Facility staff vs caretaker endpoint matrix (engineering plan)."""

import uuid

from backend.models import ConsentRecord, ConsentStatus, Facility, FacilityUser, Resident


def test_staff_daily_log_correct_facility(client, db_session):
    assert client.post("/admin/bootstrap").status_code == 200
    rid = client.post("/admin/residents", json={"name": "R1"}).json()["resident_id"]
    r = client.post(
        "/staff/residents/{}/daily-log".format(rid),
        json={"summary": "Doing well", "category": "general"},
    )
    assert r.status_code == 200
    assert r.json().get("event_id")


def test_staff_daily_log_wrong_facility(client, db_session):
    client.post("/admin/bootstrap")
    db_session.add(Facility(id="f2", name="Other F"))
    db_session.add(
        FacilityUser(
            id=str(uuid.uuid4()),
            facility_id="f2",
            firebase_uid="intruder",
            role="staff",
        )
    )
    rid = client.post("/admin/residents", json={"name": "R2"}).json()["resident_id"]
    # dev user is facility_admin at default facility, not intruder — simulate wrong facility by orphan resident
    other = Resident(id=str(uuid.uuid4()), facility_id="f2", name="Elsewhere")
    db_session.add(other)
    db_session.commit()
    assert (
        client.post(
            f"/staff/residents/{other.id}/daily-log",
            json={"summary": "x", "category": "general"},
        ).status_code
        == 403
    )


def test_caretaker_insurance_update(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "R3"}).json()["resident_id"]
    db_session.add(
        ConsentRecord(
            id=str(uuid.uuid4()),
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="admin",
            status=ConsentStatus.active,
        )
    )
    db_session.commit()
    res = client.put(
        f"/caretaker/residents/{rid}/insurance",
        json={
            "payer_name": "Aetna",
            "member_id": "XYZ123456789",
            "plan_name": "Gold",
            "group_id": "",
            "phone": "",
            "policy_holder": "",
            "comment": "",
        },
    )
    assert res.status_code == 200


def test_caretaker_messages_and_staff_reply(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "R4"}).json()["resident_id"]
    db_session.add(
        ConsentRecord(
            id=str(uuid.uuid4()),
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="admin",
            status=ConsentStatus.active,
        )
    )
    db_session.commit()
    assert client.post(f"/caretaker/residents/{rid}/messages", json={"body": "Hello team"}).status_code == 200
    inbox = client.get("/staff/messages")
    assert inbox.status_code == 200
    threads = inbox.json().get("threads") or []
    assert len(threads) >= 1
    tid = threads[0]["thread_id"]
    assert client.post(f"/staff/messages/{tid}/reply", json={"body": "We are on it"}).status_code == 200
    msgs = client.get(f"/caretaker/residents/{rid}/messages").json().get("messages") or []
    assert any(m.get("role") == "staff" for m in msgs)

def test_admin_can_upload_medical_record(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "R-doc"}).json()["resident_id"]
    files = {"file": ("lab.pdf", b"%PDF-1.4 test", "application/pdf")}
    data = {"comment": "Lab results"}
    r = client.post(f"/admin/residents/{rid}/documents/upload", files=files, data=data)
    assert r.status_code == 200
    doc_id = r.json().get("document_id")
    assert doc_id
    listing = client.get(f"/admin/residents/{rid}/documents")
    assert listing.status_code == 200
    assert any(d.get("id") == doc_id for d in (listing.json() or []))

def test_admin_resident_timeline_endpoint(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "R-timeline"}).json()["resident_id"]
    res = client.get(f"/admin/residents/{rid}/timeline")
    assert res.status_code == 200
    j = res.json()
    assert "events" in j
    assert isinstance(j.get("events"), list)


def test_internal_ingest_idempotent(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "EHR"}).json()["resident_id"]
    res_row = db_session.get(Resident, rid)
    fid = res_row.facility_id
    res_row.ehr_resident_id = "PCC-999"
    db_session.add(res_row)
    db_session.commit()

    body = {
        "events": [
            {
                "resident_ehr_id": "PCC-999",
                "source_event_id": "ext-1",
                "date": "2026-04-20",
                "summary": "Vitals stable",
                "category": "vitals",
            }
        ]
    }
    h = {"X-Internal-Key": "test-internal-secret"}
    a = client.post(f"/internal/ehr/ingest/{fid}", json=body, headers=h)
    assert a.status_code == 200
    assert a.json().get("created") == 1
    b = client.post(f"/internal/ehr/ingest/{fid}", json=body, headers=h)
    assert b.status_code == 200
    assert b.json().get("skipped") >= 1


def test_internal_expire_consents(client, db_session):
    from datetime import datetime, timedelta

    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "R5"}).json()["resident_id"]
    cid = str(uuid.uuid4())
    db_session.add(
        ConsentRecord(
            id=cid,
            resident_id=rid,
            caretaker_uid="dev",
            granted_by_uid="a",
            status=ConsentStatus.active,
            expires_at=datetime.utcnow() - timedelta(days=1),
        )
    )
    db_session.commit()
    h = {"X-Internal-Key": "test-internal-secret"}
    r = client.post("/internal/cron/expire-consents", headers=h)
    assert r.status_code == 200
    assert r.json().get("expired_count", 0) >= 1
    c = db_session.get(ConsentRecord, cid)
    assert c.status == ConsentStatus.expired


def test_auth_me(client):
    client.post("/admin/bootstrap")
    me = client.get("/auth/me")
    assert me.status_code == 200
    j = me.json()
    assert j.get("firebase_uid") == "dev"
    assert j.get("role") == "facility_admin"
    assert j.get("facility_id")
