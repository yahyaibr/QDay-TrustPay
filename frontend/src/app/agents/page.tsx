"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { getAddress, isAddress, keccak256, toHex, zeroAddress, type Abi } from "viem";
import { useConnection, useReadContract } from "wagmi";
import { Heading, QueryState } from "@/components/commerce-ui";
import { explorer } from "@/components/shell";
import { ESCROW, TUSD8 } from "@/config/contracts";
import { useAuth } from "@/context/auth-context";
import accountAbi from "@/lib/abis/CommerceAccount.json";
import { COMMERCE_ACCOUNT_FACTORY as factory } from "@/config/contracts";
import { agentPurchaseScope, api, describe, money, parseTokenInput, validateProduct, type Product } from "@/lib/commerce";
import { assertCommercialAccess, useCommerceTransaction } from "@/lib/wallet-commerce";



type Task = {
  id: string; status: string; message: string; product_id: string;
  tx_hash: string | null; order_id: string | null;
};

export default function Agents() {
  const { address, chainId } = useConnection();
  const { session } = useAuth();
  const { run, busy } = useCommerceTransaction();
  const [jobBusy, setJobBusy] = useState(false);
  const [listing, setListing] = useState("");
  const [lastTx, setLastTx] = useState<string>();
  const factoryRead = useReadContract({
    ...factory, functionName: "accounts", args: [address ?? zeroAddress], chainId: 44005,
    query: { enabled: !!address && chainId === 44005 && factory.address !== zeroAddress, refetchInterval: 10000 },
  });
  const accountAddress = typeof factoryRead.data === "string" && isAddress(factoryRead.data)
    ? getAddress(factoryRead.data) : zeroAddress;
  const deployed = accountAddress !== zeroAddress && chainId === 44005;
  const account = { address: accountAddress, abi: accountAbi as Abi };
  const chainQuery = { enabled: deployed, refetchInterval: 10000 };
  const balance = useReadContract({ ...TUSD8, functionName: "balanceOf", args: [accountAddress], chainId: 44005, query: chainQuery });
  const policy = useReadContract({ ...account, functionName: "policy", chainId: 44005, query: chainQuery });
  const used = useReadContract({ ...account, functionName: "spent", chainId: 44005, query: chainQuery });
  const disabled = useReadContract({ ...account, functionName: "disabled", chainId: 44005, query: chainQuery });
  const listingReady = /^[a-f0-9]{32}$/.test(listing);
  const selectedListing = useQuery({
    queryKey: ["agent-listing", listing],
    queryFn: ({ signal }) => api<Product>(`/commerce/products/${listing}`, undefined, { signal }).then(validateProduct),
    enabled: deployed && listingReady,
    retry: false,
  });
  const tasks = useQuery({
    queryKey: ["agent-purchases", session?.id],
    queryFn: ({ signal }) => api<Task[]>("/agents/purchases", session!.token, { signal }),
    enabled: !!session && factory.address !== zeroAddress,
    refetchInterval: 5000,
  });

  function action(name: string, args: unknown[] = [], target = account) {
    return run(async ({ account: wallet, submit }) => {
      if (["createAccount", "registerBuyer"].includes(name)) await assertCommercialAccess(session?.token, wallet);
      const receipt = await submit(target, name, args);
      setLastTx(receipt.transactionHash);
      void Promise.all([factoryRead.refetch(), balance.refetch(), policy.refetch(), used.refetch(), disabled.refetch()]);
    });
  }

  function authorize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async ({ account: wallet, submit }) => {
      await assertCommercialAccess(session?.token, wallet);
      const product = selectedListing.data;
      if (!product || selectedListing.isError) throw new Error("Load the selected listing before authorizing it.");
      const key = String(data.get("key"));
      const courier = String(data.get("courier"));
      const each = parseTokenInput(String(data.get("each")));
      const daily = parseTokenInput(String(data.get("daily")));
      const total = parseTokenInput(String(data.get("total")));
      const hours = Number(data.get("hours"));
      if (
        !isAddress(key) || !isAddress(courier) || [key, courier, product.seller].some((value) => getAddress(value) === zeroAddress)
        || !each || !daily || !total || each > daily || daily > total || total >= 2n ** 128n
        || !Number.isInteger(hours) || hours < 1 || hours > 168
      ) throw new Error("Enter valid addresses, ordered spending limits, and an expiry from 1 to 168 hours.");
      const price = BigInt(product.price_raw);
      const guarantee = BigInt(product.guarantee_raw);
      if (price > each || !guarantee || guarantee > price) {
        throw new Error("The listing price and guarantee must fit the purchase policy.");
      }
      const metadataHash = agentPurchaseScope(product, accountAddress, courier, ESCROW.address);
      const receipt = await submit(account, "authorize", [{
        sessionKey: getAddress(key), seller: getAddress(product.seller), courier: getAddress(courier),
        metadataHash,
        perPurchase: each, daily, cumulative: total,
        expiresAt: BigInt(Math.floor(Date.now() / 1000) + hours * 3600), maxOrders: 1n,
      }]);
      setLastTx(receipt.transactionHash);
      void Promise.all([policy.refetch(), used.refetch()]);
    });
  }

  async function changeTask(stop?: string) {
    if (!session || jobBusy) return;
    setJobBusy(true);
    try {
      await api(stop ? `/agents/purchases/${stop}/stop` : "/agents/purchases", session.token, {
        method: "POST", body: stop ? undefined : JSON.stringify({ product_id: listing }),
      });
      await tasks.refetch();
    } catch (error) {
      toast.error(describe(error));
    } finally {
      setJobBusy(false);
    }
  }

  const current = Array.isArray(policy.data) ? policy.data : [];
  const remaining = typeof current[6] === "bigint" && typeof used.data === "bigint" && current[6] >= used.data
    ? current[6] - used.data : null;
  const isPaused = disabled.data === true;
  const canWrite = !!session?.commercialAllowed && !busy && !disabled.isError;
  const canRecover = !!address && chainId === 44005 && !busy;
  return <div className="stack">
    <Heading title="Agent Control Center" description="Authorize a scoped worker to buy one listing through TrustPay escrow." />
    {!session && <section className="panel stack">
      <h2>Guest demonstration</h2>
      <p className="muted">Browse the public catalog and inspect escrow activity without a wallet.</p>
      <div className="row"><Link className="button" href="/marketplace">Browse catalog</Link>
        <Link className="button" href="/">View protocol activity</Link></div>
    </section>}
    <section className="panel stack">
      <h2>TrustPay commerce account</h2>
      <p className="muted">Owner actions use wallet-signed Aevum transactions. The worker pays its own tQDAY gas.</p>
      {factory.address === zeroAddress ? <p role="status">The V3 account factory is awaiting deployment configuration.</p>
        : !address || chainId !== 44005 ? <p role="status">Connect your wallet on Aevum testnet.</p>
        : <QueryState pending={factoryRead.isPending} error={factoryRead.error} retry={factoryRead.refetch} />}
      {factoryRead.isSuccess && !deployed && chainId === 44005 &&
        <button className="button primary" disabled={!canWrite} onClick={() => action("createAccount", [], factory)}>Create account</button>}
      {deployed && <>
        <p className="wrap"><a href={`${explorer}/address/${accountAddress}`} target="_blank" rel="noreferrer">{accountAddress}</a></p>
        <p>Available balance {money(balance.data)} · Policy budget left {money(remaining)}</p>
        {typeof current[0] === "string" && current[0] !== zeroAddress && <p className="wrap">
          Authorized key {current[0]} · Expires {new Date(Number(current[7]) * 1000).toLocaleString()}
        </p>}
        <p className="muted">Fund this address with testnet tUSD8. Register the account as a buyer before starting.</p>
        <div className="row">
          <button className="button" disabled={!canWrite} onClick={() => action("registerBuyer", [keccak256(toHex("TrustPay commerce buyer"))])}>Register buyer</button>
          <button className="button" disabled={!canRecover} onClick={() => action("revoke")}>Revoke key</button>
          <button className="button" disabled={!canRecover || !disabled.isSuccess} onClick={() => action("setEmergencyDisabled", [!isPaused])}>
            {isPaused ? "Allow new policies" : "Emergency disable"}
          </button>
        </div>
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          const amount = parseTokenInput(String(new FormData(event.currentTarget).get("withdraw")));
          if (!amount) return toast.error("Enter a positive tUSD8 amount.");
          void action("withdraw", [amount]);
        }}>
          <label className="field">Withdraw tUSD8 to owner<input name="withdraw" inputMode="decimal" required /></label>
          <button className="button" disabled={!canRecover}>Withdraw</button>
        </form>
      </>}
      {lastTx && <a href={`${explorer}/tx/${lastTx}`} target="_blank" rel="noreferrer">View latest wallet transaction</a>}
    </section>
    {deployed && session && <section className="panel stack">
      <h2>Purchase policy</h2>
      <form className="stack" onSubmit={authorize}>
        <div className="two-col">
          <label className="field">Catalog listing ID<input value={listing} onChange={(event) => setListing(event.target.value)} pattern="[a-f0-9]{32}" required /></label>
          <label className="field">Session signer address<input name="key" placeholder="0x…" required /></label>
          <label className="field">Authorized courier address<input name="courier" placeholder="0x…" required /></label>
          <label className="field">Maximum price in tUSD8<input name="each" inputMode="decimal" required /></label>
          <label className="field">Daily limit in tUSD8<input name="daily" inputMode="decimal" required /></label>
          <label className="field">Total limit in tUSD8<input name="total" inputMode="decimal" required /></label>
          <label className="field">Expires in hours<input name="hours" type="number" min="1" max="168" required /></label>
        </div>
        {listingReady && <QueryState pending={selectedListing.isPending} error={selectedListing.error} retry={selectedListing.refetch} />}
        {selectedListing.data && <p className="wrap">
          {selectedListing.data.name} · {money(selectedListing.data.price_raw)} · Approved seller {selectedListing.data.seller}
        </p>}
        <button className="button primary" disabled={!canWrite || isPaused || !selectedListing.data || selectedListing.isError}>
          Simulate and authorize policy
        </button>
      </form>
      <button className="button" disabled={!canWrite || isPaused || jobBusy || !selectedListing.data || selectedListing.isError} onClick={() => changeTask()}>Start watching listing</button>
    </section>}
    {session && factory.address !== zeroAddress && <section className="panel stack">
      <h2>Purchase history</h2>
      <QueryState pending={tasks.isPending} error={tasks.error} retry={tasks.refetch} />
      {tasks.data?.length === 0 && <p className="muted">No purchases scheduled.</p>}
      <ul className="list">{tasks.data?.map((task) => <li key={task.id} className="stack">
        <strong>{task.status} · {task.product_id}</strong><span>{task.message}</span>
        <div className="row">
          {["watching", "ready"].includes(task.status) && <button className="button" disabled={jobBusy} onClick={() => changeTask(task.id)}>Stop purchase</button>}
          {task.order_id && <Link className="button" href={`/orders/${task.order_id}`}>Open order</Link>}
          {task.tx_hash && <a href={`${explorer}/tx/${task.tx_hash}`} target="_blank" rel="noreferrer">View receipt</a>}
        </div>
      </li>)}</ul>
    </section>}
  </div>;
}
