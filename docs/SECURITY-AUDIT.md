# TrustPay security hardening review

The historical V2 review below was performed on `frontend-v2`. The final V3 review follows it and covers `hackathon-v3`. V2 scope includes the FastAPI backend, the internal AI engine, the wallet UI, and source review of the deployed contract interfaces and authorization rules. Solidity verification ran locally in Foundry. PostgreSQL integration tests used a separate disposable database.

## Confirmed findings and remediation

| Severity | Confirmed finding | Remediation and affected files |
|---|---|---|
| High | The AI engine accepted requests without a service credential, including Gemini-backed routes. Direct network access could consume model capacity without backend authorization or evidence checks. | `ai-engine/app/internal_access.py` authenticates a server-only bearer token with constant-time comparison before body parsing and bounds authorized requests. `ai-engine/app/main.py` installs the middleware. `backend/app/services/ai_client.py` sends the credential and disables redirects and ambient proxy configuration. Both environment examples declare `TRUSTPAY_AI_SERVICE_TOKEN`. |
| Medium | The original HTTP limiter skipped GETs, and burst requests could queue expensive RPC and AI work. Uvicorn forwarding-header trust can also change the ASGI peer before middleware runs. | `backend/app/core/http_limits.py` budgets auth, RPC, AI, read and write requests and caps concurrent work and body reads. Forwarded requests share a bucket regardless of header values. `backend/app/blockchain/client.py` caps in-flight RPC calls and the affected API routers preserve HTTP 429. `docs/INSTALLATION.md` requires `--no-proxy-headers` for the backend origin. |
| Medium | PostgreSQL suspension originally blocked sign-in and private order evidence, while some commercial routes checked only one authorization source. | `backend/app/api/auth.py` permits authenticated recovery access. `backend/app/api/commerce.py` applies the database suspension and registry role gates to seller operations, all checkout participants, courier fulfillment evidence, and arbitration access. Participant claims and evidence remain available. The wallet UI checks fresh API status before restricted escrow actions and still relies on the contract for on-chain authorization. |
| Medium | Risk requests accepted caller-supplied history even when the application had registry and indexed order history. | `backend/app/api/ai.py` derives buyer age from IdentityRegistry and prior buyer order counts, dispute rates and cancellation rates from the confirmed index when available. It excludes the assessed order and identifies each field's source. Trailing 24-hour order count and unavailable fields remain explicitly caller-supplied. Amount and collateral ratio still come from the contract. `frontend/src/components/order-ai.tsx` explains the provenance and advisory role. |
| Low | Expired authentication challenges accumulated in PostgreSQL. | `backend/app/core/cleanup_nonces.py` provides an opt-in bounded cleanup using locked-row skipping and a database-clock expiry predicate. `backend/app/api/auth.py` uses the database wall clock for expiry checks and retains atomic conditional nonce consumption. Cleanup was exercised only on the test database. |
| Low | Seller-managed images load from third-party hosts and disclose the visitor's network information. | Reviewed `backend/app/api/commerce.py` and `frontend/src/components/commerce-ui.tsx`. The API validates HTTPS URLs and rejects literal private destinations. The browser suppresses referrers when loading images. Third-party requests and redirect or DNS behavior remain privacy risks. |

## Findings rejected or narrowed

- **SQL injection.** The reviewed order, catalog and history queries use SQLAlchemy bound values. Catalog and order text search escape wildcard characters. Sort columns and role selectors use constrained choices.
- **Stored HTML execution.** The reviewed description, evidence and AI text renderers use React text interpolation. No raw HTML rendering sink was found in these paths. External images remain separate network requests.
- **Server-side image SSRF.** Product URLs are rendered by the browser. The backend and AI engine handle uploaded image bytes for evidence comparison. The AI client URL is deployment configuration and outbound redirects are disabled.
- **Cookie-based CSRF.** Protected routes require an explicit bearer token held in application memory. This flow uses neither an ambient authentication cookie nor a browser-accessible AI service credential. Wallet sign-in requires a signature over a domain-bound challenge.
- **JWT validation bypass.** Validation already pinned HS256, issuer, audience and time claims. The backend now also validates and canonicalizes the wallet subject. Wallet connection by itself does not confer API privileges.
- **Cross-account product updates and seller identity override.** Product edits are scoped to the authenticated owner and new listings derive the seller from the session. Request schemas now explicitly reject extra seller fields. Authorization regression tests cover both cases.
- **Unauthorized evidence access and privilege grants.** The API scopes evidence to eligible participants or registry-authorized arbitrators. The registry checks its administrator role for grants. Tests cover unrelated evidence requests, arbitrator escalation and Solidity role restrictions.
- **Nonce replay and settlement races.** Nonce redemption already used a conditional update that requires an unused, unexpired row. The deployed contract separately checks caller role, order state, deadlines and fund conservation. Checkout terms in a snapshot remain immutable. This review found no atomic guarantee spanning PostgreSQL suspension and a wallet's eventual on-chain submission.
- **Autonomous AI settlement.** AI returns advisory text and model scores. It has no signing key or settlement path. Prompt instructions treat evidence as untrusted, but model output can still be misleading. Authorized human review remains necessary.

## Remaining risks and operational requirements

- **High limitation of deployed V2 escrow.** Disputed funds can remain locked indefinitely. There is no automatic exit from `Disputed` if an authorized arbitrator never resolves it. Participant cancellation and timeout paths apply only to eligible prior states.
- **Medium protocol limitation.** A database suspension cannot prevent direct calls to the deployed contracts. Registry status is authoritative on chain. PostgreSQL suspension gates TrustPay endpoints and UI flows, and effective protocol suspension requires the corresponding registry action by an authorized administrator. Existing quotes or transactions can race a later status change.
- **Medium deployment limitation.** The budgets and concurrency caps are per process. A reverse proxy shares a backend budget, and clients can use multiple network identities. Use a trusted ingress and shared limits for multi-worker deployment. Browser RPC traffic and direct calls to QDay fall outside backend controls.
- **Medium data and custody limitation.** Public escrow participants and amounts are visible on chain. Private claims are access-controlled in the app. The risk index can lag and a deep reorganization requires operator review. Synthetic model training and caller-supplied inputs limit the conclusions.
- **Medium AI threat.** Evidence may contain prompt injection, and model responses may be inaccurate. Consent gates external evidence submission. Use TLS for inter-host AI traffic, keep the service private, and rotate its token in both services together.
- **Low image privacy risk.** Sellers or their image hosts can observe visitor IPs and request timing. A first-party image service could reduce that disclosure. The application does not proxy those URLs.
- **Low maintenance risk.** Schedule the bounded expired-nonce cleanup for the intended database. Audit results are scoped to the checked dependency sets and advisory sources at the time of verification.

## Changed files

- Backend routes and data boundaries in `backend/app/api/{ai,auth,blockchain,commerce,orders}.py`.
- Backend verification and limits in `backend/app/core/{security,http_limits,cleanup_nonces}.py`, `backend/app/blockchain/client.py`, and `backend/app/services/ai_client.py`.
- AI service authorization in `ai-engine/app/internal_access.py` and `ai-engine/app/main.py`.
- Frontend commercial checks and risk labels in `frontend/src/lib/wallet-commerce.ts`, `frontend/src/context/auth-context.tsx`, `frontend/src/components/wallet/wallet-auth.tsx`, `frontend/src/components/{order-detail,order-ai}.tsx`, and `frontend/src/app/seller/page.tsx`.
- Regression tests in `backend/tests/{test_security,test_postgres_v2,test_request_limits}.py` and `ai-engine/tests/test_ai.py`. Configuration examples in `backend/.env.example` and `ai-engine/.env.example`. Operating guidance in `docs/INSTALLATION.md`.

## Verification

| Check | Result |
|---|---|
| Foundry | 55 passed across three suites, including fuzz and invariant tests |
| Backend and PostgreSQL | 49 passed on a fresh migrated disposable PostgreSQL database, including signed nonce replay, cross-account product edits, seller impersonation, suspension and recovery, evidence restrictions, role escalation, expiry cleanup, and GET rate and concurrency checks |
| AI engine | 16 passed, including unauthorized requests and missing service credentials. Gemini calls were mocked |
| Internal service smoke test | A dedicated loopback AI service rejected the unauthenticated health request and accepted authentication from the actual backend client |
| Frontend | Six regression tests passed, plus TypeScript, ESLint and the production build |
| Dependency advisory checks | Full npm audit and both pinned Python requirements audits reported zero known vulnerabilities |

## Final V3 review

| Confirmed issue | Impact and correction |
| --- | --- |
| High · delegated listing substitution | The session key could choose a different product hash, price or guarantee within its seller and budget limits. `CommerceAccount.purchase` now verifies the owner-authorized commitment to the listing reference, exact price, exact guarantee and immutable checkout snapshot hash. Seller and courier must also match the policy. The frontend and worker share a cross-language UTF-8 test vector. Listing edits require a new policy. |
| High · stale prepared authorization | Previously the worker could send a previously signed purchase without checking owner enrollment or current policy. It now locks and checks enrollment and listing state, reads the current factory association and policy against one chain block, verifies the signed calldata and re-simulates before submission. On-chain revocation, emergency disable and expiry also protect against later inclusion. A database suspension only governs the worker. Revocation and inclusion can race in chain order. |
| Medium · permanently occupied worker nonce | Previously a pending or exhausted purchase could freeze the queue. The worker persists an intent before any RPC submission. It retries the identical signed purchase only while authorized, then prepares a zero-value same-nonce replacement after a two-minute pending deadline or four ambiguous attempts. Replacement bytes are persisted before submission. The worker watches the original receipt and confirmed account state and releases the queue only when the nonce is consumed at confirmation depth. |
| Medium · COD dispute lock | Inactivity could lock a disputed order indefinitely. After 30 days, anyone can finalize a return of each original on-chain contribution. Arbitrators can resolve before the deadline, subject to registry authorization, conflict exclusions and the locked-balance cap. The timeout sends funds only to their original contributors. An unresolved claim for additional compensation remains outside the contract. |

The policy resets spending and order counters only when the owner authorizes a new generation. Refunding an order leaves its historical spending charged to that generation. Replay identifiers persist across policy replacement. The session key can invoke only the scoped purchase path and cannot withdraw, administer the policy, grant allowances or sign as the account. ERC-1271 verifies the owner with a chain- and account-bound digest and supports contract owners through SignatureChecker. The account grants the fixed escrow an exact allowance and clears it before returning. A failed escrow call rolls back the allowance, spend and replay state.

COD cash attestation requires the authorized courier and the buyer's EIP-712 signature over the chain, contract, order, parties, exact cash remainder, terms, evidence hash and expiry. It records the signed statement of cash receipt. The physical transfer of cash remains a party assertion. Terminal accounting updates state before token payouts. The four terminal paths cover reservation or delivery timeout, buyer confirmation or inspection timeout, arbitration, and expired disputes. The deployed V2 escrow still depends on an arbitrator for disputed funds.

The dedicated signer must remain available and funded until every uncertain nonce is resolved. A fee ceiling, RPC outage, missing signer or unavailable network can still delay progress. The original purchase can win against its replacement. A confirmed order is recorded if that happens. Three additional blocks are used as operational confirmation depth, and deeper reorganizations require reconciliation. Raw signed bytes remain sensitive database material. Standby with a configured factory permits receipt reconciliation while disabling signing and transaction submission.

### Slither finding-by-finding review

The baseline scan returned 60 items including libraries. These 22 had at least one source element in `contracts/src/`. The other 38 were dependency-only. None of the 22 is an exploitable finding in the reviewed deployment model. The four confirmed issues above were found by tracing application and contract behavior.

| # | Detector and affected code | Disposition |
| --- | --- | --- |
| 1 | `reentrancy-balance` · `ProtectedCOD._deposit` | False positive. Guarded reserve and accept entry points measure the deposit delta around the fixed token call. The final version also guards attestation and dispute transitions. |
| 2 | `reentrancy-balance` · `CommerceEscrow._deposit` | False positive. Guarded order creation and acceptance measure the exact received amount from the immutable token. |
| 3 | `reentrancy-eth` · `CommerceAccount.purchase` | False positive. The library helper appears as an ETH call in the trace, but approval passes zero value. `nonReentrant` blocks nested purchases before the escrow returns the order ID. |
| 4 | `reentrancy-benign` · `CommerceEscrow._deposit` | False positive. The guarded caller writes `totalLocked` only after the exact token receipt check. Settlement paths share the guard. |
| 5 | `reentrancy-benign` · `ProtectedCOD._deposit` | False positive. The collateral total is credited after receipt validation within the guard used by COD mutations. |
| 6 | `timestamp` · `DeliveryProof._verifyDeliveryProof` | Accepted. Block time enforces the signature's explicit expiry. Equality expires the proof. |
| 7 | `timestamp` · `CommerceEscrow.isSolvent` | False positive. The function compares token balance with the locked total. |
| 8 | `timestamp` · `ProtectedCOD._deposit` | False positive. The condition compares token amounts. |
| 9 | `timestamp` · `ProtectedCOD.processTimeout` | Accepted. Block time opens the status-specific fallback at its deadline, including the new dispute recovery window. |
| 10 | `timestamp` · `IdentityRegistry.isAuthorized` | False positive. Authorization compares the profile's activity flag and assigned role. |
| 11 | `timestamp` · `CommerceEscrow.processTimeout` | Accepted. The explicit deadline opens the eligible order-state fallback. |
| 12 | `timestamp` · `IdentityRegistry.register` | False positive. The stored registration timestamp is used as a zero/nonzero enrollment sentinel. |
| 13 | `timestamp` · `CommerceEscrow.openDispute` | Accepted. A delivered order's inspection deadline bounds the dispute window. |
| 14 | `timestamp` · `ProtectedCOD.dispute` | Accepted. Parties can dispute while the delivery or inspection window remains open. The dispute starts its own deadline. |
| 15 | `timestamp` · `CommerceEscrow._deposit` | False positive. The comparison validates the credited token amount. |
| 16 | `timestamp` · `CommerceEscrow.confirmDelivery` | Accepted. An authorized courier must deliver before the order deadline and submit a live signature. |
| 17 | `timestamp` · `CommerceEscrow.markShipped` | Accepted. Only the seller can ship before its deadline. |
| 18 | `timestamp` · `CommerceAccount.authorize` | Accepted. A new policy must have a future expiry. |
| 19 | `timestamp` · `CommerceAccount.purchase` | Accepted. Block time determines expiry and the UTC-day spend bucket. A purchase near midnight can fall into either adjacent bucket. The cumulative cap applies in both cases. |
| 20 | `timestamp` · `CommerceEscrow.acceptOrder` | Accepted. The seller acceptance window ends at the deadline. |
| 21 | `timestamp` · `ProtectedCOD._requireOpen` | Accepted. Strictly-before eligibility and at-or-after timeout meet at the same boundary. |
| 22 | `pragma` · first-party and OpenZeppelin sources | Informational. The compatible `^0.8.24` and dependency constraints compile together under the pinned Solidity 0.8.24 configuration. |

Reproduce with `cd contracts && slither . --json /tmp/trustpay-v3-slither.json`. Count entries that contain an element with `source_mapping.filename_relative` beginning with `src/`. Slither's `--filter-paths 'lib/'` reports 20 because it also drops two mixed first-party/library traces. Validator timestamp discretion is accepted for expiry and timeout boundary decisions, with no use as randomness.

The final scan returned the same 22 findings in scope. Foundry passed 78 tests, including six 1,000-case fuzz tests and dedicated V3 invariant campaigns for spending, scope, replay, solvency and conservation. The disposable backend suite passed 63 tests, including actual signed transactions on loopback Anvil. The AI image passed 16 tests without networking. The frontend passed seven regressions, ESLint and its production Docker build. The npm audit and both pinned Python requirement audits found no known advisories.

The restarted Compose project retained its database volume and used the additive migration. PostgreSQL, backend, AI and frontend passed health checks. A mobile Chromium smoke test reached the marketplace from Agent Control. The worker stayed in standby. The Aevum factory script completed a dry run, and the compiler input for Blockscout was generated locally. Subsequent live deployment and source verification were completed on 4 December 2026, as documented below.

## Final live validation — 4 December 2026

During the live Order #4 demonstration, two additional application
issues were identified and corrected:

| Issue | Correction |
|---|---|
| Buyer-account ownership masked the seller role | Frontend selects seller during Created and Accepted states, then buyer for delivery and settlement. |
| Backend evidence authorization rejected a dual-role buyer-account owner | Factory ownership is checked for a seller submitting delivery evidence in the Shipped state. |

Five backend and seven frontend regression tests passed.

Final validation totals:

- Foundry: 78 passed.
- Backend: 68 passed.
- Frontend: 14 passed.
- AI engine: 16 passed.
- Offline post-quantum verification: 3 passed.
- Mobile browser smoke test: 1 passed.
- Total: 180 passed across the final test runs.
- Four deployed contracts source-verified.
- Five successful live transaction receipts.
- Gitleaks source and reachable Git history: no detected leaks.
- Docker rebuild and runtime checks passed.
- Agent submission disabled after the demonstration.

The live order reached Completed with zero locked funds.
Protocol solvency returned true.

Remaining limitations include targeted rather than exhaustive
multi-role coverage, indefinite disputes in the deployed V2 escrow,
validator timestamp discretion, and the absence of an independent
production security audit.

Foundry lint warnings remain subject to review. Passing tests and
source verification do not establish the absence of vulnerabilities.
