"""
Phase-2 EHR polling worker (PointClickCare placeholder).

Poll interval: INGEST_POLL_INTERVAL seconds (default 900).
Run: python -m backend.ingest_ehr
"""

import logging
import os
import time

from sqlmodel import Session, select

from backend.db import engine, init_db
from backend.expire_consents import expire_stale_consent_records
from backend.models import Facility

logger = logging.getLogger(__name__)


def main():
    logging.basicConfig(level=logging.INFO)
    init_db()
    interval = int(os.getenv("INGEST_POLL_INTERVAL", "900"))
    logger.info("ingest_ehr worker starting (interval=%ss)", interval)
    while True:
        try:
            with Session(engine) as session:
                expire_stale_consent_records(session)
                rows = session.exec(select(Facility).where(Facility.ehr_system != "manual")).all()
                for fac in rows:
                    logger.info(
                        "EHR poll placeholder for facility %s (%s) — wire PointClickCare when creds exist",
                        fac.id,
                        fac.ehr_system,
                    )
        except Exception as e:
            logger.error("ingest_ehr loop error: %s", e)
        time.sleep(max(60, interval))


if __name__ == "__main__":
    main()
