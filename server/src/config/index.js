const { debug, debugError } = require('./logger');

/**
 * Centralized configuration management
 * Provides safe defaults and validation for all environment variables
 */

const config = {
  // Database configuration
  database: {
    url: process.env.DATABASE_URL,
    connectionTimeout: parseInt(process.env.DB_CONNECTION_TIMEOUT) || 10000,
    statementTimeout: parseInt(process.env.DB_STATEMENT_TIMEOUT) || 30000,
    idleTimeout: parseInt(process.env.DB_IDLE_TIMEOUT) || 30000,
    poolMax: parseInt(process.env.DB_POOL_MAX) || 20,
    poolMin: parseInt(process.env.DB_POOL_MIN) || 2,
    
    validate() {
      if (!this.url) {
        throw new Error('DATABASE_URL is required');
      }
    }
  },

  // Server configuration
  server: {
    port: parseInt(process.env.PORT) || 3001,
    nodeEnv: process.env.NODE_ENV || 'development',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
    backendUrl: process.env.BACKEND_URL || `http://localhost:${this.port || 3001}`,
    
    validate() {
      if (!this.port || this.port < 1 || this.port > 65535) {
        throw new Error('PORT must be between 1 and 65535');
      }
    }
  },

  // Security configuration
  security: {
    encryptionKey: process.env.ENCRYPTION_KEY,
    sessionSecret: process.env.SESSION_SECRET,
    
    validate() {
      if (!this.encryptionKey || this.encryptionKey.length < 32) {
        throw new Error('ENCRYPTION_KEY must be at least 32 characters');
      }
      if (!this.sessionSecret) {
        throw new Error('SESSION_SECRET is required');
      }
    }
  },

  // GitHub OAuth configuration
  github: {
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    tokenMaxAgeDays: parseInt(process.env.GITHUB_TOKEN_MAX_AGE_DAYS) || 30,
    
    validate() {
      if (this.server.nodeEnv === 'production' && (!this.clientId || !this.clientSecret)) {
        throw new Error('GitHub OAuth credentials are required in production');
      }
    }
  },

  // AI configuration
  ai: {
    defaultProvider: 'saia',
    defaultEndpoint: 'https://chat-ai.academiccloud.de/v1',
    defaultModel: 'llama-3.3-70b-instruct',
    defaultEmbeddingModel: 'e5-mistral-7b-instruct',
    
    validate() {
      // AI configuration is optional at startup
      return true;
    }
  },

  // Rate limiting configuration
  rateLimit: {
    aiRateLimitMax: parseInt(process.env.AI_RATE_LIMIT_MAX) || 30,
    apiRateLimitMax: parseInt(process.env.API_RATE_LIMIT_MAX) || 100,
    exportRateLimitMax: parseInt(process.env.EXPORT_RATE_LIMIT_MAX) || 20,
    
    validate() {
      if (this.aiRateLimitMax < 1) {
        throw new Error('AI rate limit must be at least 1');
      }
      if (this.apiRateLimitMax < 1) {
        throw new Error('API rate limit must be at least 1');
      }
    }
  },

  // Caching configuration
  cache: {
    ttlSeconds: parseInt(process.env.CACHE_TTL_SECONDS) || 300,
    
    validate() {
      if (this.ttlSeconds < 60) {
        debug('config', 'Cache TTL seems very low (< 60 seconds), this might cause frequent cache misses');
      }
    }
  },

  // Concurrency configuration
  concurrency: {
    limit: parseInt(process.env.CONCURRENCY_LIMIT) || 5,
    fileLimit: parseInt(process.env.FILE_CONCURRENCY_LIMIT) || 10,
    
    validate() {
      if (this.limit < 1 || this.limit > 50) {
        throw new Error('Concurrency limit must be between 1 and 50');
      }
      if (this.fileLimit < 1 || this.fileLimit > 100) {
        throw new Error('File concurrency limit must be between 1 and 100');
      }
    }
  },

  // Skill tree configuration
  skillTree: {
    path: process.env.SKILL_TREE_PATH,
    repo: process.env.SKILL_TREE_REPO || 'HPC-certification-forum/skill-tree',
    wikiRepo: process.env.SKILL_TREE_WIKI_REPO || 'HPC-certification-forum/skill-tree-wiki',
    
    validate() {
      if (this.server.nodeEnv === 'production' && !this.path) {
        debug('config', 'SKILL_TREE_PATH not set, will try to clone from repository');
      }
    }
  },

  // Validate all configuration
  validate() {
    const sections = ['database', 'server', 'security', 'github', 'ai', 'rateLimit', 'cache', 'concurrency', 'skillTree'];
    const errors = [];
    
    for (const section of sections) {
      try {
        this[section].validate();
      } catch (err) {
        errors.push(`${section}: ${err.message}`);
      }
    }
    
    if (errors.length > 0) {
      throw new Error(`Configuration validation failed:\n${errors.join('\n')}`);
    }
    
    debug('config', 'All configuration validated successfully');
    return this;
  },

  // Get configuration summary (for logging)
  getSummary() {
    return {
      environment: this.server.nodeEnv,
      port: this.server.port,
      database: 'configured',
      github: this.github.clientId ? 'configured' : 'not configured',
      ai: 'configurable',
      rateLimiting: 'enabled',
      caching: `enabled (TTL: ${this.cache.ttlSeconds}s)`,
      concurrency: `limit: ${this.concurrency.limit}, file limit: ${this.concurrency.fileLimit}`
    };
  }
};

// Auto-validate on module load
try {
  config.validate();
} catch (err) {
  console.error('Configuration validation failed:');
  console.error(err.message);
  process.exit(1);
}

module.exports = config;