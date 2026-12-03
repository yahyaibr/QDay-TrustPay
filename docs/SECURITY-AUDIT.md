# TrustPay security hardening review

Branch `frontend-v2`. Scope includes the FastAPI backend, the internal AI engine, the wallet UI, and source review of the deployed contract interfaces and authorization rules. Solidity verification ran locally in Foundry. PostgreSQL integration tests used a separate disposable database.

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

- **High protocol limitation.** Disputed funds can remain locked indefinitely. There is no automatic exit from `Disputed` if an authorized arbitrator never resolves it. Participant cancellation and timeout paths apply only to eligible prior states.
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
