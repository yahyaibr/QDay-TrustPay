# TrustPay API

FastAPI exposes the live request schemas at `/docs` and `/openapi.json`. The frontend proxies requests through `/api/backend`. Raw token amounts and V2 order IDs are decimal strings. Token amounts represent millionths of one tUSD8. Raw amounts are canonical base-10 integer strings, for example `"500000"` for 0.5 tUSD8. Order event prices, collateral, and settlement allocations use the same representation within the event details.

| Method and route | Access | Behavior |
|---|---|---|
| GET `/orders/stats` | Public | Live counts, locked balance and solvency |
| GET `/commerce/products` | Public | Active listings. Accepts `q`, `category`, `sort` and `page` |
| GET `/commerce/products/{id}` | Public | Active product details |
| GET `/commerce/seller/products` | Active wallet | Wallet-owned listings including inactive products |
| POST `/commerce/seller/products` | Authorized seller | Creates a listing owned by the authenticated wallet |
| PUT `/commerce/seller/products/{id}` | Authorized owner | Replaces listing fields. Use `active: false` to deactivate |
| POST `/commerce/products/{id}/checkout` | Authorized buyer | Validates the expected raw price and collateral and the assigned courier, then persists canonical checkout terms |
| GET `/commerce/orders` | Active wallet | Paginated index query. Roles are `mine`, `seller`, `courier`, `disputes` and `arbitrator`. The arbitration queue requires registry authorization |
| GET `/commerce/orders/{id}` | Public | Live escrow order, matching catalog snapshot and indexed event history |
| GET `/commerce/activity` | Public | Most recent indexed escrow events |
| GET `/commerce/orders/{id}/evidence` | Participants or eligible arbitrator | Role-scoped evidence. Dispute claims are private prior to dispute and unavailable to couriers unless they supplied the item |
| POST `/commerce/orders/{id}/evidence` | Eligible participant | Stores text evidence and returns its commitment hash |
| POST `/ai/orders/{id}/risk` | Buyer or seller | Advisory scoring. Transaction amount and collateral ratio come from the contract |
| POST `/ai/orders/{id}/dispute` | Buyer or seller | Advisory Gemini reasoning with the `X-Evidence-Consent: true` header |
| POST `/ai/orders/{id}/compare-images` | Buyer or seller | Advisory comparison using two files up to 5 MiB each and the `X-Evidence-Consent: true` header |

Sign-in uses `POST /auth/challenge` followed by `POST /auth/verify` with the challenge nonce and wallet signature. Send the returned token as `Authorization: Bearer <token>`. `GET /auth/me` confirms the active server-side identity. Typical failures use FastAPI's `detail` response field and HTTP status codes including 401, 403, 404, 409, 413, 422, 429 and 503. List endpoints return at most 12 entries per page. Order list responses expose the indexed block checkpoint.

Checkout returns terms and a product hash for the wallet transaction. The API and indexer attach a catalog snapshot only when the on-chain buyer, seller, courier, price and collateral match the snapshot. An external contract caller can still create an independent order with different terms.

## V3 agent endpoints

- `GET /agents/purchases` lists the authenticated owner's task history.
- `POST /agents/purchases` accepts `{"product_id":"<catalog ID>"}` after on-chain authorization. Retrying the same account and policy returns the existing task.
- `POST /agents/purchases/<task_id>/stop` stops an owner's watching task. Once signing begins, use on-chain revocation for financial protection.

The merchant catalog routes in this document and the existing order workspace support authenticated polling. Use `GET /commerce/orders?role=seller` for an authenticated seller's indexed orders and `GET /commerce/orders/<id>` for the public on-chain state and receipt timeline. Private evidence requires participant authorization. Merchant webhooks are pending.

### Merchant polling example

Use a short-lived wallet-authenticated JWT. The demonstration reads your own catalog and order queue and retrieves the latest order receipt timeline.

```sh
read -rs TRUSTPAY_MERCHANT_TOKEN
export TRUSTPAY_MERCHANT_TOKEN
node scripts/merchant-demo.mjs
unset TRUSTPAY_MERCHANT_TOKEN
```

Run the shell command with a wallet authorized as a seller. A remote demo URL requires HTTPS. The script rejects redirects so its credential stays on the configured host. The raw amounts are six-decimal integer strings.
