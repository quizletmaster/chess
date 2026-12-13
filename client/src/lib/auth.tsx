import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type SelfUser } from './api';

type AuthContextValue = {
  user: SelfUser | null;
  /** True until we know whether the visitor is logged in. */
  loading: boolean;
  setUser: (user: SelfUser | null) => void;
  logout: () => Promise<void>;
  /** Re-reads the user (e.g. after a rated game changes the rating). */
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SelfUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    const res = await api.me().catch(() => null);
    if (res) setUser(res.user);
  }, []);

  const value = useMemo(() => ({ user, loading, setUser, logout, refresh }), [user, loading, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
