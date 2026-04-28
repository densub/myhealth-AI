# MyHealth AI

MyHealth AI is a full-stack health record experience with:
- A React frontend for patients, caregivers, and clinic workflows
- A FastAPI backend for record search, imaging access, timeline views, chat, and clinic approval flows
- Local JSON + Chroma storage for record metadata, notes, and semantic retrieval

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

Create the CRA env file (this **must** live in `frontend/`):

```bash
cp frontend/.env.example frontend/.env.local
```

Then fill the Firebase values in `frontend/.env.local`.

#### Create the Firebase project `myhealthAi`

- In Firebase Console, create a new project named **`myhealthAi`**
- Enable **Authentication → Sign-in method → Google**
- In **Project settings → General → Your apps**, create a **Web app**
- Copy the Firebase config values into `frontend/.env.local`:
  - `REACT_APP_FIREBASE_API_KEY`
  - `REACT_APP_FIREBASE_AUTH_DOMAIN`
  - `REACT_APP_FIREBASE_PROJECT_ID`
  - `REACT_APP_FIREBASE_STORAGE_BUCKET`
  - `REACT_APP_FIREBASE_MESSAGING_SENDER_ID`
  - `REACT_APP_FIREBASE_APP_ID`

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

## MCP Server (optional)

This repo includes a minimal MCP server layered on the backend (stdio JSON-RPC).

Run:

```bash
python -m backend.mcp_server
```

It exposes a few tools:
- `timeline.list`
- `imaging.list`
- `records.search`
- `chat.global`
- `clinic.summary`

Most tools require a Firebase `id_token` when `AUTH_MODE=firebase`.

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

Put any protected files you want the app to use into:
- `data/records/`
- `data/timeline.json`
- `data/chroma_db/`

### 3. Build and start

```bash
docker compose up --build
```

Services:
- Frontend: [http://localhost:3000](http://localhost:3000)
- Backend: [http://localhost:8000](http://localhost:8000)

In Docker, the frontend serves the SPA with nginx and proxies `/api/*` to the backend container.

## Deployment Notes

- The frontend now supports deploy-time API configuration through `REACT_APP_API_BASE_URL`.
- The backend now supports deploy-time configuration for CORS and data paths.
- Sensitive health data should be mounted at runtime, not baked into Docker images.
- `.dockerignore` excludes secrets, records, local databases, and vector data from image builds.

## Sensitive Data

The repository ignores:
- `.env` and other local env files
- health records and uploaded files
- local JSON databases
- Chroma vector storage
- private key and certificate files
- Docker-mounted `data/` contents

## Important Security Note

A real API key is currently present in your local `.env`. Since that secret has already been exposed locally, rotate it before any real deployment or repository sharing.
