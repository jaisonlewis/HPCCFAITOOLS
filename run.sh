#!/bin/bash
# HPCCF Skill Tree Editor
# Usage:  bash /home/jaison/Documents/HPCCF/stupdater/run.sh
# Then open:  http://localhost:5175

set -euo pipefail

NODE=/home/jaison/.nvm/versions/node/v20.15.0/bin/node
NPX=/home/jaison/.nvm/versions/node/v20.15.0/bin/npx

echo "Starting HPCCF Skill Tree Editor..."

# Kill old instances
for pid in $(pgrep -f "stupdater/server/src/index.js" 2>/dev/null || true); do
  echo "  Killing old backend: $pid"
  kill $pid 2>/dev/null || true
done
for pid in $(pgrep -f "stupdater/client.*vite" 2>/dev/null || true); do
  echo "  Killing old frontend: $pid"
  kill $pid 2>/dev/null || true
done
sleep 2

# Start backend
echo "[1/2] Starting backend on port 3006..."
cd /home/jaison/Documents/HPCCF/stupdater/server
env -u DATABASE_URL PORT=3006 "$NODE" src/index.js &>/tmp/hpccf-be.log &
BE=$!

# Start frontend
echo "[2/2] Starting frontend on port 5175..."
cd /home/jaison/Documents/HPCCF/stupdater/client
VITE_API_URL=http://localhost:3006 "$NPX" vite --port 5175 --host 0.0.0.0 &>/tmp/hpccf-fe.log &
FE=$!

echo "Backend PID:  $BE"
echo "Frontend PID: $FE"
echo ""
echo "Waiting 12 seconds for services to start..."

# Wait for startup
sleep 12

echo ""
echo "=========================================="

# Check backend
if curl -sf http://localhost:3006/api/health &>/dev/null; then
  echo "✅ Backend:  http://localhost:3006"
else
  echo "❌ Backend FAILED"
  echo "   Log: /tmp/hpccf-be.log"
  tail -3 /tmp/hpccf-be.log 2>/dev/null || true
fi

# Check frontend
if curl -sf http://127.0.0.1:5175/ &>/dev/null; then
  echo "✅ Frontend: http://localhost:5175"
else
  echo "❌ Frontend FAILED"
  echo "   Log: /tmp/hpccf-fe.log"
  tail -3 /tmp/hpccf-fe.log 2>/dev/null || true
fi

echo "=========================================="
echo ""
echo "Open http://localhost:5175 in your browser"
echo "Press Ctrl+C to stop"
echo ""

# Stay alive
trap 'echo "Stopping..."; kill $BE $FE 2>/dev/null; exit' INT TERM
wait
