"""
Database engine, session dependency, SQLite migrations, and metadata bootstrap.

Import `backend.models` before create_all so every table is registered on SQLModel.metadata.
"""

import logging
import os
import sqlite3

from sqlmodel import Session, SQLModel, create_engine

logger = logging.getLogger(__name__)

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./data/app.db")

_sqlite_connect = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
_engine_kwargs: dict = {"connect_args": _sqlite_connect} if _sqlite_connect else {}
# In-memory SQLite needs a single shared connection pool or each connection sees a different empty DB.
if DATABASE_URL.startswith("sqlite") and ":memory:" in DATABASE_URL:
    from sqlalchemy.pool import StaticPool

    _engine_kwargs["poolclass"] = StaticPool

engine = create_engine(DATABASE_URL, **_engine_kwargs)


def _sqlite_db_path() -> str | None:
    if not DATABASE_URL.startswith("sqlite"):
        return None
    if DATABASE_URL.startswith("sqlite:///"):
        return DATABASE_URL[len("sqlite:///") :]
    if DATABASE_URL.startswith("sqlite:////"):
        return DATABASE_URL[len("sqlite:////") - 1 :]
    return os.getenv("SQLITE_PATH", "./data/app.db")


def _sqlite_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    cur = conn.execute(f"PRAGMA table_info({table})")
    return {row[1] for row in cur.fetchall()}


def _sqlite_add_column(conn: sqlite3.Connection, table: str, col: str, ddl: str):
    conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")


def _sqlite_migrate_if_needed():
    """Add columns introduced by the facility pivot + prior auth columns."""
    path = _sqlite_db_path()
    if not path or not os.path.exists(path):
        return

    conn = None
    try:
        conn = sqlite3.connect(path)
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}

        def ensure_col(table: str, col: str, ddl: str):
            if table not in tables:
                return
            cols = _sqlite_columns(conn, table)
            if col not in cols:
                _sqlite_add_column(conn, table, col, ddl)

        # Legacy owner columns
        for table in ("event", "accessrequest", "conversation", "note"):
            ensure_col(table, "owner_uid", "TEXT DEFAULT ''")

        if "document" in tables:
            ensure_col("document", "owner_uid", "TEXT DEFAULT ''")

        if "facilityuser" in tables:
            ensure_col("facilityuser", "email", "TEXT")
            ensure_col("facilityuser", "staff_access_scope", "TEXT DEFAULT 'assigned'")
            ensure_col("facilityuser", "mock_staff_role", "TEXT DEFAULT 'care_staff'")

        # Pivot: resident + thread + family note + EHR idempotency
        ensure_col("event", "resident_id", "TEXT")
        ensure_col("event", "category", "TEXT DEFAULT ''")
        ensure_col("event", "source_event_id", "TEXT")
        ensure_col("conversation", "resident_id", "TEXT")
        ensure_col("conversation", "thread_type", "TEXT DEFAULT 'ai_chat'")
        ensure_col("note", "resident_id", "TEXT")
        ensure_col("note", "is_family_note", "INTEGER DEFAULT 0")
        ensure_col("document", "resident_id", "TEXT")
        ensure_col("auditlog", "resident_id", "TEXT")
        ensure_col("insurance", "resident_id", "TEXT")
        ensure_col("provider", "resident_id", "TEXT")
        ensure_col("appointmentrequest", "resident_id", "TEXT")
        ensure_col("appointment", "resident_id", "TEXT")
        ensure_col("consentrecord", "invite_email", "TEXT")
        ensure_col("consentrecord", "reject_reason", "TEXT")
        ensure_col("facility", "last_ingested_at", "TEXT")

        # Blank owner_uid → legacy (single-tenant / demo)
        for table in ("event", "note"):
            if table not in tables:
                continue
            cols = _sqlite_columns(conn, table)
            if "owner_uid" in cols:
                conn.execute(
                    f"UPDATE {table} SET owner_uid = 'legacy' "
                    "WHERE owner_uid IS NULL OR TRIM(COALESCE(owner_uid, '')) = ''"
                )

        conn.commit()
    except Exception as e:
        logger.warning("SQLite migration skipped or failed: %s", e)
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def init_db():
    """Create tables and run lightweight SQLite migrations."""
    os.makedirs(os.path.dirname(os.getenv("SQLITE_PATH", "./data/app.db")), exist_ok=True)
    # Register all models on metadata
    import backend.models  # noqa: F401

    SQLModel.metadata.create_all(engine)
    _sqlite_migrate_if_needed()


def get_session():
    with Session(engine) as session:
        yield session
