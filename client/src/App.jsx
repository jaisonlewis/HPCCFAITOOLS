import React, { useState, useEffect } from 'react';
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom';
import { apiClient } from './api';
import { handleError, logInfo } from './utils/logger';
import SkillAdditionPage from './pages/SkillAdditionPage';
import CourseMappingPage from './pages/CourseMappingPage';
import CourseDiscoveryPage from './pages/CourseDiscoveryPage';
import CSVImportPage from './pages/CSVImportPage';
import UserSettingsPage from './pages/UserSettingsPage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import LoginPage from './pages/LoginPage';

function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [serverError, setServerError] = useState(null);
  const location = useLocation();

  useEffect(() => {
    checkAuth();
  }, []);

  async function checkAuth() {
    try {
      const { data } = await apiClient.get('/api/auth/me');
      if (data.authenticated) {
        setUser(data.user);
      } else {
        setUser(null);
      }
      setServerError(null);
} catch (err) {
    // Distinguish network error from auth failure
    if (err.code === 'ERR_NETWORK' || !err.response) {
      setServerError('Unable to connect to the server. Please ensure the backend is running.');
      handleError('App', err, { context: 'network error checking auth' });
    } else if (err.response?.status >= 500) {
      setServerError(`Server error (${err.response.status}). Please try again later.`);
      handleError('App', err, { context: 'server error checking auth' });
    }
    setUser(null);
  } finally {
      setLoading(false);
    }
  }

async function handleLogout() {
  try {
    await apiClient.post('/api/auth/logout');
  } catch (err) {
    handleError('App', err, { context: 'logout' });
  } finally {
    setUser(null);
  }
}

  if (loading) {
    return (
      <div className="login-page">
        <div className="spinner" style={{ width: 32, height: 32 }} />
      </div>
    );
  }

  if (serverError) {
    return (
      <div className="login-page">
        <div className="login-card">
          <h1>🌳 HPCCF Skill Tree Editor</h1>
          <div className="alert alert-error" style={{ marginTop: '1rem' }}>
            {serverError}
          </div>
          <p style={{ marginTop: '1rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Backend should be running on the configured API URL.
          </p>
          <button className="btn btn-secondary" onClick={checkAuth} style={{ marginTop: '0.5rem' }}>
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <div className="app-container">
      <nav className="navbar">
        <div className="navbar-brand">🌳 HPCCF Skill Tree Editor</div>
        <div className="navbar-links">
          <Link to="/add-skill" className={location.pathname === '/add-skill' ? 'active' : ''}>
            Add / Edit Skill
          </Link>
          <Link to="/map-course" className={location.pathname === '/map-course' ? 'active' : ''}>
            Map a Course
          </Link>
          <Link to="/course-discovery" className={location.pathname === '/course-discovery' ? 'active' : ''}>
            Find Courses
          </Link>
          <Link to="/bulk-import" className={location.pathname === '/bulk-import' ? 'active' : ''}>
            Bulk Import (CSV)
          </Link>
          {user?.is_admin && (
            <Link to="/admin" className={location.pathname === '/admin' ? 'active' : ''}>
              Admin
            </Link>
          )}
          <Link to="/settings" className={location.pathname === '/settings' ? 'active' : ''}>
            Profile
          </Link>
        </div>
        <div className="navbar-user">
          {user?.avatar_url && <img src={user.avatar_url} alt={user.username} />}
          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            {user?.display_name || user?.username}
            {user?.is_admin && <span className="chip chip-blue" style={{ marginLeft: '0.4rem', fontSize: '0.65rem' }}>Admin</span>}
          </span>
          <button className="btn btn-secondary" onClick={handleLogout} style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}>
            Logout
          </button>
        </div>
      </nav>

      <main className="main-content">
        <Routes>
          <Route path="/" element={<Navigate to="/add-skill" replace />} />
          <Route path="/add-skill" element={<SkillAdditionPage />} />
          <Route path="/course-discovery" element={<CourseDiscoveryPage />} />
          <Route path="/map-course" element={<CourseMappingPage />} />
          <Route path="/bulk-import" element={<CSVImportPage />} />
          <Route path="/admin" element={<AdminSettingsPage />} />
          <Route path="/settings" element={<UserSettingsPage user={user} />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;
