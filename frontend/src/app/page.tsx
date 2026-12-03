"use client";

import Link from "next/link";

import WalletProfile from "@/components/wallet/wallet-profile";

import WalletAuth from "@/components/wallet/wallet-auth";

import WalletConnect from "@/components/wallet/wallet-connect";

import { useEffect, useState } from "react";
import {
  ShieldCheck, Wallet, ShoppingBag,
  LockKeyhole, BrainCircuit, Truck,
  LayoutDashboard, ArrowUpRight,
  RefreshCw, CheckCircle2, Activity
} from "lucide-react";

type Stats = {
  total_users: number;
  total_orders: number;
  total_locked_raw: string;
  solvent: boolean;
};

export default function Home() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    setError(false);

    try {
      const res = await fetch("/api/backend/orders/stats", {
        cache: "no-store"
      });

      if (!res.ok) throw new Error("API unavailable");

      setStats(await res.json());
    } catch {
      setError(true);
      setStats(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/backend/orders/stats", {
      cache: "no-store",
      signal: controller.signal
    })
      .then(res => {
        if (!res.ok) throw new Error("API unavailable");
        return res.json();
      })
      .then(data => {
        if (!controller.signal.aborted) {
          setStats(data);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setStats(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, []);

  const metrics = [
    {
      label: "Total escrow locked",
      value: stats
        ? `${BigInt(stats.total_locked_raw) / 1000000n}.${(BigInt(stats.total_locked_raw) % 1000000n).toString().padStart(6, "0")} tUSD8`
        : "—",
      icon: LockKeyhole
    },
    {
      label: "On-chain orders",
      value: stats?.total_orders ?? "—",
      icon: ShoppingBag
    },
    {
      label: "Registered users",
      value: stats?.total_users ?? "—",
      icon: Wallet
    },
    {
      label: "Protocol solvency",
      value: stats ? (stats.solvent ? "Solvent" : "Warning") : "—",
      icon: ShieldCheck
    }
  ];

  return (
    <div className="min-h-screen bg-[#080d19] text-slate-100">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-slate-800 bg-[#0e1626] p-6 lg:block">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-9 w-9 text-cyan-400" />
          <div>
            <h1 className="text-xl font-bold">TrustPay</h1>
            <p className="text-xs text-slate-500">QDAY COMMERCE</p>
          </div>
        </div>

        <p className="mb-4 mt-12 text-xs tracking-widest text-slate-500">
          WORKSPACE
        </p>

        <div className="space-y-2">
          <div className="flex items-center gap-3 rounded-xl bg-cyan-500/10 p-3 text-cyan-400">
            <LayoutDashboard size={19} />
            Overview
          </div>

          {[
            { name: "Marketplace", icon: ShoppingBag },
            { name: "My orders", icon: LockKeyhole },
            { name: "Seller center", icon: Wallet },
            { name: "Delivery", icon: Truck },
            { name: "AI Arbitration", icon: BrainCircuit }
          ].map(item => (
            <div key={item.name}
              className="flex items-center gap-3 rounded-xl p-3 text-slate-500">
              <item.icon size={19} />
              {item.name}
            </div>
          ))}
        </div>

        <div className="absolute bottom-8 text-xs text-slate-500">
          QDay Testnet · Chain 44005
        </div>
      </aside>

      <main className="p-6 lg:ml-64 lg:p-10">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-cyan-400">SECURE COMMERCE PROTOCOL</p>
            <h2 className="mt-2 text-3xl font-bold">
              Commerce overview
            </h2>
            <p className="mt-2 text-slate-400">
              Protected payments. Verified delivery. Intelligent disputes.
            </p>
          </div>

          <WalletConnect />
          <WalletAuth />
          <button onClick={refresh} disabled={loading}
            className="flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-3 hover:bg-slate-800 disabled:opacity-50">
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </header>

        {error && (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">
            Backend unavailable. Check port 8000.
          </div>
        )}

        <section className="mt-8 rounded-2xl border border-cyan-500/20 bg-gradient-to-r from-cyan-950/60 to-slate-900 p-8">
          <div className="flex items-center gap-2 text-sm text-cyan-400">
            <Activity size={16} />
            {stats ? "LIVE PROTOCOL DATA" : "AWAITING PROTOCOL DATA"}
          </div>
          <h3 className="mt-4 text-3xl font-bold">
            Commerce built on trust.
          </h3>
          <p className="mt-3 max-w-xl text-slate-400">
            Secure your transactions with smart contract escrow,
            seller collateral and AI-assisted evidence analysis.
          </p>
          <div className="mt-5 flex items-center gap-2 text-sm text-cyan-300">
            QDay Testnet <ArrowUpRight size={15} />
          </div>
        </section>

        <WalletProfile />
        <Link
          href="/ai"
          className="mt-6 mr-4 inline-flex rounded-xl bg-violet-600 px-6 py-3 font-bold text-white"
        >
          AI Security Center
        </Link>

        <Link
          href="/delivery"
          className="mt-6 mr-4 inline-flex rounded-xl bg-emerald-600 px-6 py-3 font-bold text-white"
        >
          Delivery Verification
        </Link>

        <a
          href="/marketplace"
          className="mt-6 inline-flex rounded-xl bg-cyan-500 px-6 py-3 font-bold text-slate-950"
        >
          Open Marketplace
        </a>


        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map(item => (
            <div key={item.label}
              className="rounded-2xl border border-slate-800 bg-[#101a2c] p-5">
              <item.icon className="mb-4 text-cyan-400" size={23} />
              <p className="text-sm text-slate-400">{item.label}</p>
              <p className="mt-2 break-words text-2xl font-bold">{item.value}</p>
            </div>
          ))}
        </section>

        <section className="mt-6 rounded-2xl border border-slate-800 bg-[#101a2c] p-6">
          <h3 className="text-lg font-semibold">Escrow lifecycle</h3>
          <p className="mt-1 text-sm text-slate-500">Standard successful payment flow</p>

          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-5">
            {["Created", "Accepted", "Shipped", "Delivered", "Settled"].map((step, i) => (
              <div key={step} className="rounded-xl bg-slate-800/60 p-4">
                <span className="text-xs text-cyan-400">STEP 0{i + 1}</span>
                <p className="mt-2 font-medium">{step}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-6">
          <h3 className="mb-4 text-xl font-semibold">AI Intelligence Center</h3>

          <div className="grid gap-4 md:grid-cols-3">
            {[
              ["Fraud detection", "Isolation Forest + security rules"],
              ["Dispute reasoning", "Gemini evidence analysis"],
              ["Visual verification", "Multimodal product comparison"]
            ].map(([name, description]) => (
              <div key={name}
                className="rounded-2xl border border-slate-800 bg-[#101a2c] p-6">
                <BrainCircuit className="mb-4 text-violet-400" size={27} />
                <h4 className="font-semibold">{name}</h4>
                <p className="mt-2 text-sm text-slate-400">{description}</p>
                <p className="mt-5 flex items-center gap-2 text-xs text-slate-400">
                  <CheckCircle2 size={14} />
                  Advisory module
                </p>
              </div>
            ))}
          </div>
        </section>

        <footer className="mt-10 border-t border-slate-800 pt-5 text-xs text-slate-500">
          QDay TrustPay · Testnet prototype · AI cannot authorize fund transfers.
        </footer>
      </main>
    </div>
  );
}
