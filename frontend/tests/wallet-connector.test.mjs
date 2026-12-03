import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { connect, disconnect, getConnection, switchChain } from "@wagmi/core";
import ts from "typescript";

const account = "0x1111111111111111111111111111111111111111";
const nextAccount = "0x2222222222222222222222222222222222222222";

function wallet(properties = {}) {
  const handlers = new Map();
  const requests = [];
  let chainId = "0x1";

  return {
    ...properties,
    requests,
    on(event, handler) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event).add(handler);
    },
    removeListener(event, handler) {
      handlers.get(event)?.delete(handler);
    },
    emit(event, value) {
      for (const handler of handlers.get(event) ?? []) handler(value);
    },
    async request({ method, params }) {
      requests.push(method);
      switch (method) {
        case "eth_requestAccounts":
          return [account];
        case "eth_accounts":
          return [account];
        case "eth_chainId":
          return chainId;
        case "wallet_switchEthereumChain":
          chainId = params[0].chainId;
          return null;
        case "wallet_revokePermissions":
          return null;
        default:
          throw new Error(`Unexpected wallet request: ${method}`);
      }
    },
  };
}

test("MetaMask discovery prefers EIP-6963, supports legacy injection, and preserves wallet events", async () => {
  const other = wallet();
  const legacy = wallet({ isMetaMask: true });
  const announced = wallet();
  const browser = Object.assign(new EventTarget(), { ethereum: other });
  const configUrl = new URL("../src/config/wagmi.ts", import.meta.url);
  const loader = registerHooks({
    load(url, context, next) {
      if (url !== configUrl.href) return next(url, context);
      const { outputText } = ts.transpileModule(readFileSync(configUrl, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
  globalThis.window = browser;
  try {
    const { config, metaMaskId, qday } = await import(configUrl.href);
    const connector = config.connectors.find(({ id }) => id === metaMaskId);

    assert.ok(connector);
    assert.equal(await connector.getProvider(), undefined);
    browser.ethereum = Object.assign(other, { providers: [other, legacy] });
    assert.equal(await connector.getProvider(), legacy);

    browser.dispatchEvent(new CustomEvent("eip6963:announceProvider", {
      detail: {
        info: {
          uuid: "12345678-1234-4234-8234-123456789abc",
          name: "MetaMask",
          rdns: "io.metamask",
          icon: "data:image/svg+xml,<svg/>",
        },
        provider: announced,
      },
    }));

    assert.equal(await connector.getProvider(), announced);
    await connect(config, { connector });
    assert.equal(getConnection(config).address, account);
    assert.ok(announced.requests.includes("eth_requestAccounts"));
    assert.ok(!announced.requests.includes("wallet_requestPermissions"));
    assert.deepEqual(other.requests, []);
    assert.deepEqual(legacy.requests, []);

    await switchChain(config, { chainId: qday.id, connector });
    assert.equal(getConnection(config).chainId, 44005);
    announced.emit("accountsChanged", [nextAccount]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(getConnection(config).address, nextAccount);

    await disconnect(config, { connector });
    assert.equal(getConnection(config).status, "disconnected");

    const previousRequest = announced.request;
    announced.request = async ({ method, params }) => {
      if (method === "eth_requestAccounts") {
        throw Object.assign(new Error("Approval rejected"), { code: 4001 });
      }
      return previousRequest({ method, params });
    };
    await assert.rejects(connect(config, { connector }), { code: 4001 });
    assert.equal(getConnection(config).status, "disconnected");
  } finally {
    loader.deregister();
    delete globalThis.window;
  }
});
