import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('theadal.access')));

  useEffect(() => {
    if (!localStorage.getItem('theadal.access')) return;
    api.get('/account/me/')
      .then(({ data }) => setUser(data.user))
      .catch(() => {
        localStorage.removeItem('theadal.access');
        localStorage.removeItem('theadal.refresh');
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email, password, accountType = 'job_seeker') => {
    const { data } = await api.post('/auth/login/', { email, password });
    if (data.user?.account_type !== accountType) {
      throw new Error(accountType === 'employer' ? 'This is the recruiter sign-in. Use the job seeker sign-in for this account.' : 'This is a recruiter account. Sign in through the employer portal.');
    }
    localStorage.setItem('theadal.access', data.access);
    localStorage.setItem('theadal.refresh', data.refresh);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    const refresh = localStorage.getItem('theadal.refresh');
    try { if (refresh) await api.post('/auth/logout/', { refresh }); } catch { /* Local sign-out still completes. */ }
    localStorage.removeItem('theadal.access');
    localStorage.removeItem('theadal.refresh');
    setUser(null);
  };

  const value = useMemo(() => ({ user, loading, login, logout, setUser }), [user, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
