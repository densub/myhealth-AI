#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${GREEN}MyHealth AI – starting backend and frontend${NC}"
echo ""

# Check .env exists
if [ ! -f .env ]; then
  echo -e "${YELLOW}Warning: .env not found. Create it with OPENAI_API_KEY=your-key${NC}"
  echo ""
fi

# Check backend deps (optional; will fail fast if missing)
if ! python -c "import fastapi, uvicorn, openai, chromadb, tinydb" 2>/dev/null; then
  echo -e "${YELLOW}Installing backend dependencies...${NC}"
  pip install -q -r backend/requirements.txt
  echo ""
fi

# Check frontend node_modules
if [ ! -d frontend/node_modules ]; then
  echo -e "${YELLOW}Installing frontend dependencies...${NC}"
  npm install --prefix frontend --no-audit --no-fund
  echo ""
fi

# PIDs to kill on exit
BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  echo ""
  echo -e "${GREEN}Stopping servers...${NC}"
  [ -n "$BACKEND_PID" ]  && kill "$BACKEND_PID" 2>/dev/null || true
  [ -n "$FRONTEND_PID" ] && kill "$FRONTEND_PID" 2>/dev/null || true
  exit 0
}

trap cleanup SIGINT SIGTERM

# Start backend (from project root so timeline.json and chroma_db are found)
echo -e "${GREEN}Starting backend on http://localhost:8000${NC}"
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!
sleep 2

if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
  echo -e "${RED}Backend failed to start. Check the output above.${NC}"
  exit 1
fi

# Start frontend
echo -e "${GREEN}Starting frontend on http://localhost:3000${NC}"
(cd frontend && npm start) &
FRONTEND_PID=$!

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  Frontend:  http://localhost:3000${NC}"
echo -e "${GREEN}  Backend:   http://localhost:8000${NC}"
echo -e "${GREEN}  API docs:  http://localhost:8000/docs${NC}"
echo -e "${GREEN}========================================${NC}"
echo -e "Press ${YELLOW}Ctrl+C${NC} to stop both servers."
echo ""

wait
