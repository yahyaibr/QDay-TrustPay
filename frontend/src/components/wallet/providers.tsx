"use client";

import { AuthProvider } from "@/context/auth-context";

import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import {
  QueryClient,
  QueryClientProvider
} from "@tanstack/react-query";

import { config } from "@/config/wagmi";

export default function Providers({
  children
}: {
  children: ReactNode
}) {
  const [queryClient] = useState(
    () => new QueryClient()
  );

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
