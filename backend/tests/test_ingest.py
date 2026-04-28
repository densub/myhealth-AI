"""EHR ingest internal API (engineering plan test matrix)."""

from backend.models import Resident


def test_ingest_malformed_facility_returns_404(client, db_session):
    client.post("/admin/bootstrap")
    h = {"X-Internal-Key": "test-internal-secret"}
    r = client.post(
        "/internal/ehr/ingest/not-a-real-facility-id",
        json={"events": [{"resident_ehr_id": "x", "source_event_id": "1", "date": "20260101", "summary": "s"}]},
        headers=h,
    )
    assert r.status_code == 404


def test_ingest_skips_unknown_resident_ehr_id(client, db_session):
    client.post("/admin/bootstrap")
    rid = client.post("/admin/residents", json={"name": "Only"}).json()["resident_id"]
    row = db_session.get(Resident, rid)
    fid = row.facility_id
    h = {"X-Internal-Key": "test-internal-secret"}
    r = client.post(
        f"/internal/ehr/ingest/{fid}",
        json={
            "events": [
                {
                    "resident_ehr_id": "unknown-pcc-id",
                    "source_event_id": "z1",
                    "date": "2026-01-02",
                    "summary": "orphan",
                    "category": "general",
                }
            ]
        },
        headers=h,
    )
    assert r.status_code == 200
    assert r.json().get("created") == 0
    assert r.json().get("skipped") >= 1
