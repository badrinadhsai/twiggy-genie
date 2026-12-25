import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, clearAuthToken, getAuthToken, setAuthToken } from "../services/api";

/**
 * Authentication + profile state backed by the Twiggy Genie API (M1).
 *
 * - The bearer token is persisted in localStorage and verified with
 *   GET /api/auth/me on first load.
 * - Signup, login, logout and profile updates call the backend; the server
 *   hashes passwords (scrypt) and stores only token hashes.
 * - No password or token hash is ever kept in React state.
 */
const AuthContext = createContext(null);

export const GUEST_PROFILE = {
  name: "Guest",
  email: "",
  city: "Bengaluru",
  address: "",
  diet: "nonveg",
  allergens: [],
  budget: 500,
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(GUEST_PROFILE);
  const [isAuthLoading, setIsAuthLoading] = useState(() => Boolean(getAuthToken()));

  useEffect(() => {
    if (!getAuthToken()) {
      setIsAuthLoading(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await api.me();
        if (cancelled) return;
        setUser(res.user);
        setProfile(res.profile);
      } catch (error) {
        if (error?.status === 401) clearAuthToken();
      } finally {
        if (!cancelled) setIsAuthLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applySession = useCallback((res) => {
    setAuthToken(res.token);
    setUser(res.user);
    setProfile(res.profile);
    return { user: res.user, profile: res.profile };
  }, []);

  /** Signs in with email + password. Throws ApiError on invalid credentials. */
  const signIn = useCallback(
    async ({ email, password }) => {
      const res = await api.login({ email, password });
      return applySession(res);
    },
    [applySession],
  );

  /** Creates a real account and stores the returned session token. */
  const signUp = useCallback(
    async (payload) => {
      const res = await api.signup(payload);
      return applySession(res);
    },
    [applySession],
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* the local session is cleared even if the server token already expired */
    }
    clearAuthToken();
    setUser(null);
    setProfile(GUEST_PROFILE);
  }, []);

  /** Persists profile changes through PUT /api/profile. Throws ApiError. */
  const updateProfile = useCallback(async (patch) => {
    const res = await api.updateProfile(patch);
    setProfile(res.profile);
    return res.profile;
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await api.getProfile();
    setProfile(res.profile);
    return res.profile;
  }, []);

  const value = useMemo(
    () => ({
      user,
      profile,
      isSignedIn: Boolean(user),
      isAuthLoading,
      signIn,
      signUp,
      signOut,
      updateProfile,
      refreshProfile,
    }),
    [user, profile, isAuthLoading, signIn, signUp, signOut, updateProfile, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside an AuthProvider");
  return context;
}
