import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";

interface LoginModalCtx {
  open: boolean;
  openLogin: () => void;
  closeLogin: () => void;
}

const LoginModalContext = createContext<LoginModalCtx | null>(null);

export function LoginModalProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const open =
    status === "signedOut" && new URLSearchParams(search).get("login") === "1";
  const setOpen = useCallback(
    (show: boolean) => {
      const params = new URLSearchParams(search);
      if (show) params.set("login", "1");
      else {
        params.delete("login");
        if (pathname === "/") params.delete("next");
      }
      void navigate({ pathname, search: params.toString(), hash });
    },
    [pathname, search, hash, navigate],
  );
  const openLogin = useCallback(() => setOpen(true), [setOpen]);
  const closeLogin = useCallback(() => setOpen(false), [setOpen]);

  return (
    <LoginModalContext.Provider value={{ open, openLogin, closeLogin }}>
      {children}
    </LoginModalContext.Provider>
  );
}

export function useLoginModal(): LoginModalCtx {
  const ctx = useContext(LoginModalContext);
  if (!ctx)
    throw new Error("useLoginModal must be used within LoginModalProvider");
  return ctx;
}
