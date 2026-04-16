/**
 * Safe string splitting utilities
 * Provides safer alternatives to native split() with validation
 */

/**
 * Safely split a string by delimiter and trim each element
 * @param {string} str - The string to split
 * @param {string|RegExp} delimiter - The delimiter to split by
 * @param {Object} options - Configuration options
 * @param {number} options.maxElements - Maximum number of elements to return
 * @param {boolean} options.removeEmpty - Remove empty elements (default: true)
 * @param {boolean} options.trimElements - Trim each element (default: true)
 * @returns {string[]} Array of split and processed elements
 */
function safeSplit(str, delimiter, options = {}) {
  const {
    maxElements = Infinity,
    removeEmpty = true,
    trimElements = true
  } = options;

  if (!str || typeof str !== 'string') {
    return [];
  }

  try {
    let result = str.split(delimiter);
    
    if (trimElements) {
      result = result.map(item => item.trim());
    }
    
    if (removeEmpty) {
      result = result.filter(item => item.length > 0);
    }
    
    if (isFinite(maxElements) && maxElements > 0) {
      result = result.slice(0, maxElements);
    }
    
    return result;
  } catch (err) {
    // Return empty array on any parsing error
    console.warn(`safeSplit failed for string: ${str.substring(0, 50)}...`, err);
    return [];
  }
}

/**
 * Safely split a string by newline character
 * @param {string} str - The string to split
 * @param {Object} options - Configuration options
 * @returns {string[]} Array of lines
 */
function splitLines(str, options = {}) {
  return safeSplit(str, /\r?\n/, options);
}

/**
 * Safely split a string by pipe character (CSV format)
 * @param {string} str - The string to split
 * @param {Object} options - Configuration options
 * @returns {string[]} Array of pipe-separated values
 */
function splitByPipe(str, options = {}) {
  return safeSplit(str, '|', options);
}

/**
 * Safely split a string by whitespace
 * @param {string} str - The string to split
 * @param {Object} options - Configuration options
 * @returns {string[]} Array of words
 */
function splitByWhitespace(str, options = {}) {
  return safeSplit(str, /\s+/, options);
}

/**
 * Safely split a string by comma
 * @param {string} str - The string to split
 * @param {Object} options - Configuration options
 * @returns {string[]} Array of comma-separated values
 */
function splitByComma(str, options = {}) {
  return safeSplit(str, ',', options);
}

/**
 * Safely extract first word from a string
 * @param {string} str - The string to process
 * @returns {string} First word or empty string
 */
function getFirstWord(str) {
  if (!str || typeof str !== 'string') {
    return '';
  }
  
  const words = splitByWhitespace(str, { maxElements: 1 });
  return words.length > 0 ? words[0] : '';
}

/**
 * Safely parse a numeric string
 * @param {string} str - The string to parse
 * @param {number} defaultValue - Default value if parsing fails
 * @returns {number} Parsed number or default value
 */
function safeParseNumber(str, defaultValue = 0) {
  if (typeof str === 'number') return str;
  if (!str || typeof str !== 'string') return defaultValue;
  
  const num = parseInt(str, 10);
  return isNaN(num) ? defaultValue : num;
}

module.exports = {
  safeSplit,
  splitLines,
  splitByPipe,
  splitByWhitespace,
  splitByComma,
  getFirstWord,
  safeParseNumber
};