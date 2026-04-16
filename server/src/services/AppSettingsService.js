const { pool } = require('../db/pool');
const { encrypt, decrypt } = require('../config/passport');
const { debug, debugError } = require('../utils/logger');

class AppSettingsService {
  constructor() {
    this.cachedSettings = null;
    this.lastLoaded = null;
  }

  async load() {
    const result = await pool.query('SELECT * FROM app_settings WHERE id = 1');
    if (result.rows.length === 0) {
      // Seed defaults
      await pool.query(`
        INSERT INTO app_settings (id, ai_provider, ai_endpoint, ai_model, ai_embedding_model)
        VALUES (1, 'saia', 'https://chat-ai.academiccloud.de/v1', 'llama-3.3-70b-instruct', 'e5-mistral-7b-instruct')
      `);
      return this.load();
    }
    const row = result.rows[0];
    this.cachedSettings = {
      ai_provider: row.ai_provider,
      ai_endpoint: row.ai_endpoint,
      ai_model: row.ai_model,
      ai_embedding_model: row.ai_embedding_model,
      has_api_key: !!row.ai_api_key_encrypted
    };
    this.lastLoaded = row.updated_at;
    return this.cachedSettings;
  }

  async get() {
    if (!this.cachedSettings) {
      return this.load();
    }
    return this.cachedSettings;
  }

  async update(updates) {
    const allowed = ['ai_provider', 'ai_api_key', 'ai_endpoint', 'ai_model', 'ai_embedding_model'];
    const fields = [];
    const values = [];
    let idx = 1;

    for (const key of Object.keys(updates)) {
      if (!allowed.includes(key)) continue;
      if (key === 'ai_api_key') {
        fields.push(`ai_api_key_encrypted = $${idx++}`);
        values.push(encrypt(updates[key]));
      } else {
        fields.push(`${key} = $${idx++}`);
        values.push(updates[key]);
      }
    }

    if (fields.length === 0) {
      throw new Error('No valid fields to update');
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(1);

    await pool.query(
      `UPDATE app_settings SET ${fields.join(', ')} WHERE id = $${idx}`,
      values
    );

    // Invalidate cache
    this.cachedSettings = null;
    debug('AppSettings', `Settings updated: ${fields.filter(f => !f.includes('encrypted')).map(f => f.split('=')[0].trim()).join(', ')}`);
    return this.load();
  }

  // Returns the full config with decrypted API key for internal AI calls
  async getAIConfig() {
    const result = await pool.query('SELECT * FROM app_settings WHERE id = 1');
    const row = result.rows[0];
    if (!row) throw new Error('App settings not found in database. Run the init.sql migration.');
    return {
      provider: row.ai_provider,
      apiKey: row.ai_api_key_encrypted ? decrypt(row.ai_api_key_encrypted) : null,
      endpoint: row.ai_endpoint,
      model: row.ai_model,
      embeddingModel: row.ai_embedding_model
    };
  }
}

module.exports = { AppSettingsService };
