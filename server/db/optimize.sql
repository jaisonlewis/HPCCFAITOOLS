-- Database optimization migration
-- Run this to add indexes for improved query performance

-- Add indexes for frequently queried columns
CREATE INDEX IF NOT EXISTS idx_skill_embeddings_branch 
  ON skill_embeddings(branch) 
  WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_skill_embeddings_parent_coord 
  ON skill_embeddings(parent_coord);

CREATE INDEX IF NOT EXISTS idx_skill_embeddings_coord_branch 
  ON skill_embeddings(coordinate, branch);

-- Add index for sessions expiration
CREATE INDEX IF NOT EXISTS idx_sessions_expire 
  ON sessions(expire) 
  WHERE expire > NOW();

-- Add index for users github_id lookup
CREATE INDEX IF NOT EXISTS idx_users_github_id 
  ON users(github_id);

-- Add index for users admin status
CREATE INDEX IF NOT EXISTS idx_users_is_admin 
  ON users(is_admin) 
  WHERE is_admin = true;

-- Optimize skill_embeddings full-text search with GIN index
-- This improves keyword search in RAG retrieval
CREATE INDEX IF NOT EXISTS idx_skill_embeddings_doc_text_gin 
  ON skill_embeddings USING gin(to_tsvector('english', doc_text));

-- Add index for content_hash change detection
CREATE INDEX IF NOT EXISTS idx_skill_embeddings_content_hash 
  ON skill_embeddings(content_hash);

-- Add index for coordinate existence checks
CREATE INDEX IF NOT EXISTS idx_skill_embeddings_coord_exists 
  ON skill_embeddings(coordinate) 
  WHERE embedding IS NOT NULL;