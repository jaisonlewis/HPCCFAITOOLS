const { debugError } = require('./logger');

/**
 * Sanitizes and validates GitHub usernames
 */
function sanitizeGitHubUsername(username) {
  if (!username || typeof username !== 'string') {
    throw new Error('Invalid username: must be a string');
  }

  // GitHub username rules: 1-39 chars, alphanumeric and hyphens, cannot start/end with hyphen
  const sanitized = username.trim().substring(0, 255);
  
  // Basic validation against obviously invalid patterns
  if (!sanitized || sanitized.length === 0) {
    throw new Error('Invalid username: cannot be empty');
  }

  // Check for potentially malicious patterns
  if (sanitized.includes('<') || sanitized.includes('>') || 
      sanitized.includes('javascript:') || sanitized.includes('onerror=')) {
    throw new Error('Invalid username: contains potentially malicious characters');
  }

  return sanitized;
}

/**
 * Validates and sanitizes course content
 */
function validateCourseContent(content) {
  if (!content || typeof content !== 'string') {
    throw new Error('Invalid course content: must be a string');
  }

  if (content.length > 500000) { // 500KB limit
    throw new Error('Course content exceeds maximum size (500KB)');
  }

  if (content.trim().length < 50) {
    throw new Error('Course content too short (minimum 50 characters)');
  }

  // Check for potentially malicious patterns
  const dangerousPatterns = [
    /<script/i,
    /javascript:/i,
    /onerror=/i,
    /onload=/i,
    /eval\(/i,
    /document\./i,
    /window\./i
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(content)) {
      throw new Error('Course content contains potentially malicious code');
    }
  }

  return content.trim();
}

/**
 * Validates skill coordinate format
 */
function validateCoordinate(coordinate) {
  if (!coordinate || typeof coordinate !== 'string') {
    throw new Error('Invalid coordinate: must be a string');
  }

  // Pattern: K1.2.3, USE1.2, etc.
  const validPattern = /^[A-Z]+[0-9.]*$/;
  if (!validPattern.test(coordinate)) {
    throw new Error(`Invalid coordinate format: ${coordinate}. Expected format like K1, K1.2, USE1.2.3`);
  }

  return coordinate.toUpperCase();
}

/**
 * Validates skill name
 */
function validateSkillName(name) {
  if (!name || typeof name !== 'string') {
    throw new Error('Invalid skill name: must be a string');
  }

  const trimmed = name.trim();
  if (trimmed.length < 2) {
    throw new Error('Skill name too short (minimum 2 characters)');
  }

  if (trimmed.length > 200) {
    throw new Error('Skill name too long (maximum 200 characters)');
  }

  // Check for dangerous patterns
  if (trimmed.includes('<') || trimmed.includes('>') && 
      trimmed.includes('javascript:')) {
    throw new Error('Skill name contains potentially malicious content');
  }

  return trimmed;
}

/**
 * Sanitizes user input for display
 */
function sanitizeDisplayInput(input) {
  if (typeof input !== 'string') return '';
  
  // Remove HTML tags and escape special characters for display
  return input
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .trim();
}

/**
 * Validates and sanitizes email
 */
function sanitizeEmail(email) {
  if (!email || typeof email !== 'string') {
    throw new Error('Invalid email: must be a string');
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.trim())) {
    throw new Error('Invalid email format');
  }

  return email.trim().toLowerCase();
}

/**
 * Validates user ID
 */
function validateUserId(userId) {
  const id = parseInt(userId, 10);
  if (isNaN(id) || id <= 0) {
    throw new Error('Invalid user ID: must be a positive integer');
  }
  return id;
}

module.exports = {
  sanitizeGitHubUsername,
  validateCourseContent,
  validateCoordinate,
  validateSkillName,
  sanitizeDisplayInput,
  sanitizeEmail,
  validateUserId
};