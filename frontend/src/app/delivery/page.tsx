"use client";

import { useState, useRef } from "react";
import Link from "next/link";

import {
  useConnection,
  useSignTypedData,
  usePublicClient,
  useWriteContract
} from "wagmi";

import {
  keccak256,
  toHex,
  hashTypedData,
  type Address
} from "viem";

import { ESCROW } from "@/config/contracts";
import WalletConnect from "@/components/wallet/wallet-connect";
import { ShieldCheck, PackageCheck } from "lucide-react";

const ORDER_ID = 2n;

type Order = {
  buyer: Address;
  courier: Address;
  status: string;
  deadline: number;
};

export default function DeliveryPage() {
  const { address, chainId } = useConnection();
  const sign = useSignTypedData();
  const write = useWriteContract();
  const client = usePublicClient({ chainId: 44005 });

  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState("");
  const [message, setMessage] = useState("");

  async function getOrder(): Promise<Order> {
    const response = await fetch(
      "/api/backend/orders/2",
      { cache: "no-store" }
    );

    if (!response.ok) {
      throw new Error("Order unavailable");
    }

    const order = await response.json();

    if (
      !address ||
      order.buyer.toLowerCase() !== address.toLowerCase()
    ) {
      throw new Error("Only the assigned buyer can perform this action");
    }

    return order;
  }

  async function signDelivery() {
    if (!address || chainId !== 44005 || !client || lock.current) return;

    lock.current = true;
    setBusy(true);
    setProof("");
    setMessage("");

    try {
      const order = await getOrder();

      if (order.status !== "Shipped") {
        throw new Error("Order must be shipped");
      }

      const evidenceHash = keccak256(
        toHex("TrustPay Order 2 - Package received")
      );

      const block = await client.getBlock();

      const expiry = BigInt(Math.min(
        Number(block.timestamp) + 3600,
        order.deadline
      ));

      if (expiry <= block.timestamp) {
        throw new Error("Delivery deadline expired");
      }

      const typedData = {
        domain: {
          name: "QDay TrustPay",
          version: "1",
          chainId: 44005,
          verifyingContract: ESCROW.address
        },
        types: {
          Delivery: [
            { name: "orderId", type: "uint256" },
            { name: "buyer", type: "address" },
            { name: "courier", type: "address" },
            { name: "evidenceHash", type: "bytes32" },
            { name: "expiry", type: "uint256" }
          ]
        },
        primaryType: "Delivery",
        message: {
          orderId: ORDER_ID,
          buyer: address,
          courier: order.courier,
          evidenceHash,
          expiry
        }
      } as const;

      const onchainDigest = await client.readContract({
        ...ESCROW,
        functionName: "deliveryDigest",
        args: [
          ORDER_ID,
          address,
          order.courier,
          evidenceHash,
          expiry
        ]
      });

      if (hashTypedData(typedData) !== onchainDigest) {
        throw new Error("EIP-712 digest mismatch");
      }

      const signature = await sign.mutateAsync({
        ...typedData,
        account: address
      });

      setProof(JSON.stringify({
        orderId: ORDER_ID.toString(),
        buyer: address,
        courier: order.courier,
        evidenceHash,
        expiry: expiry.toString(),
        signature
      }, null, 2));

      setMessage("Delivery proof signed successfully");

    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Signature failed"
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function settle() {
    if (!address || chainId !== 44005 || !client || lock.current) return;

    lock.current = true;
    setBusy(true);
    setMessage("");

    try {
      const order = await getOrder();

      if (order.status !== "Delivered") {
        throw new Error("Courier must confirm delivery first");
      }

      const hash = await write.mutateAsync({
        ...ESCROW,
        functionName: "acceptDelivery",
        args: [ORDER_ID],
        account: address,
        chainId: 44005
      });

      const receipt = await client.waitForTransactionReceipt({
        hash
      });

      if (receipt.status !== "success") {
        throw new Error("Settlement reverted");
      }

      setMessage(`Settlement confirmed: ${hash}`);
      setProof("");

    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Settlement failed"
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#080d19] p-8 text-slate-100">
      <header className="flex items-center justify-between">
        <Link href="/" className="text-cyan-400">
          Back to dashboard
        </Link>
        <WalletConnect />
      </header>

      <h1 className="mt-10 text-3xl font-bold">
        Delivery Verification
      </h1>

      <section className="mt-8 max-w-2xl rounded-2xl border border-slate-800 bg-[#101a2c] p-6">
        <PackageCheck size={42} className="text-cyan-400" />

        <h2 className="mt-4 text-xl font-bold">
          Order #2 — Wireless Headphones
        </h2>

        <p className="mt-3 text-slate-400">
          Sign a cryptographic receipt only after receiving
          the package. This signature does not directly release funds.
        </p>

        <button
          disabled={busy || !address || chainId !== 44005}
          onClick={signDelivery}
          className="mt-6 w-full rounded-xl bg-cyan-500 p-4 font-bold text-slate-950 disabled:opacity-50"
        >
          Sign Delivery Proof
        </button>

        {proof && (
          <div className="mt-5">
            <pre className="overflow-auto rounded-xl bg-slate-950 p-4 text-xs">
              {proof}
            </pre>

            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(proof);
                  setMessage("Proof copied");
                } catch {
                  setMessage("Copy the proof manually");
                }
              }}
              className="mt-3 text-cyan-400"
            >
              Copy delivery proof
            </button>
          </div>
        )}

        <div className="mt-8 border-t border-slate-700 pt-6">
          <p className="text-sm text-slate-400">
            After courier confirmation, accept the product
            only if satisfied. This releases the payment
            and returns the seller collateral.
          </p>

          <button
            disabled={busy || !address || chainId !== 44005}
            onClick={settle}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 p-4 font-bold text-white disabled:opacity-50"
          >
            <ShieldCheck size={20} />
            Accept Product & Release Payment
          </button>
        </div>

        {message && (
          <p className="mt-4 break-all text-sm text-cyan-300">
            {message}
          </p>
        )}
      </section>
    </main>
  );
}
