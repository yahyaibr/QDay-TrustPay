"use client";

import {
  useConnection,
  useConnect,
  useConnectors,
  useDisconnect,
  useSwitchChain,
  ProviderNotFoundError
} from "wagmi";

import { Wallet } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { metaMaskId, qday, walletBuild, walletDebug, walletErrorDetails } from "@/config/wagmi";

const subscribeToHydration = () => () => {};
const hydrated = () => true;
const serverRendered = () => false;

function connectionError(error: Error) {
  const code = "code" in error ? error.code : undefined;
  if (error instanceof ProviderNotFoundError) {
    return "MetaMask was not detected. Enable the extension for this site, reload the page, and try again.";
  }
  if (code === 4001) return "MetaMask connection was declined. Try again when you're ready.";
  if (code === -32002) return "MetaMask already has a pending request. Open the extension to respond.";
  if (code === 4100 || /\b(?:locked|unlock)\b/i.test(error.message)) {
    return "Open and unlock MetaMask, then try connecting again.";
  }
  return "Could not connect to MetaMask. Open the extension, check for a prompt, and try again.";
}

export default function WalletConnect() {
  const { address, chainId, isConnected } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const ready = useSyncExternalStore(subscribeToHydration, hydrated, serverRendered);
  const [connectorUnavailable, setConnectorUnavailable] = useState(false);
  const error = connectorUnavailable
    ? "The MetaMask connector is unavailable. Reload this page and try again."
    : connect.error && connectionError(connect.error);

  useEffect(() => {
    const provider = (window as Window & {
      ethereum?: { request?: unknown; isMetaMask?: boolean; providers?: { isMetaMask?: boolean }[] };
    }).ethereum;
    walletDebug("hydrated", {
      firefox: navigator.userAgent.includes("Firefox/"),
      secureContext: window.isSecureContext,
      embedded: window.top !== window,
      legacyEthereum: Boolean(provider),
      legacyRequest: typeof provider?.request === "function",
      legacyMetaMask: provider?.isMetaMask === true,
      legacyProviderCount: provider?.providers?.length ?? 0,
      connectorIds: connectors.map(({ id }) => id),
    });
    const reportAnnouncement = (event: Event) => {
      const detail = (event as CustomEvent<{ info?: { rdns?: string } }>).detail;
      walletDebug("eip6963 announcement", { metaMask: detail?.info?.rdns === "io.metamask" });
    };
    window.addEventListener("eip6963:announceProvider", reportAnnouncement);
    if (new URLSearchParams(window.location.search).get("walletDebug") === "1") {
      window.dispatchEvent(new Event("eip6963:requestProvider"));
    }
    return () => window.removeEventListener("eip6963:announceProvider", reportAnnouncement);
  }, [connectors]);

  const buttonClass =
    "flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50";

  if (isConnected && address) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        {chainId !== qday.id && (
          <button
            type="button"
            className={buttonClass}
            disabled={switchChain.isPending}
            onClick={() =>
              switchChain.mutate({ chainId: qday.id })
            }
          >
            Switch to QDay
          </button>
        )}

        <button
          type="button"
          className={buttonClass}
          disabled={disconnect.isPending}
          onClick={() => disconnect.mutate()}
          title="Disconnect wallet"
        >
          <Wallet size={18} />
          {address.slice(0, 6)}...{address.slice(-4)}
        </button>

        {(switchChain.error || disconnect.error) && (
          <p role="alert" className="text-xs text-red-400">
            {switchChain.error
              ? "Could not switch to QDay Testnet. Check MetaMask and try again."
              : "Could not disconnect MetaMask. Try again or disconnect this site in the extension."}
          </p>
        )}
      </div>
    );
  }

  return (
    <div data-wallet-build={walletBuild} data-wallet-ready={ready}>
      <button
        type="button"
        className={buttonClass}
        disabled={!ready || connect.isPending}
        onClick={async () => {
          walletDebug("connect click", { connectorIds: connectors.map(({ id }) => id) });
          const connector = connectors.find((item) => item.id === metaMaskId);
          if (!connector) {
            walletDebug("connector missing");
            setConnectorUnavailable(true);
            return;
          }
          setConnectorUnavailable(false);
          walletDebug("connector selected", { id: connector.id, rdns: "io.metamask" });
          try {
            const result = await connect.mutateAsync({ connector });
            walletDebug("connected", { chainId: result.chainId, accountCount: result.accounts.length });
          } catch (error) {
            walletDebug("connect rejected", walletErrorDetails(error));
          }
        }}
      >
        <Wallet size={18} />
        {!ready ? "Loading wallet…" : connect.isPending ? "Connecting..." : "Connect wallet"}
      </button>

      {connect.isPending && (
        <p role="status" className="mt-2 text-xs text-slate-300">
          Open MetaMask, unlock it if needed, and review the connection request.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
