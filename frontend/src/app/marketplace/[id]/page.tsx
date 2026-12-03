"use client";

import { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAddress, isAddress, parseEventLogs } from "viem";
import { Heading, ProductImage, QueryState } from "@/components/commerce-ui";
import { ESCROW } from "@/config/contracts";
import { useAuth } from "@/context/auth-context";
import { api, money, requireRawAmount, validateProduct, type Checkout, type Product } from "@/lib/commerce";
import { useCommerceTransaction } from "@/lib/wallet-commerce";

export default function ProductPage({ params }: PageProps<"/marketplace/[id]">) {
  const { id } = use(params);
  const { session } = useAuth();
  const transactions = useCommerceTransaction();
  const router = useRouter();
  const cache = useQueryClient();
  const product = useQuery({ queryKey: ["catalog", id], queryFn: () => api<Product>(`/commerce/products/${encodeURIComponent(id)}`).then(validateProduct), retry: false });
  const item = product.data;
  return <div className="stack">
    <Link className="text-link" href="/marketplace">Back to marketplace</Link>
    <QueryState pending={product.isPending} error={product.error} retry={product.refetch} />
    {item && <><Heading title={item.name} description={item.category} /><div className="two-col">
      <div className="panel"><ProductImage key={item.image_url} source={item.image_url} name={item.name} /></div>
      <section className="panel stack">
        <h2>Checkout</h2><strong>{money(item.price_raw)}</strong><p className="wrap whitespace-pre-wrap">{item.description}</p>
        <p className="muted wrap">Seller {item.seller}</p><p className="muted">Seller collateral {money(item.guarantee_raw)}</p>
        {!session ? <p className="muted">Sign in with an active buyer wallet to place an order.</p> : <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          const courier = String(new FormData(event.currentTarget).get("courier")).trim();
          void transactions.run(async ({ account, submit, fund }) => {
            if (!isAddress(courier, { strict: false })) throw new Error("Enter an authorized courier wallet address.");
            const checked = await api<Checkout>(`/commerce/products/${encodeURIComponent(id)}/checkout`, session.token, {
              method: "POST", body: JSON.stringify({ courier, expected_price_raw: item.price_raw, expected_guarantee_raw: item.guarantee_raw }),
            }).then(validateProduct);
            if (checked.chain_id !== 44005 || checked.escrow.toLowerCase() !== ESCROW.address.toLowerCase()
              || checked.buyer.toLowerCase() !== account.toLowerCase() || checked.seller.toLowerCase() !== item.seller.toLowerCase()
              || checked.courier.toLowerCase() !== courier.toLowerCase() || checked.price_raw !== item.price_raw
              || checked.guarantee_raw !== item.guarantee_raw || checked.name !== item.name
              || checked.category !== item.category || checked.image_url !== item.image_url || checked.description !== item.description) throw new Error("Checkout terms changed. Reload the listing.");
            const price = requireRawAmount(checked.price_raw, "checkout price");
            const collateral = requireRawAmount(checked.guarantee_raw, "checkout collateral");
            await fund(price);
            const receipt = await submit(ESCROW, "createOrder", [
              getAddress(checked.seller), getAddress(checked.courier), price, collateral, checked.product_hash,
            ]);
            const logs = parseEventLogs({ abi: ESCROW.abi, eventName: "OrderCreated", logs: receipt.logs.filter((log) => log.address.toLowerCase() === ESCROW.address.toLowerCase()) });
            const orderId = (logs[0]?.args as { orderId?: bigint } | undefined)?.orderId;
            if (!orderId) throw new Error(`Checkout confirmed. Look up the order event on the explorer using ${receipt.transactionHash}.`);
            void cache.invalidateQueries({ queryKey: ["orders"] });
            router.push(`/orders/${orderId}`);
          });
        }}>
          <label className="field">Authorized courier wallet<input name="courier" placeholder="0x…" required maxLength={42} /></label>
          <p className="muted">Your wallet may ask for a tUSD8 approval before the escrow payment.</p>
          <button className="button primary" disabled={transactions.busy}>{transactions.busy ? "Checkout in progress…" : "Approve and place order"}</button>
        </form>}
      </section>
    </div></>}
  </div>;
}
