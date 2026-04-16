const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { debug, debugError } = require('../utils/logger');

// Get user profile settings
router.get('/', async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const result = await pool.query(
      'SELECT id, github_id, username, display_name, avatar_url, is_admin, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    debugError('settings', 'Failed to get user settings', err);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

// Update user profile
router.put('/', async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const { displayName } = req.body;

  try {
    const updates = [];
    const values = [];
    let idx = 1;

    if (displayName !== undefined) {
      updates.push(`display_name = $${idx++}`);
      values.push(displayName || null);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(req.user.id);

    await pool.query(
      `UPDATE users SET ${updates.join(', ')} WHERE id = $${idx}`,
      values
    );

    debug('settings', `User ${req.user.id} updated profile`);
    res.json({ success: true });
  } catch (err) {
    debugError('settings', 'Failed to update user settings', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// Delete account
router.delete('/account', async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    debug('settings', `Deleting account for user ${req.user.id} (${req.user.username})`);

    // Prevent last admin from deleting
    const adminCount = await pool.query('SELECT COUNT(*) FROM users WHERE is_admin = true');
    if (req.user.is_admin && parseInt(adminCount.rows[0].count, 10) <= 1) {
      return res.status(400).json({ error: 'Cannot delete the last admin account' });
    }

    await pool.query('DELETE FROM users WHERE id = $1', [req.user.id]);

    // Properly await logout
    await new Promise((resolve, reject) => {
      req.logout((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    res.json({ success: true });
  } catch (err) {
    debugError('settings', 'Failed to delete account', err);
    res.status(500).json({ error: 'Failed to delete account' });
  }
});

module.exports = router;
