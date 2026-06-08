# FamilyFirstClick

FamilyFirstClick is a senior living platform that gives families real-time transparency into their loved one's care, provides facility staff a full CRM for resident management, and automates transportation scheduling for medical appointments — all powered by AI.

## What It Does

- **Family Transparency Portal** — Families get a live view of their resident's daily activity, health notes, and care updates without needing to call the facility.
- **Facility CRM** — Staff and admins manage resident profiles, care records, family contacts, and communication logs in one place.
- **AI-Powered Assistance** — An embedded AI agent helps staff and families surface insights, answer questions, and draft communications from resident data.
- **Automated Transportation System** — Appointments are detected from care records and the system automatically coordinates transportation logistics, reducing manual scheduling overhead.

## Stack

- **Frontend**: React (CRA) — resident/family portal, staff dashboard, admin CRM views
- **Backend**: FastAPI — resident records, care timeline, appointment management, transport scheduling, AI chat
- **Storage**: Local JSON + Chroma vector DB for record metadata, notes, and semantic search
- **Auth**: Firebase Authentication (Google Sign-In)

## Quick Start

### 1. Create your environment file

```bash
cp .env.example .env
```

Set at least:

```bash
OPENAI_API_KEY=your_openai_api_key_here
```

### 2. Create frontend env (Firebase)

```bash
cp frontend/.env.example frontend/.env.local
```

Fill in the Firebase values in `frontend/.env.local`:

- `REACT_APP_FIREBASE_API_KEY`
- `REACT_APP_FIREBASE_AUTH_DOMAIN`
- `REACT_APP_FIREBASE_PROJECT_ID`
- `REACT_APP_FIREBASE_STORAGE_BUCKET`
- `REACT_APP_FIREBASE_MESSAGING_SENDER_ID`
- `REACT_APP_FIREBASE_APP_ID`

In Firebase Console: create a project, enable **Authentication → Google**, add a Web app, and copy the config values above.

If you change any `REACT_APP_*` values, restart `npm start`.

Optional backend settings:

```bash
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
TIMELINE_DB_PATH=timeline.json
PATIENT_DB_PATH=patient_data.json
CHROMA_DB_PATH=./chroma_db
RECORDS_DIR=records
```

Optional frontend build setting:

```bash
REACT_APP_API_BASE_URL=
```

If `REACT_APP_API_BASE_URL` is empty, the frontend uses:
- `http://127.0.0.1:8000` during local development
- `/api` when deployed behind the bundled nginx reverse proxy

## Local Launch

### One command

```bash
chmod +x run.sh
./run.sh
```

This starts:
- Frontend: [http://localhost:3000](http://localhost:3000)
- Backend: [http://localhost:8000](http://localhost:8000)
- API docs: [http://localhost:8000/docs](http://localhost:8000/docs)

### Manual launch

Backend:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

Frontend:

```bash
cd frontend
npm install
npm start
```

## Docker Launch

### 1. Create env file

```bash
cp .env.example .env
```

### 2. Create persistent data directory

```bash
mkdir -p data/records data/chroma_db
touch data/timeline.json data/patient_data.json
```

### 3. Build and start

```bash
docker compose up --build
```

Services:
- Frontend: [http://localhost:3000](http://localhost:3000)
- Backend: [http://localhost:8000](http://localhost:8000)

In Docker, the frontend serves the SPA with nginx and proxies `/api/*` to the backend container.

## Deployment Notes

- Configure `REACT_APP_API_BASE_URL` at deploy time to point the frontend at the correct backend.
- Configure CORS and data paths via backend env vars.
- Sensitive resident data should be mounted at runtime, not baked into Docker images.
- `.dockerignore` excludes secrets, records, local databases, and vector data from image builds.

## Sensitive Data

The repository ignores:
- `.env` and other local env files
- resident records and uploaded files
- local JSON databases
- Chroma vector storage
- private key and certificate files
- Docker-mounted `data/` contents
