"use client";

import { useConnection } from "wagmi";
import { Heading } from "@/components/commerce-ui";
import { OrderList } from "@/components/order-list";
import { useRole } from "@/lib/wallet-commerce";

export default function Delivery() {
  const role = useRole("COURIER");
  const { address, chainId } = useConnection();
  return <div className="stack">
    <Heading title="Delivery workspace" description="Manage assigned shipments and confirm delivery with a buyer-signed proof." />
    <section className="panel stack"><h2>Courier authorization</h2>
      <p className="muted">{!address || chainId !== 44005 ? "Connect a courier wallet on QDay Testnet." : role.isPending ? "Checking the registry…" : role.isError ? "Registry unavailable." : role.data ? "Authorized courier" : "This wallet requires a courier role from the registry administrator."}</p>
      {role.isError && <button className="button" onClick={() => role.refetch()}>Retry registry check</button>}
      <p className="muted">Open an assigned order to submit its buyer-signed proof. Delivery confirmation records receipt and does not independently establish package contents.</p>
    </section>
    <OrderList role="courier" title="Assigned orders and delivery history" />
  </div>;
}
