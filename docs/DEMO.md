# TrustPay V3 — Hackathon demonstration

## Demo links

- [Public HTTPS application](https://trustpay-v2.delightfulrock-58b38949.francecentral.azurecontainerapps.io/)
- [Recorded demonstration](https://youtu.be/iQYxNPVXrlE)
- [DoraHacks submission](https://dorahacks.io/build/53268/)

## Version clarification

V2 introduced the decentralized commerce and dual-sided escrow
workflow. V3 extends this foundation with scoped smart accounts,
delegated purchasing, spending policies and transaction reconciliation.

The Azure hostname `trustpay-v2` identifies the second infrastructure
deployment. The hosted application is TrustPay V3.

## Verified Aevum demonstration — Order #4

| Metric | Result |
| --- | --- |
| Network | QDay Aevum Testnet |
| Chain ID | 44005 |
| Autonomous purchase | 0.2 tUSD8 |
| Seller collateral | 0.1 tUSD8 |
| Total escrow | 0.3 tUSD8 |
| Final status | Completed |
| Remaining locked funds | 0 tUSD8 |
| Indexed lifecycle events | 5/5 |

### Transaction evidence

1. [Autonomous purchase](https://explorer-test.qday.info/tx/0xceb46dee2f70bea6b901b1a086a46dd2531184e4bfd1c2da8728abf6e22343fd)
2. [Seller acceptance](https://explorer-test.qday.info/tx/0x8d586b652f8d10859474a02556480d77c3584d3efae14e6bf1d8b82b1de9f0cf)
3. [Shipping confirmation](https://explorer-test.qday.info/tx/0x31023921519cbd97e072dca8199a37a13b0f6184d6247e1800734f26d0a60b15)
4. [ERC-1271 delivery confirmation](https://explorer-test.qday.info/tx/0xf9c4452683c3b5d2bb3aca83c5ffa693bcc59b29508bf244a46e24919ee60957)
5. [Final settlement](https://explorer-test.qday.info/tx/0x9758b2496fa16e6cd922d0c702f8e7c583c9cb3820674c381ffc8ecd80adc5b9)

Full transaction receipts are archived in [evidence](evidence/).

## Judge walkthrough

1. Open the public application and inspect protocol activity.
2. Review the custom commerce account and scoped authorization.
3. Explain the enforced seller, courier, expiry, spending limits,
   replay protection and exact checkout commitments.
4. Inspect the five transaction receipts for Order #4.
5. Confirm that the order is Completed with zero locked funds.
6. Explain advisory AI, human arbitration and the remaining limitations.

## Suggested four-minute presentation

| Time | Demonstration |
| --- | --- |
| 0:00-0:40 | Commerce problem and dual-sided escrow architecture. |
| 0:40-1:30 | Scoped smart accounts and enforceable spending policies. |
| 1:30-2:25 | Autonomous purchase and Order #4 transaction evidence. |
| 2:25-3:25 | Seller collateral, shipping, ERC-1271 delivery and settlement. |
| 3:25-4:00 | Public deployment, advisory AI and honest limitations. |

## Public deployment verification

The following were confirmed on the hosted deployment:

- Frontend HTTPS returned HTTP 200.
- Backend API returned HTTP 200.
- Authenticated internal AI health check returned HTTP 200.
- Neon PostgreSQL migrations succeeded.
- Order #4 returned Completed with five indexed lifecycle events.

The public order evidence can also be inspected directly:

    curl -fsS https://trustpay-v2.delightfulrock-58b38949.francecentral.azurecontainerapps.io/api/backend/commerce/orders/4

## Demonstration boundaries

- Gemini and autonomous transaction submission are disabled in
  the hosted deployment.
- The original autonomous purchase was executed on QDay testnet.
- Buyer and seller addresses were controlled by the same owner.
- Physical delivery was simulated.
- Protected COD is locally tested but not deployed.
- Native ERC-4337 and ERC-8004 integrations are not implemented.
- Disputed funds may remain locked indefinitely if arbitration
  is unavailable.
- Full cloud wallet workflows and AI analysis require further testing.

For local reproduction, see [Installation](INSTALLATION.md),
[Deployment](DEPLOYMENT.md), [Judging evidence](JUDGING.md)
and [Known limitations](LIMITATIONS.md).
