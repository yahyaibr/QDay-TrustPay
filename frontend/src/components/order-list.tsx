"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/context/auth-context";
import { api, completedSalesVolume, money, validateOrderPage, type OrderPage } from "@/lib/commerce";
import { Pager, QueryState } from "@/components/commerce-ui";

export function useOrderPage(role: string, page = 1, status = "", q = "") {
  const { session } = useAuth();
  const params = new URLSearchParams({ role, page: String(page), status, q });
  return useQuery({
    queryKey: ["orders", session?.wallet, session?.id, role, page, status, q],
    queryFn: ({ signal }) => api<OrderPage>(`/commerce/orders?${params}`, session?.token, { signal }).then(validateOrderPage),
    enabled: !!session, retry: false, refetchInterval: 15000,
  });
}

export function OrderList({ role = "mine", title = "Order history" }: { role?: string; title?: string }) {
  const { session } = useAuth();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const query = useOrderPage(role, page, status, q);
  const sales = query.data ? completedSalesVolume(query.data, role) : null;
  return <section className="panel stack">
    <h2>{title}</h2>
    {!session ? <p className="muted">Connect and sign in with your wallet to view this workspace.</p> : <>
      <div className="filters">
        <label className="field">Search orders<input value={q} maxLength={78} placeholder="Order ID or product" onChange={(event) => { setQ(event.target.value); setPage(1); }} /></label>
        <label className="field">Status<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {(role === "arbitrator" || role === "disputes" ? ["Disputed", "Resolved"] : ["Active", "Completed", "Cancelled", "Disputed", "Resolved"]).map((value) => <option key={value}>{value}</option>)}
        </select></label>
      </div>
      <QueryState pending={query.isPending} error={query.error} retry={query.refetch} />
      {query.data && <>
        <p className="muted">{query.data.indexed_through === null ? "Order indexing has yet to start." : `Indexed through block ${query.data.indexed_through.toLocaleString()}`}</p>
        {sales !== null && <p>Completed sales volume {sales}</p>}
        {!!Object.keys(query.data.counts).length && <div className="row">{Object.entries(query.data.counts).map(([label, count]) => <span className="badge" key={label}>{label} {count}</span>)}</div>}
        {!query.data.items.length ? <p className="muted">No matching indexed orders.</p> : <ul className="list">{query.data.items.map((order) => <li className="row spread" key={order.order_id}>
          <Link className="text-link wrap" href={`/${role === "arbitrator" || role === "disputes" ? "dispute" : "orders"}/${order.order_id}`}>#{order.order_id} · {order.product_name}</Link>
          <div className="row"><span>{money(order.price_raw)}</span><span className="badge" data-status={order.status}>{order.status}</span></div>
        </li>)}</ul>}
        <Pager page={page} more={query.data.more} change={setPage} />
      </>}
    </>}
  </section>;
}
