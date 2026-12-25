import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api';

export const api = axios.create({ baseURL: API_URL, timeout: 30000 });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('theadal.access');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const refresh = localStorage.getItem('theadal.refresh');
    if (error.response?.status === 401 && refresh && !original?._retried && !original?.url?.includes('/auth/')) {
      original._retried = true;
      try {
        const result = await axios.post(`${API_URL}/auth/refresh/`, { refresh });
        localStorage.setItem('theadal.access', result.data.access);
        original.headers.Authorization = `Bearer ${result.data.access}`;
        return api(original);
      } catch {
        localStorage.removeItem('theadal.access');
        localStorage.removeItem('theadal.refresh');
      }
    }
    return Promise.reject(error);
  },
);

export function errorMessage(error) {
  if (!error?.response && (error?.code === 'ERR_NETWORK' || error?.message === 'Network Error')) {
    return 'Cannot reach the Django API. Start the backend at http://127.0.0.1:8000 and check its database connection.';
  }
  const data = error?.response?.data;
  if (typeof data?.detail === 'string' && /^JSearch\b/i.test(data.detail)) {
    return 'Live job listings are temporarily unavailable. Please try again later.';
  }
  if (typeof data === 'string') {
    if (/<(?:!doctype|html|head|body)\b/i.test(data)) {
      return 'The server returned an unexpected error. Check the Django terminal for details and try again.';
    }
    return data;
  }
  if (data?.detail) return data.detail;
  if (data && typeof data === 'object') {
    const first = Object.values(data).flat()[0];
    if (first) return String(first);
  }
  return error?.message || 'Something went wrong. Please try again.';
}

export const unwrap = (response) => response.data?.results ?? response.data;
