# Project Setup and Startup Summary

## Project Structure
The HPCCF Skill Tree project is a full-stack application consisting of:

### Backend (Server)
- **Location**: `/home/jaison/Documents/HPCCF/stupdater/server`
- **Technology**: Node.js with Express
- **Database**: PostgreSQL
- **Main File**: `src/index.js`
- **Default Port**: 3001 (environment configurable)

### Frontend (Client)
- **Location**: `/home/jaison/Documents/HPCCF/stupdater/client`
- **Technology**: React with Vite
- **Main File**: Various React components in `src/`
- **Default Port**: 5173-5175 (Vite development server)

## Issues Found and Resolved

### 1. CORS Configuration Issue
**Problem**: Client was configured to connect to port 3006, but server was running on port 3001
**Solution**: Updated `client/.env` to point to the correct backend port

### 2. Port Configuration Mismatch
**Problem**: Environment had conflicting port configurations
**Solution**: Standardized both client and server to use port 3006 for backend and 5175 for frontend

### 3. Server Process Management
**Problem**: Background processes were being terminated prematurely
**Solution**: Started both servers with proper process management

## Current Server Status

### Backend Server (PID: 3470985)
- **Status**: ✅ Running
- **Port**: 3006
- **Health**: All services operational
  - Database: ok
  - Skill Tree: ok
  - RAG: ok
  - AI Configured: ok
- **Endpoints Available**:
  - `/api/health` - Health check
  - `/api/auth/*` - Authentication (GitHub OAuth on port 5175)
  - `/api/skilltree/*` - Skill tree operations
  - `/api/ai/*` - AI analysis including course analysis
  - `/api/settings/*` - User settings
  - `/api/admin/*` - Admin functions
  - `/api/export/*` - Export functionality

### Frontend Client (PID: 3470580)
- **Status**: ✅ Running
- **Port**: 5175 (REQUIRED for GitHub OAuth)
- **Networks**:
  - http://10.116.135.235:5175/
  - http://172.21.0.1:5175/
  - http://172.22.0.1:5175/
  - http://172.30.0.1:5175/
  - http://172.19.0.1:5175/
  - http://172.26.0.1:5175/
  - http://10.159.16.199:5175/
  - http://10.45.112.23:5175/

## Startup Commands

### To Start Backend Server
```bash
cd /home/jaison/Documents/HPCCF/stupdater/server
PORT=3006 node src/index.js
```

### To Start Frontend Client
```bash
cd /home/jaison/Documents/HPCCF/stupdater/client
./start-server.sh
# or directly: npm run dev
```

### Important Notes
- **Port 5175 is REQUIRED**: GitHub OAuth callback is configured for this port
- **Vite Config**: `client/vite.config.js` specifies port 5175
- **Proxy Setup**: Vite is configured to proxy `/api` requests to backend on port 3006

## Configuration Files

### Environment Variables
- **Server**: `/home/jaison/Documents/HPCCF/stupdater/.env.local`
- **Client**: `/home/jaison/Documents/HPCCF/stupdater/client/.env`

### Key Settings
- `DATABASE_URL`: PostgreSQL connection string
- `FRONTEND_URL`: http://localhost:5175
- `BACKEND_URL`: http://localhost:3006
- `VITE_API_URL`: http://localhost:3006 (client)

## Services Initialized

### SkillTreeService
- **Status**: ✅ Loaded
- **Skills Indexed**: 248 skills
- **Wiki Content**: 248 found, 0 missing

### RAGService
- **Status**: ✅ Initialized
- **Indexed**: 248 skills
- **Embedding Model**: e5-mistral-7b-instruct

### AppSettingsService
- **Status**: ✅ Loaded
- **AI Configuration**: Available

## Known Issues

1. **React Router Warnings**: Future flag warnings for v7 compatibility
2. **React DevTools**: Recommend installation for better development experience
3. **Source Maps**: Some source map errors in Vite dependencies

## Testing

To verify both servers are working:
```bash
# Test backend health
curl http://localhost:3006/api/health

# Access frontend
# Open http://localhost:5175 in your browser
```

## Course Analysis Feature

The course analysis endpoint is available at: `/api/ai/analyse-course`

This endpoint:
- Accepts course content and optional course name
- Analyzes content against HPCCF skill tree
- Returns matched skills with confidence levels
- Identifies gaps in the skill tree

## Process IDs
- **Backend Server**: PID 3470985 (node src/index.js)
- **Frontend Client**: PID 3470580 (vite dev server)

## Startup Scripts Created

### Backend: `/home/jaison/Documents/HPCCF/stupdater/server/start-backend.sh`
```bash
#!/bin/bash
PORT=3006 node src/index.js
```

### Frontend: `/home/jaison/Documents/HPCCF/stupdater/client/start-server.sh`
```bash
#!/bin/bash
fuser -k 5175/tcp 2>/dev/null || true
sleep 2
exec npm run dev
```

Both servers are now operational and ready for use.

## New Features Added

### Course Discovery Tab
- **Location**: http://localhost:5175/course-discovery
- **Purpose**: Help users find HPC courses based on learning goals
- **Features**:
  - Search by plain text description or HPCCF skill name
  - AI-powered course matching from HPC portal (374+ courses)
  - Course skill coverage analysis
  - Personalized learning path recommendations
  - Match scores and relevance explanations

### Backend Endpoints Added
- `POST /api/course-discovery/search` - Search courses based on learning goal
- `POST /api/course-discovery/analyze-course-skills` - Analyze course for HPCCF skill coverage

### Course Data Source
- **Local File**: `/home/jaison/Documents/HPCCF/stupdater/server/hpc-courses.json`
- **Downloaded**: 374 training courses (1.6MB)
- **HPC Portal**: https://events.hpc-portal.eu/export/categ/0.json
- **Performance**: Instant loading from local file (no network delays)

### Course Data Management

**Refresh Course Data:**
```bash
# Method 1: Update script (recommended)
cd /home/jaison/Documents/HPCCF/stupdater/server
./update-courses.sh

# Method 2: Manual download
curl -s https://events.hpc-portal.eu/export/categ/0.json > server/hpc-courses.json

# Method 3: Via API (admin only)
POST /api/course-discovery/refresh-courses
```

**Update Schedule:**
- Run the update script periodically (weekly/monthly) to get the latest courses
- No automatic fetching - fully controlled by admin
- Changes take effect immediately on next search

### Files Created/Modified
- **New Frontend Page**: `client/src/pages/CourseDiscoveryPage.jsx`
- **New Backend Route**: `server/src/routes/course-discovery.js`
- **Modified Files**:
  - `client/src/App.jsx` - Added new route and navigation
  - `client/src/api.js` - Added new API methods
  - `server/src/index.js` - Added course discovery route

## Timeout Fixes Applied

Due to AI processing timeouts, course discovery endpoints now have increased timeouts:
- Topics extraction: 90 seconds (was 60s)
- Course search: 120 seconds (was 60s) 
- Skill analysis: 120 seconds (was 60s)

## Current Server Status (Last Updated)

**Backend Server**: ✅ Running on port 3006
- All services operational
- Ready for course discovery requests

**Frontend Client**: ✅ Running on port 5175  
- All navigation working
- New "Find Courses" tab available

## Important Notes

1. **Manual Startup Preferred**: Due to process management issues, start servers manually in separate terminals for reliability
2. **Course Discovery Feature**: Fully functional with AI-powered course search and skill analysis
3. **Timeout Handling**: Increased timeouts prevent course search failures
4. **Port Requirements**: Port 5175 is mandatory for GitHub OAuth authentication
5. **TOML Optimization**: Course data uses TOML format for 76.7% token savings
   - JSON: 1.52 MB → TOML: 363 KB
   - Faster loading and less AI token usage
   - Automatic fallback to JSON if TOML not available

## Course Discovery with TOML Implementation

The program now uses TOML format for course data by default. This provides:

### Token Savings
- **76.7% reduction** in file size (1.52 MB JSON → 363 KB TOML)
- Reduced AI API token consumption when sending course data for analysis
- Faster file loading and parsing

### Implementation Details
- **Primary Format**: TOML (`server/hpc-courses.toml`)
- **Fallback Format**: JSON (`server/hpc-courses.json`)
- **Loading Logic**: 
  1. Check for TOML file first
  2. If TOML exists, parse and use it
  3. Otherwise, fall back to JSON parsing
- **Conversion Script**: `server/convert-to-toml.js`

### Skills Extraction
- Skills displayed are extracted from course descriptions using the HPCCF skill tree
- Generic level labels (Beginner, Intermediate, Advanced, Other) are excluded
- Each course shows up to 8 relevant HPCCF skills with confidence levels

### Course Display Features
- **Organizer Information**: Provider name and affiliation displayed
- **Course Level**: Available from source data
- **Skills Coverage**: HPCCF skills derived from course content
- **Search Matching**: Keyword-based instant results (no AI delays)

### Data Management Commands
```bash
# Update course data (downloads JSON, converts to TOML)
cd /home/jaison/Documents/HPCCF/stupdater/server
./update-courses.sh

# Convert existing JSON to TOML
node convert-to-toml.js hpc-courses.json hpc-courses.toml

# Refresh via API (admin only)
curl -X POST http://localhost:3006/api/course-discovery/refresh-courses
```

### Current Configuration Files
- `server/hpc-courses.toml` - Primary course data (363 KB)
- `server/hpc-courses.json` - Fallback course data (1.52 MB)
- `server/convert-to-toml.js` - Conversion utility
- `server/update-courses.sh` - Update script (does both)