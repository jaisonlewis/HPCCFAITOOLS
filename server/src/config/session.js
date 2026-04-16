const session = require('express-session');
const pgSession = require('connect-pg-simple');
const { debug, debugError } = require('../utils/logger');

module.exports = (pool) => {
  // Validate pool is available
  if (!pool) {
    debugError('session', 'No database pool provided to session store');
    throw new Error('Session store requires a valid database pool');
  }

  const PgStore = pgSession(session);
  const store = new PgStore({
    pool,
    tableName: 'sessions',
    createTableIfMissing: true
  });

  store.on('error', (err) => {
    debugError('session', 'Session store error', err);
  });

  store.on('connect', () => {
    debug('session', 'Session store connected to database');
  });

  return store;
};
