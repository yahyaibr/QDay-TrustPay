import Providers from "@/components/wallet/providers";
import Shell from "@/components/shell";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "TrustPay | QDay Commerce", template: "%s | TrustPay" },
  description: "Escrow-backed commerce, verifiable delivery, and human-led arbitration on QDay Testnet.",
  icons: { icon: "/trustpay.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en"><body><Providers><Shell>{children}</Shell></Providers></body></html>;
}
