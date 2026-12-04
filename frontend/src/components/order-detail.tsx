"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useConnection, useReadContract, useSignMessage, useSignTypedData } from "wagmi";
import { getAddress, hashTypedData, isAddress, recoverTypedDataAddress, zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { toast } from "sonner";
import { EventList, Heading, ProductImage, QueryState } from "@/components/commerce-ui";
import OrderAI from "@/components/order-ai";
import { useAuth } from "@/context/auth-context";
import { COMMERCE_ACCOUNT_ABI, COMMERCE_ACCOUNT_FACTORY, ESCROW } from "@/config/contracts";
import { resolveOrderRole, api, describe, money, parseTokenInput, requireRawAmount, validateOrder, type Evidence, type Order } from "@/lib/commerce";
import { deliveryData, parseProof } from "@/lib/delivery";
import { assertCommercialAccess, assertWallet, useCommerceTransaction, useRole } from "@/lib/wallet-commerce";

const openStatuses = ["Created", "Accepted", "Shipped", "Delivered"];
function displayEvidenceHash(hash: unknown) {
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) return "Unavailable";
  return hash === zeroHash ? "Pending" : hash;
}

const same = (left: string | undefined, right: string) => left?.toLowerCase() === right.toLowerCase();

export default function OrderDetail({ id, dispute = false }: { id: string; dispute?: boolean }) {
  const { session } = useAuth();
  const { address, chainId } = useConnection();
  const arb = useRole("ARBITRATOR");
  const sellerAuth = useRole("SELLER");
  const courierAuth = useRole("COURIER");
  const order = useQuery({
    queryKey: ["order", id], queryFn: ({ signal }) => api<Order>(`/commerce/orders/${id}`, undefined, { signal }).then(validateOrder),
    retry: false, refetchInterval: 12000,
  });
  const data = order.error ? undefined : order.data;
  const owned = useReadContract({
    ...COMMERCE_ACCOUNT_FACTORY, chainId: 44005, functionName: "accounts", args: [address ?? zeroAddress],
    query: { enabled: !!address && chainId === 44005 && COMMERCE_ACCOUNT_FACTORY.address !== zeroAddress },
  });
  const buyerAccount = typeof owned.data === "string" && isAddress(owned.data) && data
    && owned.data !== zeroAddress && same(owned.data, data.buyer) ? getAddress(owned.data) : undefined;
  const role = resolveOrderRole(
    address, chainId, data, buyerAccount, arb.data === true
  );
  const evidence = useQuery({
    queryKey: ["evidence", id, session?.wallet, session?.id],
    queryFn: ({ signal }) => api<Evidence[]>(`/commerce/orders/${id}/evidence`, session?.token, { signal }),
    enabled: !!session && !!role && (role !== "arbitrator" || ["Disputed", "Resolved"].includes(data?.status ?? "")),
    retry: false, refetchInterval: 15000,
  });

  return <div className="stack">
    <Link className="text-link" href={dispute ? "/dispute" : "/orders"}>{dispute ? "Back to disputes" : "Back to my orders"}</Link>
    <Heading title={`${dispute ? "Dispute" : "Order"} #${id}`} description="Escrow state and settlement come from the QDay contract." />
    <QueryState pending={order.isPending} error={order.error} retry={order.refetch} />
    {data && dispute && !["Disputed", "Resolved"].includes(data.status) && <div className="panel stack">
      <p>This order is currently {data.status.toLowerCase()}.</p>
      <Link className="text-link" href={`/orders/${id}`}>Open order details</Link>
    </div>}
    {data && (!dispute || ["Disputed", "Resolved"].includes(data.status)) && <>
      <div className="two-col">
        <section className="panel stack"><div className="row spread"><h2>{data.product?.name ?? "On-chain product"}</h2><span className="badge" data-status={data.status}>{data.status}</span></div>
          {data.product && <><ProductImage key={data.product.image_url} source={data.product.image_url} name={data.product.name} /><p className="wrap whitespace-pre-wrap">{data.product.description}</p></>}
          {!data.product && <p className="muted">No matching catalog snapshot is available for this order.</p>}
          <p className="muted wrap">Product hash {data.product_hash}</p>
        </section>
        <section className="panel stack"><h2>Escrow details</h2>
          <dl className="list">{[
            ["Order price", money(data.price_raw)], ["Seller collateral requirement", money(data.seller_guarantee_raw)],
            ["Currently locked", money(data.locked_amount_raw)], ["Buyer", data.buyer], ["Seller", data.seller], ["Courier", data.courier],
          ].map(([label, value]) => <div key={label}><dt className="muted">{label}</dt><dd className="wrap">{value}</dd></div>)}</dl>
          {data.status === "Completed" && <p>Seller payout {money(requireRawAmount(data.price_raw, "order price") + requireRawAmount(data.seller_guarantee_raw, "order collateral"))} including returned collateral.</p>}
          {data.status === "Cancelled" && <p>Buyer refund {money(data.price_raw)}. {data.events.some((event) => event.event === "OrderAccepted") ? `Seller refund ${money(data.seller_guarantee_raw)}.` : "Any posted collateral returns to the seller."}</p>}
          {data.status === "Resolved" && !data.events.some((event) => event.event === "OrderResolved") && <p className="muted">Awaiting the indexed settlement event for the payout breakdown.</p>}
          {data.events.filter((event) => event.event === "OrderResolved").map((event) => <p key={event.tx_hash}>Buyer allocation {money(event.details?.buyerAmount)} · Seller allocation {money(event.details?.sellerAmount)}</p>)}
        </section>
      </div>
      <Actions key={`${id}:${address}:${chainId}:${data.status}:${session?.id}`} order={data} buyerAccount={buyerAccount} role={role} authorized={role === "seller" ? sellerAuth.data === true : role === "courier" ? courierAuth.data === true : true} evidence={evidence.data ?? []} />
      <section className="panel stack"><h2>On-chain timeline</h2><EventList events={data.events} /></section>
      <section className="panel stack"><h2>Shipping, delivery and dispute evidence</h2>
        <p className="muted wrap">Shipping hash {displayEvidenceHash(data.shipping_hash)}</p>
        <p className="muted wrap">Delivery hash {displayEvidenceHash(data.delivery_hash)}</p>
        {!session || !role ? <p className="muted">Order participants and eligible arbitrators can sign in to view evidence.</p> : evidence.isEnabled && <>
          <QueryState pending={evidence.isPending} error={evidence.error} retry={evidence.refetch} />
          {evidence.data && !evidence.data.length && <p className="muted">No evidence shared yet.</p>}
          <ul className="list">{evidence.data?.map((item) => <li key={item.id}><p className="muted wrap">{item.kind} · {item.wallet}</p><p className="whitespace-pre-wrap wrap">{item.text}</p><p className="muted wrap">{item.digest}</p></li>)}</ul>
        </>}
      </section>
      {session && (role === "buyer" || role === "seller") && ["Disputed", "Resolved"].includes(data.status) &&
        <OrderAI key={session.id} order={data} evidence={evidence.data ?? []} token={session.token} wallet={session.wallet} />}
    </>}
  </div>;
}

function Actions({ order, buyerAccount, role, authorized, evidence }: { order: Order; buyerAccount?: Address; role: string | undefined; authorized: boolean; evidence: Evidence[] }) {
  const { session } = useAuth();
  const cache = useQueryClient();
  const transaction = useCommerceTransaction();
  const sign = useSignTypedData();
  const signMessage = useSignMessage();
  const [now, setNow] = useState(0);
  const [proof, setProof] = useState("");
  const [hashes, setHashes] = useState<Partial<Record<string, Hex>>>({});
  const [showClaim, setShowClaim] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settle, setSettle] = useState(false);
  const [amount, setAmount] = useState("");
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    const initial = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, []);
  // The order query validates the ID and all contract amounts before rendering actions.
  const id = BigInt(order.order_id);
  const buyerAmount = parseTokenInput(amount);
  const lockedAmount = requireRawAmount(order.locked_amount_raw, "locked amount");
  const { status } = order;
  const open = openStatuses.includes(status);
  const before = now > 0 && now < order.deadline;
  const expired = now >= order.deadline;
  const remaining = Math.max(0, order.deadline - now);
  const [buyer, seller, courier] = ["buyer", "seller", "courier"].map((value) => role === value);
  const kind = showClaim ? "claim" : seller && status === "Accepted" ? "shipping" : (buyer || courier) && status === "Shipped" ? "delivery" : "claim";
  const canDispute = (buyer || seller) && (status === "Shipped" || (status === "Delivered" && before));
  const canAdd = !!session && (kind === "shipping" || kind === "delivery" || canDispute || ((buyer || seller) && status === "Disputed"));
  const evidenceHash = (type: string) => hashes[type] ?? evidence.find((item) => item.kind === type && same(item.wallet, session?.wallet ?? ""))?.digest;
  const currentHash = evidenceHash(kind);
  const ownEvidence = evidence.filter((item) => item.kind === kind && same(item.wallet, session?.wallet ?? ""));
  const disabled = transaction.busy || saving;
  const refresh = async () => {
    await Promise.all(["order", "orders", "evidence", "stats", "activity"].map((key) => cache.invalidateQueries({ queryKey: [key] })));
  };
  function send(name: string, args: unknown[] = [], payment = 0n) {
    return transaction.run(async ({ account, submit, fund }) => {
      if (["acceptOrder", "markShipped", "resolveDispute"].includes(name)) {
        await assertCommercialAccess(session?.token, account);
      }
      if (payment) await fund(payment);
      const target = buyerAccount && ["cancelOrder", "acceptDelivery", "openDispute"].includes(name)
        ? { address: buyerAccount, abi: COMMERCE_ACCOUNT_ABI } : ESCROW;
      await submit(target, name, [id, ...args]);
      await refresh();
    });
  }
  async function signProof() {
    const currentHash = evidenceHash("delivery");
    if (!currentHash) return;
    await transaction.run(async ({ account, client }) => {
      const block = await client.getBlock();
      const live = await api<Order>(`/commerce/orders/${id}`).then(validateOrder);
      const expiry = [BigInt(live.deadline), block.timestamp + 3600n].reduce((a, b) => a < b ? a : b);
      if (expiry <= block.timestamp || live.status !== "Shipped" || !same(buyerAccount ?? account, live.buyer)) throw new Error("A current shipped order and its buyer wallet are required.");
      const typed = deliveryData(live, currentHash, expiry);
      const digest = await client.readContract({ ...ESCROW, functionName: "deliveryDigest", args: [id, live.buyer, live.courier, currentHash, expiry] });
      if (digest !== hashTypedData(typed)) throw new Error("Delivery signature format mismatch.");
      assertWallet(account);
      let signature: Hex;
      if (buyerAccount) {
        const wrapped = await client.readContract({
          address: buyerAccount, abi: COMMERCE_ACCOUNT_ABI, functionName: "deliveryOwnerDigest", args: [digest],
        }) as Hex;
        assertWallet(account);
        signature = await signMessage.mutateAsync({ account, message: { raw: wrapped } });
      } else {
        signature = await sign.mutateAsync({ ...typed, account });
      }
      assertWallet(account);
      setProof(JSON.stringify({ orderId: order.order_id, chainId: 44005, contract: ESCROW.address, evidenceHash: currentHash, expiry: expiry.toString(), signature }));
    });
  }
  function confirmDelivery() {
    void transaction.run(async ({ client, account, submit }) => {
      await assertCommercialAccess(session?.token, account);
      const live = await api<Order>(`/commerce/orders/${id}`).then(validateOrder);
      const block = await client.getBlock();
      if (live.status !== "Shipped" || !same(account, live.courier)) throw new Error("Only the assigned courier can confirm this shipped order.");
      const parsed = parseProof(proof, live, block.timestamp);
      const buyerCode = await client.getCode({ address: live.buyer });
      if (buyerCode && buyerCode !== "0x") {
        const valid = await client.readContract({
          address: live.buyer, abi: COMMERCE_ACCOUNT_ABI, functionName: "isValidSignature",
          args: [hashTypedData(deliveryData(live, parsed.evidenceHash, parsed.expiry)), parsed.signature],
        });
        if (valid !== "0x1626ba7e") throw new Error("The account rejected the delivery signature.");
      } else {
        const signer = await recoverTypedDataAddress({ ...deliveryData(live, parsed.evidenceHash, parsed.expiry), signature: parsed.signature });
        if (!same(signer, live.buyer)) throw new Error("The signature does not match this order’s buyer.");
      }
      await submit(ESCROW, "confirmDelivery", [id, parsed.evidenceHash, parsed.expiry, parsed.signature]);
      await refresh();
    });
  }
  return <section className="panel stack"><h2>Order actions</h2>
    {open && <p className="muted">Contract deadline {new Date(order.deadline * 1000).toLocaleString()}{now > 0 && (expired ? " · Deadline reached" : ` · ${Math.floor(remaining / 3600)}h ${Math.floor(remaining % 3600 / 60)}m remaining`)}</p>}
    {!role && <p className="muted">Connect on QDay Testnet with an eligible wallet to act on this order.</p>}
    {role && <p className="muted">Connected role: {role}{!authorized && " · Registry authorization unavailable or missing"}</p>}
    {canDispute && status === "Shipped" && buyer && <button className="button" onClick={() => setShowClaim(!showClaim)}>{showClaim ? "Add delivery evidence" : "Add dispute claim"}</button>}
    {canAdd && <form className="stack" onSubmit={async (event) => {
      event.preventDefault();
      if (!session || saving) return;
      const form = event.currentTarget;
      const message = String(new FormData(form).get("evidence"));
      setSaving(true);
      try {
        const stored = await api<{ digest: Hex }>(`/commerce/orders/${id}/evidence`, session.token, {
          method: "POST", body: JSON.stringify({ kind, text: message }),
        });
        setHashes((previous) => ({ ...previous, [kind]: stored.digest }));
        form.reset();
        await cache.invalidateQueries({ queryKey: ["evidence", order.order_id] });
        toast.success("Evidence saved.");
      } catch (error) { toast.error(describe(error)); }
      finally { setSaving(false); }
    }}><label className="field">Add {kind} evidence<textarea name="evidence" maxLength={4000} required placeholder="Describe the evidence without including sensitive personal information." /></label>
      <button className="button" disabled={disabled}>Save evidence</button>
    </form>}
    {canAdd && ownEvidence.length > 1 && <label className="field">Evidence for the next {kind} action
      <select value={currentHash} onChange={(event) => setHashes((previous) => ({ ...previous, [kind]: event.target.value as Hex }))}>
        {ownEvidence.map((item) => <option value={item.digest} key={item.id}>{item.text.slice(0, 75)}</option>)}
      </select>
    </label>}
    <div className="row">
      {buyer && ["Created", "Accepted"].includes(status) && <button className="button" disabled={disabled} onClick={() => send("cancelOrder")}>Cancel and refund</button>}
      {seller && authorized && status === "Created" && before && <button className="button primary" disabled={disabled} onClick={() => send("acceptOrder", [], requireRawAmount(order.seller_guarantee_raw, "order collateral"))}>Approve collateral and accept</button>}
      {seller && authorized && status === "Accepted" && before && <button className="button primary" disabled={disabled || !currentHash} onClick={() => send("markShipped", [currentHash])}>Mark shipped</button>}
      {buyer && status === "Shipped" && before && <button className="button" disabled={disabled || !evidenceHash("delivery")} onClick={signProof}>Sign delivery proof</button>}
      {buyer && status === "Delivered" && <button className="button primary" disabled={disabled} onClick={() => send("acceptDelivery")}>Accept delivery and release payment</button>}
      {canDispute && <button className="button" disabled={disabled || !evidenceHash("claim")} onClick={() => send("openDispute", [evidenceHash("claim")])}>Open dispute</button>}
      {role && open && expired && <button className="button" disabled={disabled} onClick={() => send("processTimeout")}>Process timeout</button>}
    </div>
    {buyer && proof && <label className="field">Share this signed proof with the assigned courier<textarea readOnly value={proof} onFocus={(event) => event.currentTarget.select()} /></label>}
    {courier && authorized && status === "Shipped" && before && <div className="stack">
      <label className="field">Buyer-signed delivery proof<textarea value={proof} maxLength={1500} onChange={(event) => setProof(event.target.value)} /></label>
      <button className="button primary" disabled={disabled || !proof} onClick={confirmDelivery}>Confirm delivery on-chain</button>
    </div>}
    {status === "Shipped" && <p className="muted">Delivery proof records the buyer’s confirmation of receipt. It does not independently establish the physical contents of the package.</p>}
    {role === "arbitrator" && status === "Disputed" && <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      if (!settle || buyerAmount === null) return;
      if (buyerAmount > lockedAmount) { toast.error("Buyer allocation exceeds locked funds."); return; }
      void send("resolveDispute", [buyerAmount]);
    }}>
      <label className="field">Buyer allocation in tUSD8<input value={amount} onChange={(event) => { setAmount(event.target.value); setSettle(false); }} inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,6})?" maxLength={32} required /></label>
      {buyerAmount !== null && buyerAmount <= lockedAmount && <p>Seller allocation {money(lockedAmount - buyerAmount)}</p>}
      <label className="row"><input type="checkbox" checked={settle} onChange={(event) => setSettle(event.target.checked)} />I reviewed the evidence and confirm this settlement split.</label>
      <button className="button primary" disabled={disabled || !settle}>Review settlement in wallet</button>
    </form>}
  </section>;
}
