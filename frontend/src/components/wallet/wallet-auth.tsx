"use client";

import { useState } from "react";
import {
  useConnection,
  useSignMessage
} from "wagmi";

import { ShieldCheck, LogIn, LogOut } from "lucide-react";

import { assertWallet } from "@/lib/wallet-commerce";
import { useAuth } from "@/context/auth-context";

async function request(path: string, options: RequestInit) {
  const response = await fetch(
    `/api/backend/auth/${path}`,
    {
      ...options,
      cache: "no-store"
    }
  );

  if (!response.ok) {
    throw new Error(`Authentication failed (${response.status})`);
  }

  return response.json();
}

export default function WalletAuth() {
  const { address, chainId, isConnected } = useConnection();

  if (!isConnected || !address || chainId !== 44005) {
    return null;
  }

  return <AuthSession key={address} address={address} />;
}

function AuthSession({ address }: { address: `0x${string}` }) {
  const signMessage = useSignMessage();

  const { session, setSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function login() {
    setBusy(true);
    setError("");
    setSession(null);

    try {
      const challenge = await request("challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: address })
      });

      if (
        challenge.wallet.toLowerCase() !== address.toLowerCase() ||
        !String(challenge.message).split("\n").includes(`Domain: ${window.location.host}`)
      ) {
        throw new Error("Sign-in challenge does not match this wallet or site.");
      }

      assertWallet(address);
      const signature = await signMessage.mutateAsync({
        account: address,
        message: challenge.message
      });

      assertWallet(address);
      const result = await request("verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wallet: address,
          nonce: challenge.nonce,
          signature
        })
      });

      const profile = await request("me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${result.access_token}`
        }
      });

      if (
        !profile.authenticated ||
        profile.wallet.toLowerCase() !== address.toLowerCase()
      ) {
        throw new Error("Invalid authenticated identity");
      }

      assertWallet(address);
      setSession({
        id: crypto.randomUUID(),
        wallet: address,
        token: result.access_token,
        commercialAllowed: profile.commercial_allowed === true,
        expiresAt: Date.now() + result.expires_in * 1000
      });

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Authentication failed"
      );
    } finally {
      setBusy(false);
    }
  }

  if (session) {
    return (
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          <ShieldCheck size={18} />
          Authenticated
        </span>

        <button
          onClick={() => setSession(null)}
          className="rounded-xl border border-slate-700 p-3"
          title="Sign out"
        >
          <LogOut size={18} />
        </button>
      </div>
    );
  }

  return (
    <div>
      <button
        onClick={login}
        disabled={busy}
        className="flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
      >
        <LogIn size={18} />
        {busy ? "Authenticating..." : "Sign in with wallet"}
      </button>

      {error && (
        <p className="mt-2 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
