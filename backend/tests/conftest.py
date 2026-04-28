"""Pytest fixtures: set env before importing the FastAPI app (engine binds once)."""

import os

import pytest
from cryptography.fernet import Fernet

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("AUTH_MODE", "disabled")
os.environ.setdefault("DATA_ENCRYPTION_KEY", Fernet.generate_key().decode())
os.environ.setdefault("OPENAI_API_KEY", "")
os.environ.setdefault("INTERNAL_INGEST_SECRET", "test-internal-secret")

from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel

from backend.app import app
from backend.db import engine, init_db


@pytest.fixture
def client():
    SQLModel.metadata.drop_all(engine)
    init_db()
    with TestClient(app) as c:
        yield c


@pytest.fixture
def db_session():
    SQLModel.metadata.drop_all(engine)
    init_db()
    with Session(engine) as s:
        yield s
