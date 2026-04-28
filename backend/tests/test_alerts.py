"""Alert pipeline smoke tests (engineering plan)."""

from backend import alerts
from backend.models import Event


def test_analyze_and_alert_empty_events_noop(db_session):
    alerts.analyze_and_alert("nonexistent-resident", [], db_session)


def test_analyze_and_alert_openai_failure_does_not_raise(db_session, monkeypatch):
    def boom(*_a, **_k):
        raise RuntimeError("openai down")

    monkeypatch.setattr(alerts, "_run_llm_analysis", boom)
    ev = Event(
        event_id="e1",
        owner_uid="dev",
        resident_id="r1",
        date="20260101",
        summary="fall reported",
        category="incident",
        source_file="",
    )
    db_session.add(ev)
    db_session.commit()
    alerts.analyze_and_alert("r1", [ev], db_session)
