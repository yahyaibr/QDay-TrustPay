import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { defineChain } from "viem";

export const qday = defineChain({
  id: 44005,
  name: "QDay Testnet",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc-test.qday.info"],
    },
  },
  testnet: true,
});

export const config = createConfig({
  chains: [qday],
  connectors: [injected()],
  transports: {
    [qday.id]: http(),
  },
  ssr: true,
});
