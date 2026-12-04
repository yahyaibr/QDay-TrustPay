# TrustPay V2 installation

## Prerequisites

Use Python 3.14, Node.js 24, PostgreSQL or Docker Compose, and MetaMask. Foundry is needed for contract tests. Gemini is needed for optional external AI analysis and image comparison.

## Backend and database

From the repository root, start the database and API.

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp -n .env.example .env
```

Set a strong PostgreSQL password and update the corresponding `DATABASE_URL`. Generate a separate strong JWT secret. Set `AUTH_DOMAIN` to the exact browser host and port. Keep real environment files outside version control.

```sh
docker compose up -d --wait
python -m app.core.init_db
uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers
```

Run the additive database upgrade on a backed-up database before starting the V2 API. It creates the catalog, immutable checkout snapshots, escrow event log, checkpoint and workspace evidence tables. Existing application data remains available.

In another terminal from the repository root, run the indexer and leave it running.

```sh
cd backend
source .venv/bin/activate
python -m app.services.index_commerce
```

Use `--once` to scan one batch. The indexer starts at `DEPLOYMENT_BLOCK`. The deployment in the example environment uses block `4797751`. The API uses a live contract read for order detail. Order and activity lists catch up as the indexer reads confirmed blocks.

## AI engine

In another terminal from the repository root, start the private AI engine.

```sh
cd ai-engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp -n .env.example .env
```

Set `GEMINI_API_KEY` in the AI engine environment. Set the same randomly generated `TRUSTPAY_AI_SERVICE_TOKEN` in the backend and AI engine environments. Use at least 32 characters and keep the token server-side. Keep this service private to the API and leave the model configuration on a deployment-supported Gemini model.

```sh
uvicorn app.main:app --host 127.0.0.1 --port 8001 --no-proxy-headers
```

## Frontend

In another terminal from the repository root, start the web application.

```sh
cd frontend
npm ci
cp -n .env.example .env.local
npm run dev -- --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000`. For a production build, run `npm run build` and `npm run start -- --hostname 127.0.0.1`. Set `BACKEND_URL` before building if FastAPI runs at another address.

## Wallet setup

Use QDay Aevum Testnet, chain ID `44005`, RPC `https://rpc-test.qday.info`, and native tQDAY for gas. Import tUSD8 at `0x456569838f1d43009A91ebA4263147Afd7233483` with six decimals. Courier and arbitrator roles require an authorized registry administrator. [QDay testnet setup](https://wiki.qday.info/guide/handbook/getting-started/)

FastAPI serves OpenAPI documentation at `http://127.0.0.1:8000/docs`. See [API usage](API.md) and [the demo runbook](DEMO.md).


## Security operations

Start the API with `--no-proxy-headers` as shown above. This keeps forwarded headers from changing the transport identity charged by the rate limiter. A proxy shares its peer budget across clients. For a public deployment, configure trusted-proxy client rate limiting at the ingress with a shared store and keep the origin private. Use TLS for any AI service link that crosses hosts.

To remove expired challenges from an authorized database, run `python -m app.core.cleanup_nonces --batch-size 1000` in the backend environment. Each call is bounded and skips locked rows. Schedule it through the deployment's maintenance process as needed.

## V3 root deployment

Use the [Docker and deployment instructions](DEPLOYMENT.md) to start all services from the repository root. This stack uses its own Compose-managed data volume.

## Reproduce local agent and guest checks

After installing the backend virtual environment, Foundry, PostgreSQL binaries and Node 24:

```sh
bash scripts/test-agent-local.sh
node --test --test-isolation=none scripts/pq-delivery.test.mjs
TRUSTPAY_BROWSER_ORIGIN=http://127.0.0.1:3000 node --test --test-isolation=none scripts/guest-browser.test.mjs
```

The agent test fills temporary PostgreSQL and Anvil instances on loopback ports 55448 and 58545 and stops both at exit. It sends only local Anvil transactions. The guest test needs Chromium and the running loopback frontend.
