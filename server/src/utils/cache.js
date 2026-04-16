const NodeCache = require('node-cache');
const crypto = require('crypto');
const { debug, debugError } = require('./logger');

class CacheService {
  constructor() {
    // Default TTL: 5 minutes, check period: 2 minutes
    this.cache = new NodeCache({
      stdTTL: parseInt(process.env.CACHE_TTL_SECONDS) || 300,
      checkperiod: 120,
      useClones: false // Better performance, but be careful with mutations
    });

    // Separate cache for AI responses with longer TTL
    this.aiCache = new NodeCache({
      stdTTL: 3600, // 1 hour
      checkperiod: 300
    });
  }

  // Generate cache key from content
  generateAiCacheKey(prompt, config) {
    const configKey = JSON.stringify({
      provider: config.provider,
      model: config.model,
      endpoint: config.endpoint
    });
    const data = `${prompt}:${configKey}`;
    return `ai:v1:${crypto.createHash('sha256').update(data).digest('hex').substring(0, 16)}`;
  }

  //General cache methods
  get(key) {
    return this.cache.get(key);
  }

  set(key, value, ttl) {
    return this.cache.set(key, value, ttl);
  }

  del(key) {
    return this.cache.del(key);
  }

  flush() {
    return this.cache.flushAll();
  }

  // AI cache methods
  getAi(key) {
    return this.aiCache.get(key);
  }

  setAi(key, value, ttl) {
    return this.aiCache.set(key, value, ttl);
  }

  invalidateByPattern(pattern) {
    const keys = this.cache.keys();
    const matchingKeys = keys.filter(key => 
      new RegExp(pattern).test(key)
    );
    if (matchingKeys.length > 0) {
      this.cache.del(matchingKeys);
      debug('cache', `Invalidated ${matchingKeys.length} cache entries matching pattern: ${pattern}`);
    }
  }

  // Skill tree specific cache methods
  getSkillTree() {
    return this.get('skill_tree');
  }

  setSkillTree(tree) {
    return this.set('skill_tree', tree);
  }

  invalidateSkillTree() {
    this.del('skill_tree');
    this.invalidateByPattern('skill:'); // Invalidate all skill-related caches
    debug('cache', 'Skill tree cache invalidated');
  }

  // Skill specific cache methods
  getSkill(coordinate) {
    return this.get(`skill:${coordinate}`);
  }

  setSkill(coordinate, skill) {
    return this.set(`skill:${coordinate}`, skill);
  }

  // User specific cache methods
  getUser(userId) {
    return this.get(`user:${userId}`);
  }

  setUser(userId, user) {
    return this.set(`user:${userId}`, user);
  }

  invalidateUser(userId) {
    this.del(`user:${userId}`);
  }

  // Stats
  getStats() {
    return {
      general: this.cache.getStats(),
      ai: this.aiCache.getStats()
    };
  }

  // Cleanup
  dispose() {
    this.cache.close();
    this.aiCache.close();
    debug('cache', 'Cache service disposed');
  }
}

// Singleton instance
let cacheServiceInstance = null;

function getCacheService() {
  if (!cacheServiceInstance) {
    cacheServiceInstance = new CacheService();
  }
  return cacheServiceInstance;
}

module.exports = { getCacheService, CacheService };