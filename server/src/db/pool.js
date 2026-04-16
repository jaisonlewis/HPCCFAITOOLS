const { Pool } = require('pg');
const { debug, debugError, logCritical } = require('../utils/logger');

if (!process.env.DATABASE_URL) {
  logCritical('DATABASE_URL is not set. Set it in your .env file: DATABASE_URL=postgresql://user:pass@host:port/db');
  throw new Error('DATABASE_URL is required');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
  // Configurable connection settings with sensible defaults
  connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT) || 10000,
  statement_timeout: parseInt(process.env.DB_STATEMENT_TIMEOUT) || 30000,
  idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT) || 30000,
  max: parseInt(process.env.DB_POOL_MAX) || 20,
  min: parseInt(process.env.DB_POOL_MIN) || 2
});

pool.on('error', (err, client) => {
  debugError('db', 'Unexpected database pool error', err);
});

pool.on('connect', () => {
  debug('db', 'New client connected to database');
});

pool.on('remove', () => {
  debug('db', 'Client removed from pool');
});

module.exports = { pool };
