-- Enable pgvector extension (skip if not available)
-- CREATE EXTENSION IF NOT EXISTS vector;

-- User profiles table (NO per-user AI settings)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  github_id INTEGER UNIQUE NOT NULL,
  username VARCHAR(255) NOT NULL,
  display_name VARCHAR(255),
  avatar_url TEXT,
  github_token_encrypted TEXT,
  github_token_updated_at TIMESTAMP,
  is_admin BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Global application settings (AI provider, models, endpoints)
-- Only one row exists — managed by admins
CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,  -- singleton row
  ai_provider VARCHAR(50) NOT NULL DEFAULT 'saia',
  ai_api_key_encrypted TEXT,
  ai_endpoint TEXT NOT NULL DEFAULT 'https://chat-ai.academiccloud.de/v1',
  ai_model VARCHAR(255) NOT NULL DEFAULT 'llama-3.3-70b-instruct',
  ai_embedding_model VARCHAR(255) NOT NULL DEFAULT 'e5-mistral-7b-instruct',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Skill embeddings table for RAG (without vector type for now)
CREATE TABLE IF NOT EXISTS skill_embeddings (
   coordinate     TEXT PRIMARY KEY,
   name           TEXT NOT NULL,
   branch         TEXT NOT NULL,
   is_leaf        BOOLEAN NOT NULL,
   parent_coord   TEXT,
   doc_text       TEXT NOT NULL,
   embedding      TEXT, -- Store embedding as text/JSON instead of vector type
   content_hash   TEXT NOT NULL,
   indexed_at     TIMESTAMP NOT NULL,
   embedding_model TEXT NOT NULL
 );

-- Note: HNSW/IVFFLAT indexes max out at 2000 dimensions.
-- For 4096-dim models (e5-mistral-7b-instruct), keyword search is used.
-- If you switch to a lower-dim embedding model, uncomment below:
-- CREATE INDEX IF NOT EXISTS idx_skill_embeddings_embedding
--   ON skill_embeddings USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- Index metadata table
CREATE TABLE IF NOT EXISTS index_metadata (
  id SERIAL PRIMARY KEY,
  repo_name VARCHAR(255) NOT NULL,
  last_updated TIMESTAMP NOT NULL,
  update_source VARCHAR(50) NOT NULL,
  skills_indexed INTEGER NOT NULL DEFAULT 0,
  commit_sha VARCHAR(255)
);

-- Sessions table for passport
CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR NOT NULL PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);

CREATE INDEX IF NOT EXISTS IDX_session_expire ON sessions (expire);

-- Seed the singleton app_settings row
INSERT INTO app_settings (id, ai_provider, ai_endpoint, ai_model, ai_embedding_model)
VALUES (1, 'saia', 'https://chat-ai.academiccloud.de/v1', 'llama-3.3-70b-instruct', 'e5-mistral-7b-instruct')
ON CONFLICT (id) DO NOTHING;
