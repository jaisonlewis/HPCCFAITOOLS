const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { encrypt } = require('../config/passport');
const { debug, debugError } = require('../utils/logger');

// Get global AI settings (public to authenticated users — read only)
router.get('/', async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const settings = await global.appSettingsService?.get();
    if (!settings) {
      return res.status(503).json({ error: 'App settings not loaded' });
    }
    res.json(settings);
  } catch (err) {
    debugError('ai-settings', 'Failed to get AI settings', err);
    res.status(500).json({ error: err.message });
  }
});

// Update AI settings (admin only)
router.put('/', async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!req.user.is_admin) {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const { provider, apiKey, endpoint, model, embeddingModel } = req.body;

  try {
    const updates = {};
    if (provider !== undefined) updates.ai_provider = provider;
    if (apiKey !== undefined) updates.ai_api_key = apiKey;
    if (endpoint !== undefined) updates.ai_endpoint = endpoint;
    if (model !== undefined) updates.ai_model = model;
    if (embeddingModel !== undefined) updates.ai_embedding_model = embeddingModel;

    const result = await global.appSettingsService?.update(updates);
    res.json({ success: true, settings: result });
  } catch (err) {
    debugError('ai-settings', 'Failed to update AI settings', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
