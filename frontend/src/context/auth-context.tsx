"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode
} from "react";

import { useConnection } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";

export type Session = {
  id: string;
  wallet: string;
  token: string;
  expiresAt: number;
  commercialAllowed: boolean;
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
  const queryClient = useQueryClient();
  const previousSession = useRef<string>(undefined);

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

  useEffect(() => {
    if (previousSession.current && previousSession.current !== session?.id) {
      const old = previousSession.current;
      queryClient.removeQueries({
        predicate: ({ queryKey }) => ["orders", "evidence", "seller-products", "agent-purchases"].includes(String(queryKey[0]))
          && queryKey.includes(old),
      });
    }
    previousSession.current = session?.id;
  }, [session?.id, queryClient]);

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
