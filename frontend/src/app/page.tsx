"use client";

import Link from "next/link";
import { ArrowUpRight, Boxes, CircleDollarSign, ShieldCheck, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { EventList, Heading, QueryState } from "@/components/commerce-ui";
import WalletProfile from "@/components/wallet/wallet-profile";
import { useOrderPage } from "@/components/order-list";
import { explorer } from "@/components/shell";
import { useAuth } from "@/context/auth-context";
import { api, money, validateEvents, validateStats, type EscrowEvent, type Stats } from "@/lib/commerce";

export default function Overview() {
  const { session } = useAuth();
  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api<Stats>("/orders/stats").then(validateStats), retry: false, refetchInterval: 30000 });
  const activity = useQuery({ queryKey: ["activity"], queryFn: () => api<EscrowEvent[]>("/commerce/activity").then(validateEvents), retry: false, refetchInterval: 30000 });
  const personal = useOrderPage("mine");
  const active = ["Created", "Accepted", "Shipped", "Delivered"];
  const values = stats.data && [
    [CircleDollarSign, "Escrow funds locked", money(stats.data.total_locked_raw)],
    [Boxes, "On-chain orders", stats.data.total_orders.toLocaleString()],
    [Users, "Registered users", stats.data.total_users.toLocaleString()],
    [ShieldCheck, "Protocol solvency", stats.data.solvent ? "Solvent" : "Underfunded"],
  ] as const;
  return <div className="stack">
    <div className="row spread"><Heading title="Overview" description="Track escrow activity and manage your commerce on QDay." />
      <Link className="button primary" href="/marketplace">Browse marketplace <ArrowUpRight size={16} /></Link></div>
    <section className="stack"><div className="row spread"><h2>Protocol overview</h2><a className="text-link" href={explorer} target="_blank" rel="noreferrer">QDay explorer</a></div>
      <QueryState pending={stats.isPending} error={stats.error} retry={stats.refetch} />
      {values && <div className="grid-cards">{values.map(([Icon, label, value]) => <div className="panel metric" key={label}><Icon size={20} className="text-cyan-300" /><span className="muted">{label}</span><strong>{value}</strong></div>)}</div>}
    </section>
    <div className="two-col">
      <section className="panel stack"><h2>Recent protocol activity</h2><QueryState pending={activity.isPending} error={activity.error} retry={activity.refetch} />
        {activity.data && <EventList events={activity.data} links />}</section>
      <section className="panel stack"><h2>Your wallet activity</h2>
        {!session ? <p className="muted">Connect and sign in to see your indexed order totals.</p> : <>
          <QueryState pending={personal.isPending} error={personal.error} retry={personal.refetch} />
          {personal.data?.indexed_through === null && <p className="muted">Waiting for the order index to start.</p>}
          {personal.data && personal.data.indexed_through !== null && <p className="muted">Wallet totals through block {personal.data.indexed_through.toLocaleString()}</p>}
          {personal.data && personal.data.indexed_through !== null && <div className="row">
            <span className="badge">Active {active.reduce((sum, label) => sum + (personal.data.counts[label] ?? 0), 0)}</span>
            <span className="badge">Completed {personal.data.counts.Completed ?? 0}</span>
            <span className="badge">Disputed {personal.data.counts.Disputed ?? 0}</span>
          </div>}
          {personal.data?.items.slice(0, 3).map((order) => <Link className="text-link" key={order.order_id} href={`/orders/${order.order_id}`}>#{order.order_id} · {order.product_name}</Link>)}
        </>}
        <div className="row"><Link className="button" href="/orders">My orders</Link><Link className="button" href="/seller">Seller center</Link></div>
      </section>
    </div>
    <section><h2>Wallet and identity</h2><WalletProfile /></section>
    <div className="two-col">
      <section className="panel stack"><h2>Escrow lifecycle</h2><ol className="list muted">{["Buyer locks the payment", "Seller posts collateral and ships", "Courier submits buyer-signed delivery proof", "Buyer releases payment or a dispute is reviewed"].map((step, index) => <li key={step}>{index + 1}. {step}</li>)}</ol></section>
      <section className="panel stack"><h2>AI-assisted review</h2><p className="muted">Isolation Forest provides risk signals. Gemini can review consented claims and compare images. Authorized people make settlement decisions on-chain.</p><Link className="text-link" href="/ai">Explore AI insights</Link></section>
    </div>
  </div>;
}
