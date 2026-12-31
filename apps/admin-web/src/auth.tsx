import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { auth, cloudbaseReady } from "./cloudbase";

export type AuthSession = {
  access_token?: string;
  user?: { uid?: string; username?: string; email?: string };
};

type AuthContextValue = {
  ready: boolean;
  loading: boolean;
  session: AuthSession | null;
  signIn: (username: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function asSession(value: unknown): AuthSession | null {
  if (!value || typeof value !== "object") return null;
  return value as AuthSession;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const ready = cloudbaseReady();

  useEffect(() => {
    if (!ready) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const { data: listener } = auth.onAuthStateChange((_event: string, next: unknown) => {
      if (!cancelled) setSession(asSession(next));
    });
    void auth.getSession().then((res) => {
      if (cancelled) return;
      if (res.error) setSession(null);
      else setSession(asSession(res.data?.session));
      setLoading(false);
    });
    return () => {
      cancelled = true;
      listener?.subscription?.unsubscribe?.();
    };
  }, [ready]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      loading,
      session,
      signIn: async (username, password) => {
        const { data, error } = await auth.signInWithPassword({ username, password });
        if (error) return error.message || "登录失败";
        setSession(asSession(data?.session) ?? asSession(data));
        return null;
      },
      signOut: async () => {
        await auth.signOut();
        setSession(null);
      },
    }),
    [loading, ready, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("AuthProvider missing");
  return ctx;
}

export function sessionAccessToken(session: AuthSession | null): string | null {
  if (!session) return null;
  if (typeof session.access_token === "string" && session.access_token) return session.access_token;
  const rec = session as Record<string, unknown>;
  if (typeof rec.accessToken === "string" && rec.accessToken) return rec.accessToken;
  return null;
}
