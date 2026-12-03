"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { Brain, ShieldCheck, ScanEye, Scale } from "lucide-react";

import { useAuth } from "@/context/auth-context";
import WalletAuth from "@/components/wallet/wallet-auth";
import WalletConnect from "@/components/wallet/wallet-connect";

export default function AISecurity() {
  const { session } = useAuth();

  const [orderId, setOrderId] = useState("2");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const [product, setProduct] = useState("Wireless Headphones");
  const [buyerClaim, setBuyerClaim] = useState("");
  const [sellerClaim, setSellerClaim] = useState("");

  const [expected, setExpected] = useState<File | null>(null);
  const [received, setReceived] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);

  const lock = useRef(false);

  async function analyze(
    endpoint: string,
    data: object | FormData
  ) {
    if (!session || lock.current) return;

    if (Date.now() >= session.expiresAt) {
      setError("Session expired. Sign in again.");
      return;
    }

    if (!/^[1-9][0-9]{0,77}$/.test(orderId)) {
      setError("Invalid order ID");
      return;
    }

    lock.current = true;
    setBusy(true);
    setError("");
    setResult("");

    try {
      const multipart = data instanceof FormData;

      const headers: Record<string, string> = {
        Authorization: `Bearer ${session.token}`
      };

      if (!multipart) {
        headers["Content-Type"] = "application/json";
      }

      const response = await fetch(
        `/api/backend/ai/orders/${orderId}/${endpoint}`,
        {
          method: "POST",
          headers,
          body: multipart ? data : JSON.stringify(data),
          cache: "no-store"
        }
      );

      const payload = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof payload.detail === "string"
            ? payload.detail
            : `Request failed (${response.status})`
        );
      }

      setResult(JSON.stringify(payload, null, 2));

    } catch (err) {
      setError(
        err instanceof Error ? err.message : "AI request failed"
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function compareImages() {
    if (!expected || !received || !consent) return;

    const maxSize = 5 * 1024 * 1024;

    if (expected.size > maxSize || received.size > maxSize) {
      setError("Maximum image size is 5 MB");
      return;
    }

    const form = new FormData();
    form.append("expected", expected);
    form.append("received", received);

    void analyze("compare-images", form);
  }

  const panel =
    "rounded-2xl border border-slate-800 bg-[#101a2c] p-6";

  const input =
    "mt-3 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white";

  const button =
    "mt-5 w-full rounded-xl bg-cyan-500 p-3 font-bold text-slate-950 disabled:opacity-40";

  return (
    <main className="min-h-screen bg-[#080d19] p-8 text-slate-100">

      <header className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/" className="text-cyan-400">
          Back to dashboard
        </Link>

        <div className="flex items-center gap-3">
          <WalletConnect />
          <WalletAuth />
        </div>
      </header>

      <div className="mt-10">
        <Brain size={42} className="text-violet-400" />

        <h1 className="mt-4 text-3xl font-bold">
          AI Security Center
        </h1>

        <p className="mt-2 text-slate-400">
          Intelligent transaction and evidence analysis.
        </p>
      </div>

      <div className="mt-6 rounded-xl border border-emerald-800 bg-emerald-500/10 p-4 text-emerald-300">
        Advisory only. AI cannot authorize payments,
        resolve disputes or move escrow funds.
      </div>

      <label className="mt-6 block max-w-xs">
        Order ID
        <input
          className={input}
          value={orderId}
          disabled={busy}
          onChange={e => {
            setOrderId(e.target.value);
            setResult("");
          }}
        />
      </label>

      {!session && (
        <p className="mt-5 text-amber-400">
          Sign in with your wallet to access AI services.
        </p>
      )}

      <div className="mt-8 grid gap-5 xl:grid-cols-3">

        <section className={panel}>
          <ShieldCheck size={32} className="text-cyan-400" />

          <h2 className="mt-4 text-xl font-bold">
            Transaction Risk
          </h2>

          <p className="mt-3 text-sm text-slate-400">
            Isolation Forest and rule-based anomaly detection.
            Historical inputs below are simulated demo data.
          </p>

          <button
            className={button}
            disabled={!session || busy}
            onClick={() => analyze("risk", {
              account_age_days: 180,
              previous_orders: 20,
              dispute_rate: 0.02,
              cancellation_rate: 0.03,
              orders_last_24h: 1
            })}
          >
            Analyze Normal Scenario
          </button>

          <button
            className={button}
            disabled={!session || busy}
            onClick={() => analyze("risk", {
              account_age_days: 1,
              previous_orders: 0,
              dispute_rate: 0.8,
              cancellation_rate: 0.7,
              orders_last_24h: 40
            })}
          >
            Analyze Suspicious Scenario
          </button>
        </section>

        <section className={panel}>
          <Scale size={32} className="text-violet-400" />

          <h2 className="mt-4 text-xl font-bold">
            AI Dispute Analysis
          </h2>

          <input
            className={input}
            value={product}
            maxLength={200}
            onChange={e => setProduct(e.target.value)}
            placeholder="Product"
          />

          <textarea
            className={input}
            value={buyerClaim}
            maxLength={2000}
            onChange={e => setBuyerClaim(e.target.value)}
            placeholder="Buyer claim (unverified)"
          />

          <textarea
            className={input}
            value={sellerClaim}
            maxLength={2000}
            onChange={e => setSellerClaim(e.target.value)}
            placeholder="Seller claim (unverified)"
          />

          <button
            className={button}
            disabled={!session || busy || !consent || !product.trim() ||
              !buyerClaim.trim() || !sellerClaim.trim()}
            onClick={() => analyze("dispute", {
              product,
              buyer_claim: buyerClaim,
              seller_claim: sellerClaim,
              package_weight_available: false,
              unboxing_video_available: false
            })}
          >
            Analyze Dispute Evidence
          </button>
        </section>

        <section className={panel}>
          <ScanEye size={32} className="text-emerald-400" />

          <h2 className="mt-4 text-xl font-bold">
            Product Verification
          </h2>

          <p className="mt-3 text-sm text-slate-400">
            Compare expected and received product images.
          </p>

          <label className="mt-4 block text-sm">
            Expected product
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className={input}
              onChange={e =>
                setExpected(e.target.files?.[0] ?? null)
              }
            />
          </label>

          <label className="mt-4 block text-sm">
            Received product
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className={input}
              onChange={e =>
                setReceived(e.target.files?.[0] ?? null)
              }
            />
          </label>

          <button
            className={button}
            disabled={!session || busy || !expected || !received || !consent}
            onClick={compareImages}
          >
            Compare Product Images
          </button>
        </section>

      </div>

      <label className="mt-6 flex items-start gap-3 text-sm text-slate-300">
        <input
          type="checkbox"
          checked={consent}
          onChange={e => setConsent(e.target.checked)}
        />
        I authorize sending the submitted claims and images
        to Gemini for analysis. Use demo evidence without
        personal or confidential information.
      </label>

      {busy && (
        <p className="mt-6 animate-pulse text-cyan-400">
          AI analysis in progress...
        </p>
      )}

      {error && (
        <p className="mt-6 text-red-400">{error}</p>
      )}

      {result && session && (
        <section
          key={session.wallet}
          className={`${panel} mt-6`}
        >
          <h2 className="text-xl font-bold">
            AI Analysis Results
          </h2>

          <pre className="mt-4 whitespace-pre-wrap break-all rounded-xl bg-slate-950 p-5 text-sm text-cyan-200">
            {result}
          </pre>
        </section>
      )}

    </main>
  );
}
