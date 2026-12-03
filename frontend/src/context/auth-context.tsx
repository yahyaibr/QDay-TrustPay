"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode
} from "react";

import { useConnection } from "wagmi";

export type Session = {
  wallet: string;
  token: string;
  expiresAt: number;
};

type AuthContextType = {
  session: Session | null;
  setSession: (session: Session | null) => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({
  children
}: {
  children: ReactNode;
}) {
  const { address, chainId, isConnected } = useConnection();

  const [storedSession, setSession] =
    useState<Session | null>(null);

  const session =
    storedSession &&
    isConnected &&
    chainId === 44005 &&
    address?.toLowerCase() ===
      storedSession.wallet.toLowerCase()
      ? storedSession
      : null;

  useEffect(() => {
    if (!storedSession) return;

    if (
      !isConnected ||
      chainId !== 44005 ||
      address?.toLowerCase() !==
        storedSession.wallet.toLowerCase()
    ) {
      const timer = window.setTimeout(
        () => setSession(null), 0
      );

      return () => window.clearTimeout(timer);
    }

    const remaining =
      storedSession.expiresAt - Date.now();

    const timer = window.setTimeout(
      () => setSession(null),
      Math.max(0, remaining)
    );

    return () => window.clearTimeout(timer);

  }, [storedSession, address, chainId, isConnected]);

  return (
    <AuthContext.Provider value={{ session, setSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("AuthProvider is missing");
  }

  return context;
}
