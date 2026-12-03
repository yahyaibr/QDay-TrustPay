# TrustPay V2 implementation

## Implemented workflows

- The shared TrustPay interface provides responsive navigation, wallet connection, QDay network status, signed authentication, tUSD8 balance, loading and failure states, and transaction feedback.
- The dashboard loads on-chain protocol metrics, indexed events, and separate wallet-specific order counts.
- Sellers create, edit and deactivate PostgreSQL listings. The marketplace supports search, category filters, sort order, pagination, product detail, and server-validated checkout terms.
- Buyer and seller payments check the actual token balance and allowance. Each wallet write is simulated first. Checkout extracts the order ID from the escrow receipt and opens the order detail.
- My orders, Seller center, Delivery and Disputes share indexed discovery and live order detail. The detail shows participants, escrow terms, deadlines, evidence, lifecycle events and settlement details, with wallet actions gated by role and contract state.
- Delivery uses the deployed EIP-712 domain and message. A buyer signs the proof and shares it with the assigned courier, who verifies and submits it from the order page.
- Dispute participants submit claims. They can run advisory risk assessment and, with explicit consent, Gemini claim or image review. Authorized arbitrators enter the split, explicitly confirm it and submit the simulated settlement from their wallet.

## Architecture decisions

The deployed contracts remain the source of truth for funds, authorization and settlement. The database separates editable listings from immutable checkout terms. The browser checks the returned terms against the listing reviewed at checkout. The API and indexer require a match with the live order's identifiable terms before attaching a catalog snapshot.

The event index is a separate process with a durable, block-hash-verified checkpoint. The worker reads bounded ranges behind the confirmed head and commits the logs, order projections and checkpoint together. On-chain detail can show a newly confirmed state before the filtered lists catch up.

Wallet authentication uses a challenge bound to an explicitly configured browser domain. Wallet and chain changes invalidate the in-memory session and discard its cached workspace queries. Role-sensitive access also depends on the backend and contract. Mutation requests are size-limited and rate-limited. The browser sends a request for each wallet action only after the user chooses it, and retains the pending hash in the current browser tab when confirmation is uncertain.

## Modified files

| Area | Files |
|---|---|
| Web routes, design and branding | `frontend/src/app/`, `frontend/src/components/shell.tsx`, `frontend/src/components/commerce-ui.tsx`, `frontend/public/trustpay.svg` |
| Commerce and wallet integration | `frontend/src/components/order-list.tsx`, `order-detail.tsx`, `order-ai.tsx`, `frontend/src/components/wallet/`, `frontend/src/lib/{commerce,delivery,wallet-commerce}.ts`, `frontend/src/context/auth-context.tsx`, `frontend/src/config/wagmi.ts` |
| API and security | `backend/app/api/{commerce,auth,ai}.py`, `backend/app/main.py`, `backend/app/core/http_limits.py`, `backend/app/blockchain/contracts.py` |
| Data and indexing | `backend/app/models/commerce.py`, `backend/app/core/init_db.py`, `backend/app/services/index_commerce.py` |
| Regression and integration coverage | `backend/tests/test_commerce_v2.py`, `backend/tests/test_postgres_v2.py` |
| Setup | Root and frontend READMEs, backend and frontend environment examples, frontend proxy configuration, and the guides in `docs/` |

## APIs and database migration

The `/commerce` namespace adds public product, order detail and activity queries, authenticated wallet and seller lists, seller product mutations, checkout snapshots and scoped text evidence. Existing stats and AI routes are retained. Gemini calls now require the explicit consent header. [API reference](API.md)

Run `python -m app.core.init_db` before starting the API and indexer. Revision `0001_commerce_v2` adds `catalog_products`, `checkout_snapshots`, `escrow_events_v2`, `escrow_cursor_v2`, and `workspace_evidence_v2`. The migration is serialized with a PostgreSQL advisory lock and recorded in `trustpay_schema_migrations`. The revision adds tables alongside the baseline schema.

## Verification

| Check | Result |
|---|---|
| Foundry | 55 passed, including role, settlement, replay, fuzz and solvency coverage |
| Backend | 27 passed, including five new tests and the opt-in disposable PostgreSQL integration test |
| AI engine | 13 passed with mocked Gemini calls |
| PostgreSQL | Upgraded a baseline schema and reran the migration successfully |
| Live QDay and indexer | Read-only verification of the deployed escrow. The event index caught up across 16 bounded batches and exposed actual activity and order history |
| TypeScript, ESLint, production build | Passed |
| Chromium | Live dashboard, signed challenge with a simulated injected wallet, wallet-switch session isolation, six mobile navigation routes at 390 px, and a dynamic order detail with indexed transaction history |
| npm audit | Zero findings in the full and runtime dependency trees |
| pip-audit | Zero known vulnerabilities reported for the pinned backend and AI requirements |

The backend and AI suites can be run with `python -m pytest -q` inside their service directories. To include the PostgreSQL integration test, initialize a disposable database, point `DATABASE_URL` to it and set `TRUSTPAY_DISPOSABLE_DB=1`. The test writes temporary identities and products into that database.

## Known limitations and manual validation

- The contract accepts caller-supplied terms. An external caller can create an order outside the catalog flow. Enforcing catalog terms for every caller would require an approved contract upgrade, such as an escrow entry point that validates a signed quote with a nonce and expiry.
- Product image URLs identify seller-managed public images. The checkout snapshot commits the URL. Product images can change at their source. Hosting immutable objects or adding image content hashes would strengthen provenance.
- The application stores text evidence. Images selected for Gemini comparison are transient. Gemini analysis and risk scoring are available to order buyers and sellers. Arbitrators review persisted text evidence in the dispute workspace. The delivery proof is transferred directly between participants and the current browser verifier supports MetaMask EOA signatures. Wallets using contract signatures need additional application support.
- The indexer waits three blocks before indexing. A deeper reorganization requires operator review and a rebuild of derived data after backup. The live contract order remains authoritative.
- AI analysis is advisory. Photographs and receipt signatures do not establish package contents, participant claims are unverified, and the risk model uses synthetic training data and user-supplied history.
- API rate limits and duplicate transaction tracking are local to one API process and one browser tab respectively. A multi-worker public deployment needs shared rate limiting, external request timeouts, and a formal operational and security review. Wallet tabs can independently initiate another valid purchase using the same terms.
- A full demonstration with real MetaMask wallets, funded testnet roles and live Gemini evidence submission remains a manual validation step. The verification here used local signing and Foundry settlement tests, and QDay was accessed read-only. [Demo runbook](DEMO.md)
