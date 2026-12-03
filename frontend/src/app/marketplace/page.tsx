"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import {
  useConnection,
  usePublicClient,
  useWriteContract
} from "wagmi";

import {
  keccak256,
  toHex,
  parseUnits,
  decodeEventLog
} from "viem";

import { ESCROW, TUSD8, REGISTRY } from "@/config/contracts";
import WalletConnect from "@/components/wallet/wallet-connect";

import {
  Headphones,
  ShieldCheck,
  ArrowLeft,
  ShoppingCart
} from "lucide-react";

const SELLER = "0xcf94dc8d9b1Ba9408aAF52037336D07d57E90927";
const COURIER = "0xD7f69D3Be6119d77128E0029163232b6F64Fe912";

const PRICE = parseUnits("0.5", 6);
const GUARANTEE = parseUnits("0.1", 6);

const PRODUCT_HASH = keccak256(
  toHex("TrustPay Marketplace - Wireless Headphones")
);

export default function Marketplace() {
  const { address, chainId, isConnected } = useConnection();
  const client = usePublicClient({ chainId: 44005 });
  const write = useWriteContract();

  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [txHash, setTxHash] = useState("");
  const [orderId, setOrderId] = useState("");

  async function buy() {
    if (
      !address ||
      !client ||
      !isConnected ||
      chainId !== 44005 ||
      lock.current
    ) return;

    lock.current = true;
    setBusy(true);
    setMessage("Checking buyer eligibility...");
    setTxHash("");
    setOrderId("");

    try {
      const authorized = await client.readContract({
        ...REGISTRY,
        functionName: "isAuthorized",
        args: [
          address,
          keccak256(toHex("BUYER_ROLE"))
        ]
      });

      if (authorized !== true) {
        throw new Error("Register as an active buyer first");
      }

      const balance = await client.readContract({
        ...TUSD8,
        functionName: "balanceOf",
        args: [address]
      });

      if (balance < PRICE) {
        throw new Error("Insufficient tUSD8 balance");
      }

      const allowance = await client.readContract({
        ...TUSD8,
        functionName: "allowance",
        args: [address, ESCROW.address]
      });

      if (allowance < PRICE) {
        setMessage("Approve exactly 0.5 tUSD8 in MetaMask");

        const approval = await write.mutateAsync({
          ...TUSD8,
          functionName: "approve",
          args: [ESCROW.address, PRICE],
          account: address,
          chainId: 44005
        });

        const approvalReceipt =
          await client.waitForTransactionReceipt({
            hash: approval
          });

        if (approvalReceipt.status !== "success") {
          throw new Error("Token approval failed");
        }
      }

      setMessage("Simulating escrow transaction...");

      await client.simulateContract({
        ...ESCROW,
        functionName: "createOrder",
        args: [
          SELLER,
          COURIER,
          PRICE,
          GUARANTEE,
          PRODUCT_HASH
        ],
        account: address
      });

      setMessage("Confirm escrow payment in MetaMask");

      const hash = await write.mutateAsync({
        ...ESCROW,
        functionName: "createOrder",
        args: [
          SELLER,
          COURIER,
          PRICE,
          GUARANTEE,
          PRODUCT_HASH
        ],
        account: address,
        chainId: 44005
      });

      setTxHash(hash);
      setMessage("Waiting for blockchain confirmation...");

      const receipt =
        await client.waitForTransactionReceipt({ hash });

      if (receipt.status !== "success") {
        throw new Error("Escrow transaction reverted");
      }

      for (const log of receipt.logs) {
        if (
          log.address.toLowerCase() !==
          ESCROW.address.toLowerCase()
        ) continue;

        try {
          const event = decodeEventLog({
            abi: ESCROW.abi,
            data: log.data,
            topics: log.topics
          });

          if (event.eventName === "OrderCreated") {
            const args = event.args as unknown as {
              orderId?: bigint
            };

            if (typeof args?.orderId === "bigint") {
              setOrderId(args.orderId.toString());
            }
          }
        } catch {
          // Ignore unrelated events.
        }
      }

      setMessage("Payment locked successfully!");

    } catch (err) {
      console.error(err);

      setMessage(
        err instanceof Error
          ? err.message.slice(0, 250)
          : "Transaction failed"
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#080d19] p-8 text-slate-100">

      <header className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2 text-cyan-400">
          <ArrowLeft size={18} />
          Dashboard
        </Link>

        <WalletConnect />
      </header>

      <h1 className="mt-10 text-3xl font-bold">
        TrustPay Marketplace
      </h1>

      <p className="mt-2 text-slate-400">
        Protected purchases with dual-sided escrow.
      </p>

      <section className="mt-8 max-w-lg rounded-2xl border border-slate-800 bg-[#101a2c] p-6">

        <div className="flex h-48 items-center justify-center rounded-xl bg-slate-800">
          <Headphones size={85} className="text-cyan-400" />
        </div>

        <h2 className="mt-6 text-2xl font-bold">
          Wireless Headphones
        </h2>

        <p className="mt-2 text-sm text-slate-400">
          Testnet demonstration product
        </p>

        <p className="mt-4 text-3xl font-bold text-cyan-400">
          0.5 tUSD8
        </p>

        <div className="mt-6 rounded-xl bg-emerald-500/10 p-4">
          <p className="flex items-center gap-2 text-emerald-400">
            <ShieldCheck size={20} />
            Escrow protected payment
          </p>

          <p className="mt-2 text-sm text-slate-400">
            Seller must deposit 0.1 tUSD8 before shipping.
          </p>
        </div>

        <button
          disabled={
            busy ||
            !!orderId ||
            !isConnected ||
            chainId !== 44005
          }
          onClick={buy}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 p-4 font-bold text-slate-950 disabled:opacity-50"
        >
          <ShoppingCart size={20} />
          {busy
            ? "Processing..."
            : orderId
              ? "Order created"
              : "Buy with TrustPay"}
        </button>

        {message && (
          <p className="mt-4 break-words text-sm text-cyan-300">
            {message}
          </p>
        )}

        {orderId && (
          <p className="mt-3 text-emerald-400">
            Order #{orderId} created successfully.
          </p>
        )}

        {txHash && (
          <p className="mt-3 break-all text-xs text-slate-400">
            Transaction: {txHash}
          </p>
        )}

      </section>
    </main>
  );
}
