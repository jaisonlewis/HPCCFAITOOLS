#!/bin/bash
# HPCCF Skill Tree Editor - Local Startup Script
# Run: bash /home/jaison/Documents/HPCCF/stupdater/start.sh
# Then open: http://localhost:5175

set -e

echo "HPCCF Skill Tree Editor — Starting..."
echo ""

# Ensure Postgres is running
if docker ps --filter "name=stupdater-postgres" --format '{{.Status}}' | grep -q healthy; then
  echo "✅ PostgreSQL is running (Docker)"
elif docker ps -a --filter "name=stupdater-postgres" --format '{{.Status}}' | grep -q Exited; then
  echo "🔄 Starting PostgreSQL container..."
  docker start stupdater-postgres-1
  sleep 3
  echo "✅ PostgreSQL started"
else
  echo "❌ PostgreSQL container not found. Run:"
  echo "   cd /home/jaison/Documents/HPCCF/stupdater && docker compose up -d postgres"
  exit 1
fi

# Kill any existing instances
pkill -f "node.*src/index" 2>/dev/null || true
pkill -f "npx.*vite" 2>/dev/null || true
sleep 1

# Start backend
echo "🚀 Starting backend on port 3006..."
cd /home/jaison/Documents/HPCCF/stupdater/server
unset DATABASE_URL
PORT=3006 node src/index.js > /tmp/hpccf-be.log 2>&1 &
BE_PID=$!
echo "   Backend PID: $BE_PID"

# Start frontend
echo "🚀 Starting frontend on port 5175..."
cd /home/jaison/Documents/HPCCF/stupdater/client
VITE_API_URL=http://localhost:3006 npx vite --port 5175 --host 0.0.0.0 > /tmp/hpccf-fe.log 2>&1 &
FE_PID=$!
echo "   Frontend PID: $FE_PID"

# Wait and verify
echo ""
echo "Waiting 10 seconds for startup..."
sleep 10

echo ""
echo "=== Status ==="
if curl -sf http://localhost:3006/api/health > /dev/null 2>&1; then
  echo "✅ Backend:  http://localhost:3006"
else
  echo "❌ Backend failed — check /tmp/hpccf-be.log"
fi

if curl -sf -o /dev/null http://127.0.0.1:5175/ 2>/dev/null; then
  echo "✅ Frontend: http://localhost:5175"
else
  echo "❌ Frontend failed — check /tmp/hpccf-fe.log"
fi

echo ""
echo "========================================="
echo "  Open: http://localhost:5175"
echo ""
echo "  To stop: pkill -f 'node.*src/index'; pkill -f 'npx.*vite'"
echo "========================================="

# Keep this shell alive until user Ctrl+C
echo ""
echo "Server is running. Press Ctrl+C to stop."
echo ""
wait $BE_PID 2>/dev/null || wait $FE_PID 2>/dev/null || true
