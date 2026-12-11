import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiRequest, clearCsrfToken } from "../services/api.js";

const AuthContext = createContext(null);
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes inactivity auto-logout

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [firebaseAdminReady, setFirebaseAdminReady] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest("/api/auth/me");
      setUser(data.user);
      setFirebaseAdminReady(Boolean(data.firebase_admin_ready));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (identifier, password) => {
    const data = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    });
    setUser(data.user);
    await refreshUser();
    return data.user;
  };

  const logout = useCallback(async () => {
    await apiRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
    clearCsrfToken();
    setUser(null);
  }, []);

  // Automatically log out after 15 minutes with no user movement/activity
  useEffect(() => {
    if (!user) return undefined;

    let idleTimer = null;
    const resetTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        logout();
      }, IDLE_TIMEOUT_MS);
    };

    const handleSessionExpired = () => {
      clearCsrfToken();
      setUser(null);
    };

    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"];
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }));
    window.addEventListener("apm:session-expired", handleSessionExpired);
    resetTimer();

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
      window.removeEventListener("apm:session-expired", handleSessionExpired);
    };
  }, [user, logout]);

  return (
    <AuthContext.Provider
      value={{ user, setUser, firebaseAdminReady, loading, refreshUser, login, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
