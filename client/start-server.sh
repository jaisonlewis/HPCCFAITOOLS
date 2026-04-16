#!/bin/bash
# Kill any existing processes on our target ports
fuser -k 5175/tcp 2>/dev/null || true
sleep 2
# Start the dev server
exec npm run dev
