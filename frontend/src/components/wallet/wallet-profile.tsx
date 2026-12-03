"use client";

import { useState } from "react";
import {
  useConnection,
  useReadContract,
  useWriteContract,
  usePublicClient
} from "wagmi";

import {
  formatUnits,
  keccak256,
  toHex,
  zeroAddress
} from "viem";

import { REGISTRY, TUSD8 } from "@/config/contracts";
import { Wallet, ShieldCheck, UserPlus } from "lucide-react";

export default function WalletProfile() {
  const { address, chainId, isConnected } = useConnection();

  const enabled = !!address && isConnected && chainId === 44005;

  const publicClient = usePublicClient({ chainId: 44005 });
  const write = useWriteContract();

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const balance = useReadContract({
    ...TUSD8,
    functionName: "balanceOf",
    args: [address ?? zeroAddress],
    chainId: 44005,
    query: { enabled }
  });

  const profile = useReadContract({
    ...REGISTRY,
    functionName: "profiles",
    args: [address ?? zeroAddress],
    chainId: 44005,
    query: { enabled }
  });

  const seller = useReadContract({
    ...REGISTRY,
    functionName: "isAuthorized",
    args: [
      address ?? zeroAddress,
      keccak256(toHex("SELLER_ROLE"))
    ],
    chainId: 44005,
    query: { enabled }
  });

  const data = profile.data as
    [string, bigint, boolean] | undefined;

  const registered = !!data && data[1] > 0n;
  const active = !!data && data[2];
  const isSeller = seller.data === true;

  async function register(asSeller: boolean) {
    if (!enabled || !address || !publicClient || busy) return;

    setBusy(true);
    setMessage("");

    try {
      const metadataHash = keccak256(
        toHex(`TrustPay:${address.toLowerCase()}`)
      );

      const hash = await write.mutateAsync({
        ...REGISTRY,
        functionName: registered ? "enableSeller" : "register",
        args: registered ? [] : [metadataHash, asSeller],
        account: address,
        chainId: 44005
      });

      setMessage("Waiting for blockchain confirmation...");

      const receipt = await publicClient.waitForTransactionReceipt({
        hash
      });

      if (receipt.status !== "success") {
        throw new Error("Transaction reverted");
      }

      await Promise.all([
        profile.refetch(),
        seller.refetch(),
        balance.refetch()
      ]);

      setMessage("On-chain registration confirmed");

    } catch (err) {
      console.error("Identity transaction:", err);

      await Promise.allSettled([
        profile.refetch(),
        seller.refetch(),
        balance.refetch()
      ]);

      setMessage("Transaction failed. On-chain identity refreshed.");
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) return null;

  return (
    <section className="mt-6 grid gap-4 md:grid-cols-2">
      <div className="rounded-2xl border border-slate-800 bg-[#101a2c] p-6">
        <Wallet className="mb-4 text-cyan-400" />
        <p className="text-sm text-slate-400">Your tUSD8 balance</p>

        <p className="mt-2 text-3xl font-bold">
          {balance.data !== undefined
            ? formatUnits(balance.data, 6)
            : "Unavailable"} tUSD8
        </p>

        <button
          onClick={() => balance.refetch()}
          className="mt-4 text-sm text-cyan-400"
        >
          Refresh balance
        </button>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-[#101a2c] p-6">
        <ShieldCheck className="mb-4 text-emerald-400" />

        <h3 className="font-semibold">On-chain identity</h3>

        <p className="mt-2 text-sm text-slate-400">
          {profile.isPending
            ? "Loading identity..."
            : profile.isError
              ? "Identity unavailable"
              : !registered
                ? "Not registered"
                : !active
                  ? "Suspended"
                  : isSeller
                    ? "Active Buyer & Seller"
                    : "Active Buyer"}
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          {data && !registered && (
            <button
              disabled={busy}
              onClick={() => register(false)}
              className="flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50"
            >
              <UserPlus size={18} />
              Register as Buyer
            </button>
          )}

          {data && !seller.isError && !seller.isPending &&
            (!registered || (active && !isSeller)) && (
            <button
              disabled={busy}
              onClick={() => register(true)}
              className="rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white disabled:opacity-50"
            >
              Register as Seller
            </button>
          )}
        </div>

        {message && (
          <p className="mt-4 text-sm text-cyan-300">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
