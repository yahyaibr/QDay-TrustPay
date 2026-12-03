"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import {
  useConnection,
  useWriteContract,
  usePublicClient
} from "wagmi";

import { keccak256, toHex } from "viem";
import { Scale } from "lucide-react";
import { ESCROW } from "@/config/contracts";

export default function DisputePage() {
  const { address, chainId } = useConnection();
  const write = useWriteContract();
  const client = usePublicClient();

  const [orderId, setOrderId] = useState("3");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const lock = useRef(false);

  async function openDispute() {
    if (!address || chainId !== 44005 ||
        !client || lock.current) return;

    if (!reason.trim() ||
        !/^[1-9][0-9]{0,77}$/.test(orderId)) return;

    lock.current = true;
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(
        `/api/backend/orders/${orderId}`,
        { cache: "no-store" }
      );

      if (!response.ok) {
        throw new Error("Order not found");
      }

      const order = await response.json();

      if (
        order.buyer.toLowerCase() !== address.toLowerCase() &&
        order.seller.toLowerCase() !== address.toLowerCase()
      ) {
        throw new Error("Unauthorized participant");
      }

      if (!["Shipped", "Delivered"].includes(order.status)) {
        throw new Error("Invalid order status");
      }

      const evidenceHash = keccak256(
        toHex(reason.trim())
      );

      const simulation = await client.simulateContract({
        ...ESCROW,
        functionName: "openDispute",
        args: [BigInt(orderId), evidenceHash],
        account: address
      });

      const hash = await write.mutateAsync({
        ...simulation.request,
        chainId: 44005
      });

      const receipt = await client.waitForTransactionReceipt({
        hash
      });

      if (receipt.status !== "success") {
        throw new Error("Transaction reverted");
      }

      setMessage(`Dispute opened successfully: ${hash}`);

    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Dispute failed"
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#080d19] p-8 text-white">
      <Link href="/" className="text-cyan-400">
        Back to dashboard
      </Link>

      <div className="mx-auto mt-12 max-w-2xl rounded-2xl border border-slate-800 bg-[#101a2c] p-8">

        <Scale size={42} className="text-violet-400" />

        <h1 className="mt-5 text-3xl font-bold">
          Open Dispute
        </h1>

        <p className="mt-3 text-slate-400">
          Lock escrow funds until an authorized arbitrator
          resolves the dispute.
        </p>

        <label className="mt-6 block">
          Order ID
          <input
            value={orderId}
            disabled={busy}
            onChange={e => setOrderId(e.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"
          />
        </label>

        <label className="mt-6 block">
          Dispute reason
          <textarea
            value={reason}
            maxLength={2000}
            disabled={busy}
            onChange={e => setReason(e.target.value)}
            className="mt-2 min-h-32 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"
            placeholder="Describe the issue using demo evidence"
          />
        </label>

        <p className="mt-3 text-sm text-amber-400">
          Only the evidence hash is submitted on-chain.
          Keep a copy of your original evidence.
          Do not include personal information.
        </p>

        <button
          disabled={
            busy || !address || chainId !== 44005 ||
            !reason.trim()
          }
          onClick={openDispute}
          className="mt-6 w-full rounded-xl bg-violet-600 p-4 font-bold disabled:opacity-40"
        >
          {busy ? "Processing..." : "Open On-chain Dispute"}
        </button>

        {message && (
          <p className="mt-5 break-all text-cyan-300">
            {message}
          </p>
        )}
      </div>
    </main>
  );
}
