"use client";

import { useRef, useState } from "react";
import { getConnection } from "@wagmi/core";
import { useConnection, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { keccak256, toHex, zeroAddress, type Abi, type Address } from "viem";
import { toast } from "sonner";
import { ESCROW, REGISTRY, TUSD8 } from "@/config/contracts";
import { config } from "@/config/wagmi";
import { api, describe } from "@/lib/commerce";

export function useRole(role: string) {
  const { address, chainId } = useConnection();
  return useReadContract({
    ...REGISTRY, chainId: 44005, functionName: "isAuthorized",
    args: [address ?? zeroAddress, keccak256(toHex(`${role}_ROLE`))],
    query: { enabled: !!address && chainId === 44005, refetchInterval: 15000 },
  });
}

export function assertWallet(address: Address) {
  const live = getConnection(config);
  if (live.chainId !== 44005 || live.address?.toLowerCase() !== address.toLowerCase()) {
    throw new Error("Connect the original wallet on QDay Testnet.");
  }
}

export async function assertCommercialAccess(token: string | undefined, wallet: Address) {
  if (!token) throw new Error("Sign in to perform this commercial action.");
  assertWallet(wallet);
  const profile = await api<{ wallet: string; commercial_allowed: boolean }>("/auth/me", token);
  if (profile.commercial_allowed !== true || profile.wallet.toLowerCase() !== wallet.toLowerCase()) {
    throw new Error("Commercial access is suspended or unavailable.");
  }
  assertWallet(wallet);
}

const activeWallets = new Set<string>();

export function useCommerceTransaction() {
  const { address, chainId } = useConnection();
  const client = usePublicClient({ chainId: 44005 });
  const write = useWriteContract();
  const localLock = useRef(false);
  const [busy, setBusy] = useState(false);

  async function run(action: (tools: {
    account: Address;
    client: NonNullable<typeof client>;
    submit: (contract: { address: Address; abi: Abi }, name: string, args: readonly unknown[]) => ReturnType<NonNullable<typeof client>["waitForTransactionReceipt"]>;
    fund: (amount: bigint) => Promise<void>;
  }) => Promise<void>) {
    if (!address || !client || chainId !== 44005) return toast.error("Connect your wallet on QDay Testnet.");
    const key = address.toLowerCase();
    if (localLock.current || activeWallets.has(key)) return;
    const unresolved = sessionStorage.getItem(`trustpay:pending:${key}`);
    if (unresolved) {
      try {
        await client.getTransactionReceipt({ hash: unresolved as `0x${string}` });
        sessionStorage.removeItem(`trustpay:pending:${key}`);
        toast.info("Previous transaction settled. Review the order or explorer before submitting again.");
      } catch {
        toast.error("A previous transaction still needs verification.", { description: unresolved });
      }
      return;
    }
    localLock.current = true;
    activeWallets.add(key);
    setBusy(true);
    const notice = toast.loading("Preparing wallet action…");
    async function submit(contract: { address: Address; abi: Abi }, name: string, args: readonly unknown[]) {
      assertWallet(address!);
      if (await client!.getChainId() !== 44005) throw new Error("RPC returned an unexpected network.");
      const { request } = await client!.simulateContract({ ...contract, functionName: name, args, account: address! });
      assertWallet(address!);
      toast.loading("Confirm the simulated transaction in your wallet.", { id: notice });
      const hash = await write.mutateAsync({ ...request, account: address!, chainId: 44005 });
      sessionStorage.setItem(`trustpay:pending:${key}`, hash);
      toast.loading("Waiting for confirmation…", { id: notice, description: hash });
      const receipt = await client!.waitForTransactionReceipt({ hash, timeout: 120000 });
      sessionStorage.removeItem(`trustpay:pending:${key}`);
      if (receipt.status !== "success") throw new Error("Transaction reverted.");
      if (receipt.transactionHash !== hash) {
        throw new Error("The wallet replaced the transaction. Review the explorer before continuing.");
      }
      return receipt;
    }
    async function fund(amount: bigint) {
      const [balance, allowance] = await Promise.all([
        client!.readContract({ ...TUSD8, functionName: "balanceOf", args: [address!] }),
        client!.readContract({ ...TUSD8, functionName: "allowance", args: [address!, ESCROW.address] }),
      ]);
      if (balance < amount) throw new Error("Insufficient tUSD8 balance.");
      if (allowance < amount) await submit(TUSD8, "approve", [ESCROW.address, amount]);
    }
    try {
      assertWallet(address);
      await action({ account: address, client, submit, fund });
      toast.success("Wallet action completed.", { id: notice });
    } catch (error) {
      toast.error(describe(error), { id: notice, description: sessionStorage.getItem(`trustpay:pending:${key}`) ?? undefined });
    } finally {
      activeWallets.delete(key);
      localLock.current = false;
      setBusy(false);
    }
  }
  return { run, busy };
}
