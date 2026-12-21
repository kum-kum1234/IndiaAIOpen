import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { AuthResponse, AuthUser } from "@krikbuzz/shared";
import { clearSession, getStoredUser, getToken, setSession } from "./session";

interface AuthCtx {
  user: AuthUser | null;
  token: string | null;
  login: (res: AuthResponse) => void;
  logout: () => void;
}

const Ctx = createContext<AuthCtx>({ user: null, token: null, login: () => {}, logout: () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser<AuthUser>());
  const [token, setToken] = useState<string | null>(() => getToken());

  const value = useMemo<AuthCtx>(
    () => ({
      user,
      token,
      login: (res) => {
        setSession(res.token, res.user);
        setToken(res.token);
        setUser(res.user);
      },
      logout: () => {
        clearSession();
        setToken(null);
        setUser(null);
      },
    }),
    [user, token]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  return useContext(Ctx);
}
