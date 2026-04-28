"""Consent invite → public form → admin approve (engineering plan)."""

from backend.models import ConsentRecord, ConsentStatus


def _facility_with_admin_and_resident(client, db_session):
    client.post("/admin/bootstrap")
    r = client.post("/admin/residents", json={"name": "Ada Lovelace"})
    rid = r.json()["resident_id"]
    return rid


def test_consent_invite_list_approve_flow(client, db_session):
    rid = _facility_with_admin_and_resident(client, db_session)
    inv = client.post(
        f"/admin/residents/{rid}/consent",
        json={"invite_email": "family@example.com"},
    )
    assert inv.status_code == 200
    token = inv.json()["invite_token"]
    cid = inv.json()["consent_id"]

    listed = client.get(f"/admin/residents/{rid}/consent")
    assert listed.status_code == 200
    assert any(row["id"] == cid for row in listed.json())

    pub = client.get(f"/consent/{token}")
    assert pub.status_code == 200
    assert pub.json()["status"] in ("pending_consent", "pending_invite")

    sub = client.post(f"/consent/{token}", json={"guardian_mode": False})
    assert sub.status_code == 200
    assert sub.json()["status"] == "pending_approval"

    pending = client.get("/admin/consent/pending")
    assert pending.status_code == 200
    assert any(x["consent_id"] == cid for x in pending.json())

    ap = client.post(f"/admin/consent/{cid}/approve")
    assert ap.status_code == 200

    tl = client.get(f"/caretaker/residents/{rid}/timeline")
    assert tl.status_code == 200

    me = client.get("/caretaker/residents")
    assert me.status_code == 200
    assert any(x["resident_id"] == rid for x in me.json())


def test_consent_reject(client, db_session):
    rid = _facility_with_admin_and_resident(client, db_session)
    inv = client.post(f"/admin/residents/{rid}/consent", json={"invite_email": "x@y.com"})
    token = inv.json()["invite_token"]
    cid = inv.json()["consent_id"]
    assert client.post(f"/consent/{token}", json={"guardian_mode": True}).status_code == 200
    assert client.post(f"/admin/consent/{cid}/reject", json={"reason": "no POA"}).status_code == 200
    c = db_session.get(ConsentRecord, cid)
    assert c.status == ConsentStatus.revoked
    assert "POA" in (c.reject_reason or "")


def test_consent_revoke_delete(client, db_session):
    rid = _facility_with_admin_and_resident(client, db_session)
    inv = client.post(f"/admin/residents/{rid}/consent", json={"invite_email": "z@z.com"})
    cid = inv.json()["consent_id"]
    assert client.delete(f"/admin/residents/{rid}/consent/{cid}").status_code == 200
    c = db_session.get(ConsentRecord, cid)
    assert c.status == ConsentStatus.revoked


def test_consent_invalid_token(client):
    assert client.get("/consent/not-a-real-token").status_code == 404


def test_post_death_sets_consent_expires_at(client, db_session):
    import uuid
    from datetime import datetime

    from backend.models import ConsentRecord, ConsentStatus

    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "Deceased Test"}).json()["resident_id"]
    cid = str(uuid.uuid4())
    db_session.add(
        ConsentRecord(
            id=cid,
            resident_id=rid,
            caretaker_uid="family-uid",
            granted_by_uid="admin",
            status=ConsentStatus.active,
        )
    )
    db_session.commit()
    assert client.put(f"/admin/residents/{rid}", json={"status": "deceased"}).status_code == 200
    c = db_session.get(ConsentRecord, cid)
    assert c.expires_at is not None
    assert c.expires_at > datetime.utcnow()
