const express = require('express');
const { pool } = require('../db/pool');
const { debug, debugError } = require('../utils/logger');
const { validateUserId } = require('../utils/validation');

const router = express.Router();

// Admin-only middleware
function requireAdmin(req, res, next) {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!req.user.is_admin) {
    debug('admin', `Non-admin user ${req.user.username} attempted admin access`);
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// Get all users (admin only)
router.get('/users', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, github_id, username, display_name, avatar_url, is_admin, created_at, updated_at FROM users ORDER BY created_at ASC'
    );
    res.json({ users: result.rows });
  } catch (err) {
    debugError('admin', 'Failed to list users', err);
    res.status(500).json({ error: err.message });
  }
});

// Grant or revoke admin role (admin only)
router.put('/users/:id/admin', requireAdmin, async (req, res) => {
  const { isAdmin } = req.body;
  
  try {
    var targetId = validateUserId(req.params.id);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  // Prevent admins from removing their own admin status - use atomic constraint
  try {
    const result = await pool.query(
      `UPDATE users 
       SET is_admin = $1, updated_at = CURRENT_TIMESTAMP 
       WHERE id = $2 
         AND (is_admin = true OR $1 = true OR id != $3)`,
      [isAdmin, targetId, req.user.id]
    );
    
    if (result.rowCount === 0) {
      return res.status(400).json({ error: 'You cannot revoke your own admin status' });
    }
    
    debug('admin', `User ${targetId} admin status set to ${isAdmin} by ${req.user.username}`);
    res.json({ success: true });
  } catch (err) {
    debugError('admin', 'Failed to update admin status', err);
    res.status(500).json({ error: err.message });
  }
});

// Regenerate embeddings for all skills (admin only)
router.post('/regenerate-embeddings', requireAdmin, async (req, res) => {
  try {
    if (!global.ragService) {
      return res.status(503).json({ error: 'RAG service not initialized' });
    }

    const aiConfig = await global.appSettingsService?.getAIConfig();
    if (!aiConfig?.apiKey) {
      return res.status(400).json({ error: 'No AI API key configured in admin settings' });
    }

    // Run in background — return immediately with status
    const result = await global.ragService.generateAllEmbeddings(aiConfig);
    debug('admin', `Embedding regeneration complete: ${result.success} success, ${result.failed} failed`);
    res.json({ success: true, ...result });
  } catch (err) {
    debugError('admin', 'Embedding regeneration failed', err);
    res.status(500).json({ error: err.message });
  }
});

// Refresh skill tree (admin only)
router.post('/refresh-tree', requireAdmin, async (req, res) => {
  try {
    if (!global.skillTreeService) {
      return res.status(503).json({ error: 'Skill tree service not initialized' });
    }
    const result = await global.skillTreeService.refresh();
    res.json({ success: true, ...result });
  } catch (err) {
    debugError('admin', 'Tree refresh failed', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
