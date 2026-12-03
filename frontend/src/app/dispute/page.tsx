"use client";

import { Heading } from "@/components/commerce-ui";
import { OrderList } from "@/components/order-list";
import { useRole } from "@/lib/wallet-commerce";

export default function Disputes() {
  const role = useRole("ARBITRATOR");
  return <div className="stack">
    <Heading title="Disputes" description="Review claims and evidence, and follow on-chain resolutions." />
    <OrderList role={role.data === true ? "arbitrator" : "disputes"} title={role.data === true ? "Arbitration queue and resolution history" : "My disputes"} />
  </div>;
}
