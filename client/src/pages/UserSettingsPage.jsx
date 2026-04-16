import React, { useState, useEffect } from 'react';
import api from '../api';
import { handleError } from '../utils/logger';

function UserSettingsPage({ user }) {
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState([]);
  const [success, setSuccess] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadProfile();
  }, []);

  async function loadProfile() {
    try {
      const { data } = await api.getSettings();
      setDisplayName(data.display_name || '');
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to load profile';
      handleError('UserSettings', err, { context: 'load profile' });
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
      await api.updateSettings({ displayName });
      setSuccess('Profile updated');
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to save';
      handleError('UserSettings', err, { context: 'save profile' });
      setErrors([msg]);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAccount() {
    if (confirm('Are you sure you want to delete your account? This cannot be undone.')) {
      try {
        await api.deleteAccount();
        window.location.href = '/';
      } catch (err) {
        const msg = err.response?.data?.error || 'Failed to delete account';
        handleError('UserSettings', err, { context: 'delete account' });
        setErrors([msg]);
      }
    }
  }

  if (loading) {
    return (
      <div style={{ maxWidth: '700px' }}>
        <div className="card"><div style={{ padding: '2rem', textAlign: 'center' }}><div className="spinner" /></div></div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '700px' }}>
      <h2 style={{ marginBottom: '1rem' }}>Profile Settings</h2>

      {errors.length > 0 && (
        <div className="alert alert-error">{errors.map((e, i) => <div key={i}>{e}</div>)}</div>
      )}
      {success && <div className="alert alert-success">{success}</div>}

      {/* GitHub Identity */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>GitHub Identity</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {user?.avatar_url && (
            <img src={user.avatar_url} alt={user.username} style={{ width: 48, height: 48, borderRadius: '50%' }} />
          )}
          <div>
            <div style={{ fontWeight: 600 }}>
              {user?.username}
              {user?.is_admin && (
                <span className="chip chip-blue" style={{ marginLeft: '0.5rem' }}>Admin</span>
              )}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Logged in via GitHub OAuth · Member since {new Date(user?.created_at).toLocaleDateString()}
            </div>
          </div>
        </div>
      </div>

      {/* Display Name */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>Display Name</h3>
        <div className="form-group">
          <label>Name shown to other users (optional)</label>
          <input
            type="text"
            className="form-control"
            placeholder={user?.username || 'Your name'}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <button
          className="btn btn-primary"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? <><span className="spinner" /> Saving...</> : '💾 Save'}
        </button>
      </div>

      {/* AI Info */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>AI Features</h3>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          AI-powered features (Bloom's rewriting, objective proposals, course analysis, CSV validation)
          are configured by administrators. Contact an admin if these features are not working.
        </p>
      </div>

      {/* Danger zone */}
      <div className="card" style={{ borderColor: 'var(--accent-red)' }}>
        <h3 style={{ marginBottom: '0.75rem', fontSize: '1rem', color: 'var(--accent-red)' }}>Danger Zone</h3>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
          Once you delete your account, there is no going back.
        </p>
        <button className="btn btn-danger" onClick={handleDeleteAccount}>
          Delete Account
        </button>
      </div>
    </div>
  );
}

export default UserSettingsPage;
