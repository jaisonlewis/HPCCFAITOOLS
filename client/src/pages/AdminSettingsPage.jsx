import React, { useState, useEffect } from 'react';
import api from '../api';
import { handleError } from '../utils/logger';

function AdminSettingsPage() {
  const [aiSettings, setAiSettings] = useState({
    provider: 'saia',
    endpoint: 'https://chat-ai.academiccloud.de/v1',
    model: 'llama-3.3-70b-instruct',
    embeddingModel: 'e5-mistral-7b-instruct',
    apiKey: '',
    has_api_key: false
  });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [errors, setErrors] = useState([]);
  const [success, setSuccess] = useState(null);
  const [loading, setLoading] = useState(true);
  const [systemAction, setSystemAction] = useState(null); // 'refresh' | 'embeddings' | null

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    try {
      setLoading(true);
      const { data } = await api.getAiSettings();
      setAiSettings(prev => ({
        ...prev,
        provider: data.ai_provider || 'saia',
        endpoint: data.ai_endpoint || 'https://chat-ai.academiccloud.de/v1',
        model: data.ai_model || 'llama-3.3-70b-instruct',
        embeddingModel: data.ai_embedding_model || 'e5-mistral-7b-instruct',
        apiKey: '', // never return key
        has_api_key: data.has_api_key || false
      }));
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to load settings';
      handleError('AdminSettings', err, { context: 'load settings' });
      setErrors([msg]);
    } finally {
      setLoading(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setErrors([]);
    setSuccess(null);
    try {
      const updateData = {
        provider: aiSettings.provider,
        endpoint: aiSettings.endpoint,
        model: aiSettings.model,
        embeddingModel: aiSettings.embeddingModel
      };
      if (aiSettings.apiKey) {
        updateData.apiKey = aiSettings.apiKey;
      }
      await api.updateAiSettings(updateData);
      setSuccess('AI settings saved successfully');
      setAiSettings(prev => ({ 
        ...prev, 
        apiKey: '', 
        has_api_key: true // Key was just saved or updated
      }));
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to save';
      handleError('AdminSettings', err, { context: 'save settings' });
      setErrors([msg]);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const { data } = await api.testConnection({
        endpoint: aiSettings.endpoint,
        apiKey: aiSettings.apiKey,
        model: aiSettings.model
      });
      setTestResult(data.success);
    } catch (err) {
      handleError('AdminSettings', err, { context: 'test connection' });
      setTestResult(false);
    } finally {
      setTesting(false);
    }
  }

  async function handleRefreshTree() {
    setSystemAction('refresh');
    try {
      await api.refreshTree();
      setSuccess('Skill tree refreshed');
    } catch (err) {
      const msg = err.response?.data?.error || 'Tree refresh failed';
      handleError('AdminSettings', err, { context: 'refresh tree' });
      setErrors([msg]);
    } finally {
      setSystemAction(null);
    }
  }

  async function handleRegenerateEmbeddings() {
    if (!confirm('This will re-embed all skills using the configured AI provider. It may take several minutes. Continue?')) return;
    setSystemAction('embeddings');
    try {
      const result = await api.regenerateEmbeddings();
      setSuccess(`Embeddings regenerated: ${result.data?.success || 0} succeeded`);
    } catch (err) {
      const msg = err.response?.data?.error || 'Embedding regeneration failed';
      handleError('AdminSettings', err, { context: 'regenerate embeddings' });
      setErrors([msg]);
    } finally {
      setSystemAction(null);
    }
  }

  if (loading) {
    return (
      <div style={{ maxWidth: '700px' }}>
        <h2 style={{ marginBottom: '1rem' }}>Admin Settings</h2>
        <div className="card"><div style={{ padding: '2rem', textAlign: 'center' }}><div className="spinner" /></div></div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '700px' }}>
      <h2 style={{ marginBottom: '1rem' }}>Admin Settings — AI Provider</h2>

      {errors.length > 0 && (
        <div className="alert alert-error">{errors.map((e, i) => <div key={i}>{e}</div>)}</div>
      )}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>Global AI Configuration</h3>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
          These settings apply to all users. The configured AI provider powers Bloom's taxonomy rewriting,
          learning objective proposals, course analysis, and CSV validation.
        </p>

        <div className="form-group">
          <label>Provider</label>
          <select
            className="form-control"
            value={aiSettings.provider}
            onChange={(e) => setAiSettings(prev => ({ ...prev, provider: e.target.value }))}
          >
            <option value="saia">SAIA (Academic Cloud — Recommended)</option>
            <option value="openai">OpenAI</option>
            <option value="custom">Custom (OpenAI-compatible)</option>
          </select>
        </div>

        <div className="form-group">
          <label>API Key</label>
          <input
            type="password"
            className="form-control"
            placeholder={aiSettings.has_api_key ? '(already configured — enter new value to replace)' : 'Enter your API key'}
            value={aiSettings.apiKey}
            onChange={(e) => setAiSettings(prev => ({ ...prev, apiKey: e.target.value }))}
          />
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
            {aiSettings.has_api_key ? '✅ API key is configured.' : '⚠️ No API key configured — AI features will not work.'}{' '}
            Stored encrypted server-side.
          </div>
        </div>

        <div className="form-group">
          <label>Endpoint URL</label>
          <input
            type="text"
            className="form-control"
            value={aiSettings.endpoint}
            onChange={(e) => setAiSettings(prev => ({ ...prev, endpoint: e.target.value }))}
          />
        </div>

        <div className="form-group">
          <label>Completion Model</label>
          <input
            type="text"
            className="form-control"
            value={aiSettings.model}
            onChange={(e) => setAiSettings(prev => ({ ...prev, model: e.target.value }))}
          />
        </div>

        <div className="form-group">
          <label>Embedding Model</label>
          <input
            type="text"
            className="form-control"
            value={aiSettings.embeddingModel}
            onChange={(e) => setAiSettings(prev => ({ ...prev, embeddingModel: e.target.value }))}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            className="btn btn-secondary"
            onClick={handleTest}
            disabled={testing || !aiSettings.apiKey}
          >
            {testing ? <><span className="spinner" /> Testing...</> : '🔌 Verify Connection'}
          </button>
          <button
            className="btn btn-primary"
            onClick={handleSave}
            disabled={saving}
            style={{ marginLeft: 'auto' }}
          >
            {saving ? <><span className="spinner" /> Saving...</> : '💾 Save Settings'}
          </button>
        </div>

        {testResult !== null && (
          <div className={`alert ${testResult ? 'alert-success' : 'alert-error'}`} style={{ marginTop: '1rem' }}>
            {testResult
              ? '✅ Connection successful! The AI provider is responding.'
              : '❌ Connection failed. Check your API key and endpoint URL.'}
          </div>
        )}
      </div>

      {/* Presets */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>Quick Presets</h3>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary"
            onClick={() => setAiSettings(prev => ({
              ...prev,
              provider: 'saia',
              endpoint: 'https://chat-ai.academiccloud.de/v1',
              model: 'llama-3.3-70b-instruct',
              embeddingModel: 'e5-mistral-7b-instruct'
            }))}
          >
            🏛️ SAIA (Academic Cloud)
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => setAiSettings(prev => ({
              ...prev,
              provider: 'openai',
              endpoint: 'https://api.openai.com/v1',
              model: 'gpt-4o',
              embeddingModel: 'text-embedding-3-large'
            }))}
          >
            🤖 OpenAI
          </button>
        </div>
      </div>

      {/* System status */}
      <div className="card">
        <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem' }}>System</h3>
        <table style={{ fontSize: '0.85rem' }}>
          <tbody>
            <tr>
              <td style={{ fontWeight: 500 }}>Skill Tree</td>
              <td>
                <button
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.6rem', fontSize: '0.8rem' }}
                  onClick={handleRefreshTree}
                  disabled={systemAction !== null}
                >
                  {systemAction === 'refresh' ? <><span className="spinner" /> Refreshing...</> : 'Refresh now'}
                </button>
              </td>
            </tr>
            <tr>
              <td style={{ fontWeight: 500 }}>Embeddings</td>
              <td>
                <button
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.6rem', fontSize: '0.8rem' }}
                  onClick={handleRegenerateEmbeddings}
                  disabled={systemAction !== null}
                >
                  {systemAction === 'embeddings' ? <><span className="spinner" /> Generating...</> : 'Regenerate'}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AdminSettingsPage;
