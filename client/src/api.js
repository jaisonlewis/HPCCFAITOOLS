import axios from 'axios';
import { handleError } from './utils/logger';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3006';

// Create a dedicated axios instance with baseURL configured directly
const apiClient = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  timeout: 180000 // 3 minutes for AI calls
});

// Response interceptor for error logging
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const method = error.config?.method?.toUpperCase() || 'UNKNOWN';
    const url = error.config?.url || 'unknown';
    const status = error.response?.status;
    const message = error.response?.data?.error || error.message;
    
    handleError('API', error, { method, url, status, message });
    
    return Promise.reject(error);
  }
);

const api = {
  // Skill Tree
  getSkillTree: () => apiClient.get('/api/skilltree/tree'),
  getRawXml: () => apiClient.get('/api/skilltree/raw-xml'),
  getSkills: () => apiClient.get('/api/skilltree/skills'),
  getSkill: (coord) => apiClient.get(`/api/skilltree/skill/${coord}`),
  getNextCoordinate: (parentCoord) => apiClient.get(`/api/skilltree/next-coordinate/${parentCoord}`),
  searchSkills: (q) => apiClient.get(`/api/skilltree/search?q=${encodeURIComponent(q)}`),
  getSiblings: (coord) => apiClient.get(`/api/skilltree/siblings/${coord}`),
  refreshTree: () => apiClient.post('/api/skilltree/refresh'),

  // AI
  rewriteBlooms: (data) => apiClient.post('/api/ai/rewrite-blooms', data),
  proposeObjectives: (data) => apiClient.post('/api/ai/propose-objectives', data),
  aiMagicSkillNaming: (data) => apiClient.post('/api/ai/magic-skill-naming', data),
  checkDuplicate: (data) => apiClient.post('/api/ai/check-duplicate', data),
  analyseCourse: (data) => apiClient.post('/api/ai/analyse-course', data),
  analyzeCourseForSkills: (data) => apiClient.post('/api/ai/analyze-course-for-skills', data),
  searchCourses: (data) => apiClient.post('/api/course-discovery/search', data),
  validateCsvRow: (data) => apiClient.post('/api/ai/validate-csv-row', data),

  // Settings (user profile)
  getSettings: () => apiClient.get('/api/settings'),
  updateSettings: (data) => apiClient.put('/api/settings', data),
  deleteAccount: () => apiClient.delete('/api/settings/account'),

  // AI Settings (global, admin-only for writes)
  getAiSettings: () => apiClient.get('/api/ai-settings'),
  updateAiSettings: (data) => apiClient.put('/api/ai-settings', data),
  testConnection: (data) => apiClient.post('/api/ai/test-connection', data),

  // Admin
  listUsers: () => apiClient.get('/api/admin/users'),
  updateUserAdmin: (id, isAdmin) => apiClient.put(`/api/admin/users/${id}/admin`, { isAdmin }),
  regenerateEmbeddings: () => apiClient.post('/api/admin/regenerate-embeddings'),
  refreshTree: () => apiClient.post('/api/admin/refresh-tree'),

  // Export
  exportSkill: (data) => apiClient.post('/api/export/skill', data, { responseType: 'blob' }),
  exportBulk: (data) => apiClient.post('/api/export/bulk', data, { responseType: 'blob' }),
};

export default api;
export { apiClient };
