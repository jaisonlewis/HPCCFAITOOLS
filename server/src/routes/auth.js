const express = require('express');
const passport = require('passport');
const { debug, debugError } = require('../utils/logger');

const router = express.Router();

// Initiate GitHub OAuth
router.get('/github',
  (req, res, next) => {
    debug('auth', 'Initiating GitHub OAuth');
    passport.authenticate('github', { scope: ['user:email', 'repo'] })(req, res, next);
  }
);

// GitHub OAuth callback
router.get('/github/callback',
  (req, res, next) => {
    passport.authenticate('github', { failureRedirect: '/' }, (err, user, info) => {
      if (err) {
        debugError('auth', 'GitHub OAuth authentication error', err);
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/?error=${encodeURIComponent('Authentication failed. Please try again.')}`);
      }
      if (!user) {
        debugError('auth', 'GitHub OAuth returned no user');
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/?error=${encodeURIComponent('Could not retrieve user profile from GitHub.')}`);
      }
      req.logIn(user, (loginErr) => {
        if (loginErr) {
          debugError('auth', 'Failed to log in user after OAuth', loginErr);
          return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/?error=${encodeURIComponent('Failed to create session. Please try again.')}`);
        }
        debug('auth', `User ${user.username} logged in successfully via GitHub OAuth`);
        res.redirect(process.env.FRONTEND_URL || 'http://localhost:5173');
      });
    })(req, res, next);
  }
);

// Logout
router.post('/logout', (req, res) => {
  req.logout((err) => {
    if (err) {
      debugError('auth', 'Logout failed', err);
      return res.status(500).json({ error: 'Logout failed' });
    }
    debug('auth', 'User logged out');
    res.json({ success: true });
  });
});

// Check auth status
router.get('/me', (req, res) => {
  if (req.isAuthenticated()) {
    // Allow-list: explicitly construct the safe user object
    const u = req.user;
    res.json({
      authenticated: true,
      user: {
        id: u.id,
        github_id: u.github_id,
        username: u.username,
        display_name: u.display_name,
        avatar_url: u.avatar_url,
        is_admin: u.is_admin,
        created_at: u.created_at,
        updated_at: u.updated_at
      }
    });
  } else {
    debug('auth', 'Auth check: no authenticated user');
    res.json({ authenticated: false });
  }
});

module.exports = router;
