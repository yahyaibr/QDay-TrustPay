"use client";

import Link from "next/link";
import { ImageOff } from "lucide-react";
import { useState } from "react";
import { describe, type EscrowEvent } from "@/lib/commerce";
import { explorer } from "@/components/shell";

export function Heading({ title, description }: { title: string; description: string }) {
  return <div className="section-heading"><h1>{title}</h1><p className="muted">{description}</p></div>;
}
export function QueryState({ pending, error, retry }: { pending: boolean; error: Error | null; retry: () => unknown }) {
  if (pending) return <div className="panel loading" role="status" aria-label="Loading" />;
  if (!error) return null;
  return <div className="panel row spread"><p role="alert" className="error">{describe(error)}</p><button className="button" onClick={retry}>Retry</button></div>;
}
export function Pager({ page, more, change }: { page: number; more: boolean; change: (page: number) => void }) {
  return <div className="row"><button className="button" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button><span className="muted">Page {page}</span><button className="button" disabled={!more} onClick={() => change(page + 1)}>Next</button></div>;
}
export function ProductImage({ source, name }: { source: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className="product-image grid place-items-center muted"><ImageOff aria-label="Image unavailable" /></div>;
  // Seller-controlled URLs are loaded by the browser without sending the app URL.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="product-image" src={source} alt={name} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}
export function EventList({ events, links = false }: { events: EscrowEvent[]; links?: boolean }) {
  if (!events.length) return <p className="muted">No indexed events yet.</p>;
  return <ol className="list">{events.map((event) => <li key={`${event.tx_hash}:${event.log_index}`} className="row spread">
    <div><p>{event.event.replace(/^Order/, "Order ").replace(/^Dispute/, "Dispute ")}</p><p className="muted">Block {event.block}{links && <> · <Link className="text-link" href={`/orders/${event.order_id}`}>Order #{event.order_id}</Link></>}</p></div>
    <a className="text-link" href={`${explorer}/tx/${event.tx_hash}`} target="_blank" rel="noreferrer">View transaction</a>
  </li>)}</ol>;
}
