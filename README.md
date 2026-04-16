# HPCCF Skill Tree Editor

A web-based agentic IDE for maintaining the HPC Certification Forum Skill Tree.

## Overview

This tool provides three main capabilities:

1. **Add / Edit Skills** — Create new skills with AI-assisted learning objective generation (Bloom's Taxonomy), duplicate detection, and live preview.
2. **Map a Course** — Paste course content and have the AI identify which HPCCF skills are taught, flag gaps, and suggest new skills.
3. **Bulk Import (CSV)** — Upload a CSV of multiple skills, validate each row with AI, and export all ready skills.

## Stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite |
| Backend | Node.js + Express |
| Auth | GitHub OAuth (passport-github2) |
| Database | PostgreSQL + pgvector |
| AI | SAIA (OpenAI-compatible) with fallbacks |
| Deployment | Docker Compose |

## Getting Started

### Prerequisites

- Docker & Docker Compose
- GitHub OAuth App credentials (create at GitHub → Settings → Developer settings → OAuth Apps)

### Setup

```bash
# 1. Copy env template
cp .env.example .env

# 2. Fill in your GitHub OAuth credentials in .env

# 3. Start everything
docker-compose up --build

# 4. Open in browser
# Frontend: http://localhost:5173
# Backend API: http://localhost:3001
```

### GitHub OAuth Setup

1. Go to your GitHub account → Settings → Developer settings → OAuth Apps → New OAuth App
2. Set:
   - **Homepage URL:** `http://localhost:5173`
   - **Authorization callback URL:** `http://localhost:3001/api/auth/github/callback`
3. Copy the Client ID and Client Secret into your `.env` file

## Architecture

```
┌──────────────────────────────────────────────┐
│                  Frontend                     │
│  React + Vite (port 5173)                    │
│  ┌───────────┬────────────┬──────────────┐   │
│  │ Add Skill │ Map Course │ Bulk Import  │   │
│  │   Page    │    Page    │    Page      │   │
│  └───────────┴────────────┴──────────────┘   │
│              Shared: TreeBrowser               │
└─────────────────────┬────────────────────────┘
                      │ HTTP /api/*
┌─────────────────────▼────────────────────────┐
│                  Backend                      │
│  Node.js + Express (port 3001)               │
│  ┌────────┬─────────┬────────┬───────────┐   │
│  │  Auth  │ SkillTree│  AI   │  Export   │   │
│  │ Routes │  Routes  │ Routes │  Routes   │   │
│  └────────┴─────────┴────────┴───────────┘   │
│  Services: SkillTreeService, AIService, RAG  │
└─────────────────────┬────────────────────────┘
                      │
┌─────────────────────▼────────────────────────┐
│              PostgreSQL + pgvector             │
│  Tables: users, sessions, skill_embeddings,   │
│          index_metadata                       │
└──────────────────────────────────────────────┘
```

## Key Features

### AI-Powered Learning Objectives
- **Rewrite to Bloom's** — Takes free-text objectives and rewrites them in Bloom's Taxonomy format
- **Propose Objectives** — Generates 4-8 Bloom's-formatted objectives from scratch based on skill name and context

### Duplicate Detection
- Exact coordinate check
- Name similarity check
- Semantic overlap check via RAG pipeline

### Export for PR
- Generates a ZIP with:
  - Updated `skill-tree.mm` (Freeplane-compatible)
  - New `b.txt` wiki file
  - `INSTRUCTIONS.md` with step-by-step PR guidance

### RAG Pipeline
- Skills embedded via SAIA `e5-mistral-7b-instruct`
- Stored in pgvector for fast cosine similarity search
- GitHub webhook for automatic re-indexing on push
- Fallback polling every 60 minutes

## Freeplane `.mm` Compatibility

The tool maintains strict compatibility with Freeplane:
- Preserves version string and style blocks verbatim
- Generates unique IDs from millisecond timestamps
- Proper XML encoding and special character escaping
- Correct node insertion order by position number
- Parent `MODIFIED` timestamp updates
- Validation before export (XML well-formedness, unique IDs, LINK paths)

## API Endpoints

### Auth
- `GET /api/auth/github` — Initiate OAuth
- `GET /api/auth/github/callback` — OAuth callback
- `POST /api/auth/logout` — Logout
- `GET /api/auth/me` — Current user

### Skill Tree
- `GET /api/skilltree/tree` — Full tree
- `GET /api/skilltree/skills` — Flat list
- `GET /api/skilltree/skill/:coord` — Single skill
- `GET /api/skilltree/next-coordinate/:parentCoord` — Next available coordinate
- `GET /api/skilltree/search?q=` — Search by name
- `POST /api/skilltree/refresh` — Force refresh

### AI
- `POST /api/ai/rewrite-blooms` — Rewrite objectives to Bloom's
- `POST /api/ai/propose-objectives` — Generate objectives
- `POST /api/ai/check-duplicate` — Check for duplicates
- `POST /api/ai/analyse-course` — Analyse course content
- `POST /api/ai/validate-csv-row` — Validate CSV row
- `POST /api/ai/test-connection` — Test AI provider

### Settings
- `GET /api/settings` — Get user settings
- `PUT /api/settings` — Update settings
- `DELETE /api/settings/account` — Delete account

### Export
- `POST /api/export/skill` — Export single skill ZIP
- `POST /api/export/bulk` — Export bulk skills ZIP

### Webhooks
- `POST /api/webhooks/github` — GitHub push webhook

## Development

```bash
# Backend only
cd server && npm install && npm run dev

# Frontend only
cd client && npm install && npm run dev

# Everything via Docker
docker-compose up
```

## License

This project is developed for the HPC Certification Forum (HPCCF).
