const isDevelopment = process.env.NODE_ENV !== 'production';

const debug = function(module, message, data) {
  if (!isDevelopment) return;
  
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${module}]`;
  if (data) {
    console.log(`${prefix} ${message}`, JSON.stringify(data, null, 2));
  } else {
    console.log(`${prefix} ${message}`);
  }
};

const debugError = function(module, message, err) {
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${module}] ERROR`;
  console.error(`${prefix} ${message}`);
  if (err) {
    if (err.stack) {
      console.error(err.stack);
    } else {
      console.error(String(err));
    }
  }
};

const debugWarn = function(module, message, data) {
  if (!isDevelopment) return;
  
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${module}] WARN`;
  if (data) {
    console.warn(`${prefix} ${message}`, JSON.stringify(data, null, 2));
  } else {
    console.warn(`${prefix} ${message}`);
  }
};

const logCritical = function(message, err) {
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [CRITICAL]`;
  console.error(`\n${'='.repeat(70)}`);
  console.error(`${prefix} ${message}`);
  if (err) {
    console.error(err.stack || String(err));
  }
  console.error(`${'='.repeat(70)}\n`);
};

module.exports = { debug, debugError, debugWarn, logCritical };
