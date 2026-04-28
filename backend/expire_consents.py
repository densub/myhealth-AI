"""Mark active consent records as expired when expires_at has passed (cron-friendly)."""

from datetime import datetime

from sqlmodel import Session, select

from backend.models import ConsentRecord, ConsentStatus


def expire_stale_consent_records(session: Session) -> int:
    now = datetime.utcnow()
    n = 0
    rows = session.exec(select(ConsentRecord).where(ConsentRecord.status == ConsentStatus.active)).all()
    for c in rows:
        if c.expires_at and c.expires_at < now:
            c.status = ConsentStatus.expired
            session.add(c)
            n += 1
    if n:
        session.commit()
    return n
