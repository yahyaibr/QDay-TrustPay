import { createConfig, createConnector, http, ProviderNotFoundError } from "wagmi";
import { injected } from "wagmi/connectors";
import { defineChain } from "viem";

export const qday = defineChain({
  id: 44005,
  name: "QDay Testnet",
  nativeCurrency: {
    name: "Testnet QDAY",
    symbol: "tQDAY",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc-test.qday.info"],
    },
  },
  testnet: true,
});

export const metaMaskId = "metaMask";
export const walletBuild = "firefox-wallet-trace-1";

export function walletDebug(stage: string, fields: Record<string, unknown> = {}) {
  if (typeof window === "undefined" || window.location === undefined) return;
  if (new URLSearchParams(window.location.search).get("walletDebug") !== "1") return;
  console.info("[TrustPay wallet]", walletBuild, stage, { origin: window.location.origin, ...fields });
}

export function walletErrorDetails(error: unknown) {
  if (!error || typeof error !== "object") return {};
  return {
    name: error instanceof Error ? error.name.replace(/[^a-zA-Z]/g, "").slice(0, 48) : "ProviderError",
    code: "code" in error && typeof error.code === "number" ? error.code : undefined,
  };
}

const metaMask: ReturnType<typeof injected> = createConnector((context) => {
  const legacy = injected({ target: metaMaskId, unstable_shimAsyncInject: true })(context);
  return {
    ...legacy,
    // Wagmi associates these announcements with this connector and keeps one
    // connector identity for reconnect, disconnect, and wallet events.
    rdns: "io.metamask",
    async getProvider() {
      const announced = context.providers[0]?.provider;
      const fallback = announced ? undefined : await legacy.getProvider();
      walletDebug("provider lookup", {
        selected: announced ? "eip6963" : fallback ? "legacy" : "none",
        metaMaskAnnouncements: context.providers.length,
      });
      return announced ?? fallback;
    },
    async connect<WithCapabilities extends boolean = false>(
      parameters?: { chainId?: number; isReconnecting?: boolean; withCapabilities?: WithCapabilities | boolean },
    ) {
      const attach = (legacy.connect<WithCapabilities>).bind(this);
      if (parameters?.isReconnecting) return attach(parameters);

      let provider = await this.getProvider();
      if (!provider) {
        walletDebug("requesting fresh provider announcement");
        window.dispatchEvent(new Event("eip6963:requestProvider"));
        provider = await this.getProvider();
      }
      if (!provider) throw new ProviderNotFoundError();

      // Request accounts directly. The default injected connector tries
      // wallet_requestPermissions first and waits for it before asking for accounts.
      walletDebug("rpc request", { method: "eth_requestAccounts" });
      try {
        const accounts = await provider.request({ method: "eth_requestAccounts" });
        walletDebug("rpc response", { method: "eth_requestAccounts", accountCount: accounts.length });
        if (!accounts.length) throw new Error("Unlock MetaMask and choose an account.");
        // Reuse Wagmi's listener, storage, and chain handling for the authorized accounts.
        const connection = await attach({ ...parameters, isReconnecting: true });
        if (!connection.accounts.length) throw new Error("Unlock MetaMask and choose an account.");
        return connection;
      } catch (error) {
        walletDebug("wallet request failed", walletErrorDetails(error));
        throw error;
      }
    },
  };
});

export const config = createConfig({
  chains: [qday],
  connectors: [metaMask],
  transports: {
    [qday.id]: http(),
  },
  ssr: true,
});
