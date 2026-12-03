# TrustPay frontend

The TrustPay workspace uses Next.js, TypeScript, Tailwind CSS, Wagmi and Viem on QDay Aevum Testnet. Next.js proxies API requests to FastAPI through `BACKEND_URL`.

```sh
npm ci
cp .env.example .env.local
npm run dev -- --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000`. Start the database, API and event indexer using the [installation guide](../docs/INSTALLATION.md). Use the exact host configured as `AUTH_DOMAIN` in the backend.

```sh
npx next typegen
npx tsc --noEmit
npm run lint
npm run build
npm audit
```

## Firefox wallet diagnostics

In a regular Firefox tab, open `http://localhost:3000/?walletDebug=1` or `http://127.0.0.1:3000/?walletDebug=1`. Open the Web Console with Ctrl+Shift+K, enable Info messages, and hard-reload with Ctrl+Shift+R. Click **Connect wallet** once and filter the console for `[TrustPay wallet]`.

The trace shows the build marker, hydration, EIP-6963 announcements, the legacy provider check, connector selection and the account request. It includes error names and numeric codes. Share the trace along with the Firefox and MetaMask versions, the origin, and whether the extension displayed a prompt. Remove `walletDebug=1` to turn off logging.

If the trace never reaches hydration, check the console for failed JavaScript requests and confirm that the dev server responds with the current marker:

```sh
curl -fsS 'http://localhost:3000/?walletDebug=1' | rg -o 'data-wallet-build="[^"]+"'
```

The marker for this diagnostic build is `firefox-wallet-trace-1`. Next.js allows both loopback hostnames for development assets. If an older dev process still serves the page, restart `npm run dev -- --hostname 127.0.0.1` from this checkout. If hydration runs but both provider checks are empty, verify MetaMask is enabled for that Firefox profile and test in a regular tab. Wallet permissions for `localhost` and `127.0.0.1` are independent. For TrustPay sign-in, match the backend's `AUTH_DOMAIN` to the origin you are testing.
