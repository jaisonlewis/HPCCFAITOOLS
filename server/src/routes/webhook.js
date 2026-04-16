const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { pool } = require('../db/pool');
const { debug, debugError } = require('../utils/logger');

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

function pathToCoord(filePath) {
  const parts = filePath.replace(/\/b\.txt$/, '').split('/');
  if (parts.length < 2) return null;
  const branch = parts[0].toUpperCase();
  const nums = parts.slice(1).join('.');
  return `${branch}${nums}`;
}

// GitHub webhook handler — receives raw body (mounted before express.json() in index.js)
router.post('/github', async (req, res) => {
  debug('webhook', `Received GitHub webhook from ${req.ip}`);

  // req.body is a Buffer because this route is mounted before express.json()
  if (!Buffer.isBuffer(req.body)) {
    debugError('webhook', 'Expected raw Buffer body, got:', typeof req.body);
    return res.status(400).json({ error: 'Expected raw request body' });
  }

  // Verify signature against raw body
  if (WEBHOOK_SECRET) {
    const signature = req.headers['x-hub-signature-256'];
    if (!signature) {
      debug('webhook', 'Rejected: no signature provided');
      return res.status(401).json({ error: 'No signature provided' });
    }

    const hmac = crypto.createHmac('sha256', WEBHOOK_SECRET);
    hmac.update(req.body);
    const digest = 'sha256=' + hmac.digest('hex');

    if (signature !== digest) {
      debug('webhook', 'Rejected: invalid signature');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    debug('webhook', 'Signature verified successfully');
  } else if (process.env.NODE_ENV === 'production') {
    debugError('webhook', 'WEBHOOK_SECRET not set in production — rejecting');
    return res.status(401).json({ error: 'Webhook secret not configured' });
  } else {
    debug('webhook', 'WARNING: WEBHOOK_SECRET not set — skipping signature verification (dev mode)');
  }

  // Parse the JSON body after signature verification
  let payload;
  try {
    payload = JSON.parse(req.body.toString('utf-8'));
  } catch (err) {
    debugError('webhook', 'Failed to parse webhook payload', err);
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  try {
    const commits = payload.commits || [];
    
    const changedFiles = new Set([
      ...commits.flatMap(c => c.added || []),
      ...commits.flatMap(c => c.modified || []),
      ...commits.flatMap(c => c.removed || [])
    ]);

    debug('webhook', `Processing ${changedFiles.size} changed files`);

    // Determine affected skills
    const affectedSkills = new Set();
    let treeChanged = false;
    
    for (const file of changedFiles) {
      if (file.endsWith('/b.txt')) {
        const coord = pathToCoord(file);
        if (coord) {
          affectedSkills.add(coord);
          debug('webhook', `Wiki file changed: ${file} -> skill ${coord}`);
        }
      }
      if (file.includes('skill-tree.mm')) {
        treeChanged = true;
        debug('webhook', 'skill-tree.mm changed, flagging for full reparse');
      }
    }

    // If tree structure changed, trigger full reparse
    let refreshSucceeded = true;
    if (treeChanged && global.skillTreeService) {
      try {
        await global.skillTreeService.refresh();
        debug('webhook', 'Skill tree refreshed successfully');
      } catch (err) {
        debugError('webhook', 'Failed to refresh skill tree', err);
        refreshSucceeded = false;
      }
    }

    // Mark affected skills for re-embedding
    let reIndexed = 0;
    for (const coord of affectedSkills) {
      if (global.skillTreeService) {
        const skill = global.skillTreeService.getNodeByCoordinate(coord);
        if (skill) {
          await pool.query(
            'UPDATE skill_embeddings SET content_hash = NULL WHERE coordinate = $1',
            [coord]
          );
          reIndexed++;
        }
      }
    }

    // Update metadata
    await pool.query(
      `INSERT INTO index_metadata (repo_name, last_updated, update_source, skills_indexed, commit_sha)
       VALUES ($1, CURRENT_TIMESTAMP, 'webhook', $2, $3)`,
      ['skill-tree', reIndexed, payload.after || null]
    );

    const statusCode = treeChanged && !refreshSucceeded ? 207 : 200;

    debug('webhook', `Webhook complete: ${affectedSkills.size} affected skills, ${reIndexed} marked for re-index`);

    res.status(statusCode).json({ 
      success: refreshSucceeded,
      affectedSkills: [...affectedSkills],
      reIndexed,
      treeChanged,
      refreshSucceeded
    });
  } catch (err) {
    debugError('webhook', 'Webhook processing error', err);
    res.status(500).json({ error: `Webhook processing failed: ${err.message}` });
  }
});

module.exports = router;
