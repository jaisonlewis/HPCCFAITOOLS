const GitHubStrategy = require('passport-github2').Strategy;
const { pool } = require('../db/pool');
const CryptoJS = require('crypto-js');
const crypto = require('crypto');
const { debug, debugError, logCritical, debugWarn } = require('../utils/logger');
const { sanitizeGitHubUsername } = require('../utils/validation');

// Enforce encryption key configuration
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
if (!ENCRYPTION_KEY) {
  logCritical('CRITICAL: ENCRYPTION_KEY environment variable is not set.', new Error('Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))" and add it to your .env file as: ENCRYPTION_KEY=<value>'));
  throw new Error('ENCRYPTION_KEY is required. Cannot safely store API keys without it.');
}

if (ENCRYPTION_KEY.length < 32) {
  debugWarn('passport', 'ENCRYPTION_KEY is less than 32 characters. This is insecure. Generate a strong key with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
}

function encrypt(text) {
  if (!text) return null;
  return CryptoJS.AES.encrypt(text, ENCRYPTION_KEY).toString();
}

function decrypt(ciphertext, userId = 'unknown') {
  if (!ciphertext) return null;
  try {
    const bytes = CryptoJS.AES.decrypt(ciphertext, ENCRYPTION_KEY);
    return bytes.toString(CryptoJS.enc.Utf8);
  } catch (err) {
    debugError('passport', `Failed to decrypt value for user ${userId}: ${err.message}`, err);
    return null;
  }
}

// Enforce GitHub OAuth configuration
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID;
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET;

if (!GITHUB_CLIENT_ID || GITHUB_CLIENT_ID === 'your_github_oauth_client_id') {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('GITHUB_CLIENT_ID is required in production. Set it in .env');
  }
  debugWarn('passport', 'GITHUB_CLIENT_ID is not configured. OAuth will not work.');
}

// Token rotation helper
function shouldRotateToken(tokenUpdatedAt) {
  if (!tokenUpdatedAt) return true;
  
  const tokenAge = Date.now() - new Date(tokenUpdatedAt).getTime();
  const maxAge = (parseInt(process.env.GITHUB_TOKEN_MAX_AGE_DAYS) || 30) * 24 * 60 * 60 * 1000;
  
  return tokenAge > maxAge;
}

module.exports = function(passport) {
  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser(async (id, done) => {
    try {
      const result = await pool.query('SELECT id, github_id, username, display_name, avatar_url, github_token_encrypted, github_token_updated_at, is_admin, created_at, updated_at FROM users WHERE id = $1', [id]);
      if (result.rows.length === 0) {
        return done(null, false);
      }
      const user = result.rows[0];
      // Check if token needs rotation
      if (user.github_token_encrypted && shouldRotateToken(user.github_token_updated_at)) {
        debug('passport', `GitHub token for user ${id} needs rotation`);
      }
      // Decrypt GitHub token for repo operations
      if (user.github_token_encrypted) {
        user.github_token = decrypt(user.github_token_encrypted, id);
      }
      user.needs_token_rotation = shouldRotateToken(user.github_token_updated_at);
      done(null, user);
    } catch (err) {
      debugError('passport', `deserializeUser failed for user ${id}: ${err.message}`, err);
      done(err);
    }
  });

  passport.deserializeUser(async (id, done) => {
    try {
      const result = await pool.query('SELECT id, github_id, username, display_name, avatar_url, github_token_encrypted, is_admin, created_at, updated_at FROM users WHERE id = $1', [id]);
      if (result.rows.length === 0) {
        return done(null, false);
      }
      const user = result.rows[0];
      // Decrypt GitHub token for repo operations
      if (user.github_token_encrypted) {
        user.github_token = decrypt(user.github_token_encrypted, id);
      }
      done(null, user);
    } catch (err) {
      debugError('passport', `deserializeUser failed for user ${id}: ${err.message}`, err);
      done(err);
    }
  });

  passport.use(new GitHubStrategy({
    clientID: GITHUB_CLIENT_ID || '',
    clientSecret: GITHUB_CLIENT_SECRET || '',
    callbackURL: `${process.env.BACKEND_URL || 'http://localhost:3001'}/api/auth/github/callback`,
    scope: ['user:email', 'repo']
  }, async (accessToken, _refreshToken, profile, done) => {
    try {
      const githubId = parseInt(profile.id);
      // Robust username extraction with validation
      const rawUsername = profile.username || profile._json?.login || profile.displayName || `user-${profile.id}`;
      const username = sanitizeGitHubUsername(rawUsername);
      const avatarUrl = profile.photos?.[0]?.value;

      debug('passport', `GitHub OAuth callback for user: ${username} (id: ${githubId})`);

      // Check if user exists
      let result = await pool.query('SELECT * FROM users WHERE github_id = $1', [githubId]);

      if (result.rows.length === 0) {
        // First user becomes admin automatically
        const userCount = await pool.query('SELECT COUNT(*) FROM users');
        const isFirstUser = parseInt(userCount.rows[0].count, 10) === 0;

        // Create new user
        result = await pool.query(
          `INSERT INTO users (github_id, username, avatar_url, github_token_encrypted, is_admin)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, github_id, username, avatar_url, is_admin`,
          [githubId, username, avatarUrl, encrypt(accessToken), isFirstUser]
        );
        debug('passport', `Created new user: ${username} (id: ${result.rows[0].id}, admin: ${isFirstUser})`);
      } else {
        // Update token with rotation tracking
        await pool.query(
          'UPDATE users SET github_token_encrypted = $1, github_token_updated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE github_id = $2',
          [encrypt(accessToken), githubId]
        );
        debug('passport', `Updated token for existing user: ${username}`);
        result = await pool.query('SELECT id, github_id, username, display_name, avatar_url, github_token_encrypted, github_token_updated_at, is_admin, created_at, updated_at FROM users WHERE github_id = $1', [githubId]);
      }

      return done(null, result.rows[0]);
    } catch (err) {
      debugError('passport', 'GitHub OAuth strategy callback failed', err);
      return done(err, null);
    }
  }));
};

module.exports.encrypt = encrypt;
module.exports.decrypt = decrypt;
