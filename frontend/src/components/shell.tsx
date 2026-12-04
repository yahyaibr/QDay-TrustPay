"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ArrowUpRight, Boxes, LayoutDashboard, PackageCheck, Scale, ShieldCheck, Store, Truck } from "lucide-react";
import { useConnection, useReadContract } from "wagmi";
import { zeroAddress } from "viem";
import { money } from "@/lib/commerce";
import { Toaster } from "sonner";
import { TUSD8 } from "@/config/contracts";
import WalletAuth from "@/components/wallet/wallet-auth";
import WalletConnect from "@/components/wallet/wallet-connect";

const navigation = [
  ["/", "Overview", LayoutDashboard],
  ["/marketplace", "Marketplace", Store],
  ["/agents", "Agent control", ShieldCheck],
  ["/orders", "My orders", PackageCheck],
  ["/seller", "Seller center", Boxes],
  ["/delivery", "Delivery", Truck],
  ["/dispute", "Disputes", Scale],
  ["/ai", "AI insights", Activity],
] as const;

export const explorer = "https://explorer-test.qday.info";

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { address, chainId } = useConnection();
  const balance = useReadContract({
    ...TUSD8, chainId: 44005, functionName: "balanceOf", args: [address ?? zeroAddress],
    query: { enabled: Boolean(address && chainId === 44005), refetchInterval: 20000 },
  });
  return <div className="shell">
    <a className="skip" href="#content">Skip to content</a>
    <aside className="sidebar">
      <Link className="brand" href="/"><span><ShieldCheck size={22} /></span><strong>TrustPay<small>QDAY COMMERCE</small></strong></Link>
      <nav aria-label="Workspace">
        {navigation.map(([href, label, Icon]) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return <Link key={href} href={href} aria-current={active ? "page" : undefined}><Icon size={17} />{label}</Link>;
        })}
      </nav>
      <a className="network-link" href={explorer} target="_blank" rel="noreferrer"><span className="dot" />QDay Testnet<ArrowUpRight size={15} /></a>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <span className="network-status"><span className="dot" />{address && chainId !== 44005 ? "Wrong network" : "QDay Testnet"}</span>
        <div className="header-actions">
          {address && chainId === 44005 && <span className="wallet-balance">{balance.data !== undefined ? money(balance.data) : balance.isPending ? "Loading balance…" : "Balance unavailable"}</span>}
          <WalletAuth /><WalletConnect />
        </div>
      </header>
      <main id="content" className="content">{children}</main>
    </div>
    <Toaster theme="dark" richColors position="bottom-right" />
  </div>;
}
