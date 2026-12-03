"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Heading, Pager, QueryState } from "@/components/commerce-ui";
import { OrderList } from "@/components/order-list";
import WalletProfile from "@/components/wallet/wallet-profile";
import { useAuth } from "@/context/auth-context";
import { api, describe, money, requireRawAmount, tokenValue, validateProductPage, type Product } from "@/lib/commerce";
import { assertWallet, useRole } from "@/lib/wallet-commerce";

export default function Seller() {
  const { session } = useAuth();
  const role = useRole("SELLER");
  return <div className="stack">
    <Heading title="Seller center" description="Manage listings, collateral, fulfillment and sales." />
    <section className="panel stack"><h2>Seller authorization</h2>
      <p className="muted">{role.data === true ? "Your wallet is authorized to sell." : role.isError ? "Registry unavailable." : "Connect your wallet and enable the seller role to manage listings."}</p>
      {role.isError && <button className="button" onClick={() => role.refetch()}>Retry seller authorization</button>}
      <WalletProfile />
    </section>
    {session?.commercialAllowed && role.data === true ? <Listings key={session.id} sessionId={session.id} token={session.token} wallet={session.wallet as `0x${string}`} /> :
      <section className="panel muted">{session && !session.commercialAllowed ? "Commercial access is suspended." : "An authorized seller wallet and sign-in are required to manage products."}</section>}
    <OrderList role="seller" title="Incoming orders and sales history" />
  </div>;
}

function Listings({ token, wallet, sessionId }: { token: string; sessionId: string; wallet: `0x${string}` }) {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Product | null>();
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ["seller-products", sessionId, page],
    queryFn: ({ signal }) => api<{ items: Product[]; more: boolean }>(`/commerce/seller/products?page=${page}`, token, { signal }).then(validateProductPage),
    retry: false,
  });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(data);
    setBusy(true);
    try {
      assertWallet(wallet);
      await api(`/commerce/seller/products${editing ? `/${editing.id}` : ""}`, token, {
        method: editing ? "PUT" : "POST", body: JSON.stringify({ ...fields, active: data.has("active") }),
      });
      await Promise.all(["catalog", "seller-products"].map((key) => cache.invalidateQueries({ queryKey: [key] })));
      setEditing(undefined);
      toast.success("Listing saved.");
    } catch (error) { toast.error(describe(error)); }
    finally { setBusy(false); }
  }

  return <section className="panel stack">
    <div className="row spread"><h2>Product listings</h2><button className="button primary" disabled={busy} onClick={() => setEditing(null)}>Create listing</button></div>
    <QueryState pending={list.isPending} error={list.error} retry={list.refetch} />
    {list.data && <>
      {!list.data.items.length && <p className="muted">No listings on this page.</p>}
      <ul className="list">{list.data.items.map((item) => <li className="row spread" key={item.id}>
        <div><h3 className="wrap">{item.name}</h3><p className="muted">{money(item.price_raw)} · {item.active ? "Active" : "Inactive"}</p></div>
        <button className="button" disabled={busy} onClick={() => setEditing(item)}>Edit listing</button>
      </li>)}</ul>
      <Pager page={page} more={list.data.more} change={setPage} />
    </>}
    {editing !== undefined && <form className="stack" key={editing?.id ?? "new"} onSubmit={save}>
      <h3>{editing ? "Edit listing" : "New listing"}</h3>
      <div className="two-col">
        <label className="field">Name<input name="name" defaultValue={editing?.name} required maxLength={160} /></label>
        <label className="field">Category<input name="category" defaultValue={editing?.category} required maxLength={60} /></label>
        <label className="field">Price in tUSD8<input name="price" type="number" min="0.000001" step="0.000001" defaultValue={editing ? tokenValue(requireRawAmount(editing.price_raw, "product price")) : undefined} required /></label>
        <label className="field">Seller collateral in tUSD8<input name="guarantee" type="number" min="0.000001" step="0.000001" defaultValue={editing ? tokenValue(requireRawAmount(editing.guarantee_raw, "product collateral")) : undefined} required /></label>
      </div>
      <label className="field">HTTPS product image URL<input name="image_url" type="url" defaultValue={editing?.image_url} required maxLength={2048} /></label>
      <label className="field">Description<textarea name="description" defaultValue={editing?.description} required maxLength={4000} /></label>
      <label className="row"><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} />Visible in the marketplace</label>
      <div className="row"><button className="button primary" disabled={busy}>Save listing</button><button type="button" className="button" disabled={busy} onClick={() => setEditing(undefined)}>Close editor</button></div>
    </form>}
  </section>;
}
