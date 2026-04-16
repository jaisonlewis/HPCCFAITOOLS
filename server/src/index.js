require('dotenv').config({ path: '../.env' });
const express = require('express');
const cors = require('cors');
const session = require('express-session');
const passport = require('passport');
const rateLimit = require('express-rate-limit');
const { pool } = require('./db/pool');
const configurePassport = require('./config/passport');
const authRoutes = require('./routes/auth');
const skillTreeRoutes = require('./routes/skilltree');
const aiRoutes = require('./routes/ai');
const aiSettingsRoutes = require('./routes/ai-settings');
const settingsRoutes = require('./routes/settings');
const adminRoutes = require('./routes/admin');
const webhookRoutes = require('./routes/webhook');
const exportRoutes = require('./routes/export');
const courseDiscoveryRoutes = require('./routes/course-discovery');
const { SkillTreeService } = require('./services/SkillTreeService');
const { RAGService } = require('./services/RAGService');
const { AppSettingsService } = require('./services/AppSettingsService');
const { getCacheService } = require('./utils/cache');
const { debug, debugError } = require('./utils/logger');

// Initialize cache service
const cacheService = getCacheService();

const app = express();
const PORT = process.env.PORT || 3001;

// Validate critical env vars on startup
function validateEnv() {
  const missing = [];
  if (!process.env.DATABASE_URL) missing.push('DATABASE_URL');
  if (!process.env.ENCRYPTION_KEY) missing.push('ENCRYPTION_KEY');
  if (!process.env.SESSION_SECRET) missing.push('SESSION_SECRET');

  // OAuth credentials: required in production, warned in dev
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.GITHUB_CLIENT_ID) missing.push('GITHUB_CLIENT_ID');
    if (!process.env.GITHUB_CLIENT_SECRET) missing.push('GITHUB_CLIENT_SECRET');
  }

  if (missing.length > 0) {
    debugError('startup', `Missing required environment variables: ${missing.join(', ')}`);
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  debug('startup', 'Environment variables validated');
}

// Middleware
const getDefaultOrigins = () => {
  const defaultDevOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
    'http://localhost:5176',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://127.0.0.1:5175',
    'http://127.0.0.1:5176',
    'http://0.0.0.0:5173',
    'http://0.0.0.0:5174',
    'http://0.0.0.0:5175',
    'http://0.0.0.0:5176'
  ];
  
  // Only use development origins in non-production environment
  if (process.env.NODE_ENV === 'production') {
    return [process.env.FRONTEND_URL].filter(Boolean);
  }
  
  return [process.env.FRONTEND_URL, ...defaultDevOrigins].filter(Boolean);
};

const allowedOrigins = getDefaultOrigins();

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      const err = new Error(`CORS origin not allowed: ${origin}`);
      debugError('cors', `Blocked request from unauthorized origin: ${origin}`);
      callback(err);
    }
  },
  credentials: true
}));

// Rate limiting
const createRateLimiter = (windowMs, max, message) => {
  return rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      debugError('rateLimit', `Rate limit exceeded for ${req.ip} on ${req.path}`);
      res.status(429).json({ error: message });
    }
  });
};

// AI endpoints - stricter limits (15 minutes window, 30 requests)
const aiLimiter = createRateLimiter(
  15 * 60 * 1000,
  parseInt(process.env.AI_RATE_LIMIT_MAX) || 30,
  'Too many AI requests, please try again later.'
);

// API endpoints - general rate limiting (15 minutes window, 100 requests)
const apiLimiter = createRateLimiter(
  15 * 60 * 1000,
  parseInt(process.env.API_RATE_LIMIT_MAX) || 100,
  'Too many requests, please try again later.'
);

// Export endpoints - moderate rate limiting (1 hour window, 20 requests)
const exportLimiter = createRateLimiter(
  60 * 60 * 1000,
  parseInt(process.env.EXPORT_RATE_LIMIT_MAX) || 20,
  'Too many export requests, please try again later.'
);

// Mount webhook route BEFORE express.json() so it receives raw body for HMAC verification
app.use('/api/webhooks/github', webhookRoutes);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  debug('http', `${req.method} ${req.path}`);
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    debug('http', `${req.method} ${req.path} -> ${res.statusCode} (${duration}ms)`);
  });
  
  next();
});

// Session store
const sessionStore = require('./config/session')(pool);

// Session config — SESSION_SECRET is required (validated in validateEnv)
app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// Passport
app.use(passport.initialize());
app.use(passport.session());
configurePassport(passport);

// Create services (dependency injection via app locals)
const services = {
  skillTreeService: null,
  ragService: null,
  appSettingsService: null
};

// Track startup readiness
let isReady = false;

// Startup guard: return 503 for API routes until services are initialized
app.use('/api', (req, res, next) => {
  // Health check and webhook always allowed
  if (req.path === '/health' || req.path.startsWith('/webhooks')) {
    return next();
  }
  if (!isReady) {
    debug('http', `503 Service Unavailable: ${req.method} ${req.path} (still initializing)`);
    return res.status(503).json({ error: 'Server is still initializing. Please try again in a moment.' });
  }
  next();
});

// Middleware to inject services into req
app.use((req, res, next) => {
  req.services = app.locals.services;
  next();
});

// Routes with rate limiting
app.use('/api/auth', apiLimiter, authRoutes);
app.use('/api/skilltree', apiLimiter, skillTreeRoutes);
app.use('/api/ai', aiLimiter, aiRoutes);
app.use('/api/ai-settings', apiLimiter, aiSettingsRoutes);
app.use('/api/settings', apiLimiter, settingsRoutes);
app.use('/api/admin', apiLimiter, adminRoutes);
app.use('/api/export', exportLimiter, exportRoutes);
app.use('/api/course-discovery', aiLimiter, courseDiscoveryRoutes);

// Health check
app.get('/api/health', async (req, res) => {
  const health = {
    status: 'ok',
    timestamp: new Date().toISOString(),
    services: {
      database: 'unknown',
      skillTree: 'unknown',
      rag: 'unknown'
    }
  };

  // Check database
  try {
    await pool.query('SELECT 1');
    health.services.database = 'ok';
  } catch (err) {
    health.services.database = 'error';
    debugError('health', 'Database health check failed', err);
  }

  // Check skill tree
  if (services.skillTreeService?.getTree()) {
    health.services.skillTree = 'ok';
  } else {
    health.services.skillTree = 'not_loaded';
  }

  // Check RAG
  if (services.ragService?.initialized) {
    health.services.rag = 'ok';
  } else {
    health.services.rag = 'not_initialized';
  }

  // Check app settings
  try {
    const appSettings = await services.appSettingsService?.get();
    health.services.aiConfigured = appSettings?.has_api_key ? 'ok' : 'not_configured';
  } catch (err) {
    health.services.aiConfigured = 'error';
    debugError('health', 'App settings health check failed', err);
  }

  // Compute overall status
  if (Object.values(health.services).some(v => v === 'error')) {
    health.status = 'degraded';
  }

  res.json(health);
});

// Error handling middleware
app.use((err, req, res, next) => {
  debugError('express', `Unhandled error in ${req.method} ${req.path}`, err);
  if (res.headersSent) {
    return next(err);
  }
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  debug('http', `404 Not Found: ${req.method} ${req.path}`);
  res.status(404).json({ error: `Not found: ${req.path}` });
});

// Initialize services on startup
async function start() {
  try {
    validateEnv();

    // Test DB connection
    await pool.query('SELECT NOW()');
    debug('startup', '✅ Database connected');

    // Initialize app settings service
    const appSettingsService = new AppSettingsService();
    await appSettingsService.load();
    debug('startup', '✅ App settings loaded');

    // Initialize skill tree service
    const skillTreeService = new SkillTreeService({
      githubToken: process.env.GITHUB_TOKEN || null
    });
    await skillTreeService.initialize();
    debug('startup', '✅ Skill tree parsed and indexed');
    debug('startup', `   Skill tree repo: ${process.env.SKILL_TREE_REPO_PATH}`);
    debug('startup', `   Wiki repo: ${process.env.SKILL_TREE_WIKI_REPO_PATH}`);

    // Initialize RAG service
    const ragService = new RAGService();
    await ragService.initialize(skillTreeService);
    debug('startup', '✅ RAG service initialized');

    // Store in services object
    services.skillTreeService = skillTreeService;
    services.ragService = ragService;
    services.appSettingsService = appSettingsService;

    // Mark as ready
    isReady = true;

    // Set globals once for backward compatibility with existing route code
    global.skillTreeService = skillTreeService;
    global.ragService = ragService;
    global.appSettingsService = appSettingsService;

    debug('startup', `🚀 Server starting on http://localhost:${PORT}`);
    debug('startup', `   Environment: ${process.env.NODE_ENV || 'development'}`);
    debug('startup', `   Frontend URL: ${process.env.FRONTEND_URL || 'http://localhost:5173'}`);
    debug('startup', `   Skills indexed: ${Object.keys(skillTreeService.coordinateIndex).length}`);

    app.listen(PORT, () => {
      debug('startup', `Server listening on port ${PORT}`);
    });
  } catch (err) {
    debugError('startup', 'Failed to start server', err);
    if (process.env.NODE_ENV !== 'production') {
      console.error('\n' + '='.repeat(70));
      console.error('SERVER STARTUP FAILED');
      console.error('='.repeat(70));
      console.error(err.message);
      if (err.stack) {
        console.error(err.stack);
      }
      console.error('='.repeat(70) + '\n');
    }
    process.exit(1);
  }
}

// Graceful shutdown — guard against double-signal
let shuttingDown = false;

async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  debug('startup', `${signal} received, shutting down gracefully...`);
  try {
    await pool.end();
    debug('startup', 'Database pool closed');
    process.exit(0);
  } catch (err) {
    debugError('startup', 'Error during shutdown', err);
    process.exit(0); // Exit 0 even if pool close fails — we're shutting down anyway
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Auto-refresh skill tree periodically if configured
if (process.env.AUTO_REFRESH_SKILL_TREE === 'true') {
  const refreshInterval = (parseInt(process.env.AUTO_REFRESH_INTERVAL_HOURS) || 1) * 60 * 60 * 1000;
  
  setInterval(async () => {
    try {
      debug('startup', 'Auto-refreshing skill tree from GitHub...');
      await services.skillTreeService.refresh();
      debug('startup', '✅ Auto-refresh completed');
    } catch (err) {
      debugError('startup', 'Auto-refresh failed', err);
    }
  }, refreshInterval);
  
  debug('startup', `Auto-refresh enabled (every ${process.env.AUTO_REFRESH_INTERVAL_HOURS || 1} hour(s))`);
}

// Unhandled promise rejection handler — treat as fatal (Node.js default since v15)
process.on('unhandledRejection', (reason, promise) => {
  debugError('process', 'Unhandled Promise Rejection', reason);
  process.exit(1);
});

// Uncaught exception handler
process.on('uncaughtException', (err) => {
  debugError('process', 'Uncaught Exception', err);
  process.exit(1);
});

start();
