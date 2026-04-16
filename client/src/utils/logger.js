const isDevelopment = import.meta.env.DEV;

const handleError = (component, error, context = {}) => {
  const timestamp = new Date().toISOString();
  const errorMessage = error?.response?.data?.error || error?.message || String(error);
  
  if (isDevelopment) {
    console.error(`[${timestamp}] [${component}] ERROR: ${errorMessage}`, context, error);
  }
  
  return errorMessage;
};

const logInfo = (component, message, data) => {
  if (isDevelopment) {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] [${component}] ${message}`, data);
  }
};

export { handleError, logInfo };