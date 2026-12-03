"use client";

import { useState, type FormEvent } from "react";
import { api, describe, type Evidence, type Order } from "@/lib/commerce";

type Advisory = { result: unknown };

export default function OrderAI({ order, evidence, token, wallet }: { order: Order; evidence: Evidence[]; token: string; wallet: string }) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Advisory>();
  const prefix = `/ai/orders/${order.order_id}`;
  async function request(action: string, body: string | FormData, external = false) {
    if (busy || (external && !consent)) return;
    setBusy(action);
    setError("");
    setResult(undefined);
    try {
      setResult(await api<Advisory>(`${prefix}/${action}`, token, {
        method: "POST", body, headers: external ? { "X-Evidence-Consent": "true" } : undefined,
      }));
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy("");
    }
  }
  const claim = evidence.filter((item) => item.kind === "claim" && item.wallet.toLowerCase() === wallet.toLowerCase()).map((item) => item.text).join("\n").slice(0, 2000);
  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const files = new FormData(event.currentTarget);
    if (["expected", "received"].some((key) => {
      const file = files.get(key);
      return !(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024
        || !["image/png", "image/jpeg", "image/webp"].includes(file.type);
    })) {
      setError("Choose two PNG, JPEG or WebP images up to 5 MB each.");
      return;
    }
    void request("compare-images", files, true);
  }
  return <section className="panel stack">
    <h2>AI advisory tools</h2>
    <p className="muted">Claims are unverified. The risk model was trained on synthetic data. Registry and indexed order history take priority. Inputs supplied here are unverified and used when verified values are unavailable. An authorized human signs every settlement.</p>
    <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      const values = Object.fromEntries(Array.from(new FormData(event.currentTarget), ([key, value]) => [key, Number(value)]));
      void request("risk", JSON.stringify(values));
    }}>
      <div className="grid-cards">{[
        ["account_age_days", "Account age in days", 1000000, 1], ["previous_orders", "Previous orders", 1000000, 1],
        ["dispute_rate", "Dispute rate (0–1)", 1, 0.01], ["cancellation_rate", "Cancellation rate (0–1)", 1, 0.01],
        ["orders_last_24h", "Orders in past 24 hours", 1000000, 1],
      ].map(([key, label, max, step]) => <label className="field" key={key}>{label}<input type="number" name={String(key)} required min={0} max={max} step={step} /></label>)}</div>
      <button className="button" disabled={!!busy}>Assess transaction risk</button>
    </form>
    <label className="row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />I consent to sending selected evidence to Google Gemini.</label>
    <p className="muted">Claim analysis sends only claims you submitted for this order.</p>
    <button className="button" disabled={!consent || !!busy || !claim} onClick={() => request("dispute", JSON.stringify({
      product: (order.product?.name ?? "On-chain product").slice(0, 200),
      buyer_claim: wallet.toLowerCase() === order.buyer.toLowerCase() ? claim : "",
      seller_claim: wallet.toLowerCase() === order.seller.toLowerCase() ? claim : "",
    }), true)}>Analyze claims and identify missing evidence</button>
    <form className="stack" onSubmit={compare}>
      <div className="two-col">
        <label className="field">Expected product image<input name="expected" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
        <label className="field">Received product image<input name="received" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
      </div>
      <button disabled={!consent || !!busy} className="button">Compare images with Gemini</button>
    </form>
    {busy && <p role="status" className="muted">Waiting for advisory analysis…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {result && <pre className="muted whitespace-pre-wrap wrap">{JSON.stringify(result.result, null, 2)}</pre>}
  </section>;
}
