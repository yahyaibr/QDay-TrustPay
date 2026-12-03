"use client";

import {
  useConnection,
  useConnect,
  useConnectors,
  useDisconnect,
  useSwitchChain
} from "wagmi";

import { Wallet } from "lucide-react";

export default function WalletConnect() {
  const { address, chainId, isConnected } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();

  const buttonClass =
    "flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50";

  if (isConnected && address) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        {chainId !== 44005 && (
          <button
            className={buttonClass}
            onClick={() =>
              switchChain.mutate({ chainId: 44005 })
            }
          >
            Switch to QDay
          </button>
        )}

        <button
          className={buttonClass}
          onClick={() => disconnect.mutate()}
          title="Disconnect wallet"
        >
          <Wallet size={18} />
          {address.slice(0, 6)}...{address.slice(-4)}
        </button>

        {switchChain.error && (
          <p className="text-xs text-red-400">
            Network switch failed
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <button
        className={buttonClass}
        disabled={!connectors.length || connect.isPending}
        onClick={() => {
          const connector = connectors.find(
            c => c.id === "metaMask"
          ) ?? connectors[0];

          if (connector) {
            connect.mutate({ connector });
          }
        }}
      >
        <Wallet size={18} />
        {connect.isPending ? "Connecting..." : "Connect wallet"}
      </button>

      {connect.error && (
        <p className="mt-2 text-xs text-red-400">
          Wallet connection failed
        </p>
      )}
    </div>
  );
}
