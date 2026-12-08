# QDay TrustPay V3

### Secure Agentic Commerce on QDay Aevum

## Live Demo & Submission

- **Live application:** [Open TrustPay V3](https://trustpay-v2.delightfulrock-58b38949.francecentral.azurecontainerapps.io/)
- **Demo video:** [Watch on YouTube](https://youtu.be/iQYxNPVXrlE)
- **Hackathon submission:** [DoraHacks](https://dorahacks.io/build/53268/)
- **On-chain proof:** [Order #4 final settlement](https://explorer-test.qday.info/tx/0x9758b2496fa16e6cd922d0c702f8e7c583c9cb3820674c381ffc8ecd80adc5b9)

TrustPay V3 is hosted on Azure Container Apps with persistent
PostgreSQL storage provided by Neon.

The `trustpay-v2` hostname is an Azure infrastructure deployment
identifier, not the application version. The hosted application
is TrustPay V3.


TrustPay is an AI-assisted decentralized commerce platform
that enables autonomous agents to purchase products using
tUSD8 under enforceable on-chain spending policies.

It combines autonomous payments, dual-sided escrow,
seller collateral, cryptographic delivery verification
and human-led dispute resolution.

## On-chain Security Guarantees

CommerceAccount.sol enforces delegated purchase authorization
on-chain through scoped session keys, expiry, seller and courier
restrictions, transaction and cumulative spending limits,
replay protection and exact listing-term commitments.

AI services remain advisory and cannot authorize or release funds.

## Key Innovations

- Autonomous agent purchasing with scoped session keys.
- Custom smart accounts with enforceable spending limits.
- Transaction, daily and cumulative purchase budgets.
- Exact product and checkout commitment verification.
- Policy expiration, revocation and emergency controls.
- Persistent transaction reconciliation and replay protection.
- Dual-sided escrow using tUSD8.
- ERC-1271 smart account delivery signatures.
- AI-assisted fraud detection and dispute analysis.
- Offline ML-DSA-65 post-quantum delivery attestations.
- Protected Cash on Delivery prototype.

## Live Aevum Demonstration

TrustPay successfully executed an autonomous purchase
and completed its entire escrow settlement lifecycle
on QDay Aevum Testnet.

| Metric | Result |
|---|---|
| Network | QDay Aevum Testnet |
| Chain ID | 44005 |
| Order | #4 |
| Autonomous purchase | 0.2 tUSD8 |
| Seller collateral | 0.1 tUSD8 |
| Total escrow | 0.3 tUSD8 |
| Final order status | Completed |
| Remaining locked funds | 0 tUSD8 |
| Protocol solvency | True |
| ERC-1271 verification | Successful |
| Indexed lifecycle events | 5/5 |

### On-chain Evidence

- [Autonomous purchase](https://explorer-test.qday.info/tx/0xceb46dee2f70bea6b901b1a086a46dd2531184e4bfd1c2da8728abf6e22343fd)
- [Seller acceptance](https://explorer-test.qday.info/tx/0x8d586b652f8d10859474a02556480d77c3584d3efae14e6bf1d8b82b1de9f0cf)
- [ERC-1271 delivery confirmation](https://explorer-test.qday.info/tx/0xf9c4452683c3b5d2bb3aca83c5ffa693bcc59b29508bf244a46e24919ee60957)

- [Shipping confirmation](https://explorer-test.qday.info/tx/0x31023921519cbd97e072dca8199a37a13b0f6184d6247e1800734f26d0a60b15)
- [Final settlement](https://explorer-test.qday.info/tx/0x9758b2496fa16e6cd922d0c702f8e7c583c9cb3820674c381ffc8ecd80adc5b9)

Full transaction receipts: [Deployment evidence](docs/evidence/).

## Verified Smart Contracts

All four contracts used in the live deployment have
verified source code on QDay Explorer.

| Contract | Explorer |
|---|---|
| IdentityRegistry | [Verified](https://explorer-test.qday.info/address/0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc) |
| CommerceEscrow | [Verified](https://explorer-test.qday.info/address/0x14189945a10B4F41d8ca7eC8780F00A04269CcdD) |
| CommerceAccountFactory | [Verified](https://explorer-test.qday.info/address/0xeBcD67647CcC97684bf43a55285Bdd9Ff6daE836) |
| CommerceAccount | [Verified](https://explorer-test.qday.info/address/0x6E64A37ABaA455c1C265c007cAB3CaBD3A421408) |

## Security and Validation

| Test Suite | Passed |
|---|---:|
| Solidity and Foundry | 78 |
| Backend and integration | 68 |
| Frontend | 14 |
| AI Engine | 16 |
| Post-Quantum | 3 |
| Browser E2E | 1 |
| **Total** | **180** |

- Zero failed or skipped tests across the final test runs.
- 98,304 invariant test calls across three suites.
- Gitleaks source and reachable Git history scans:
  no detected secrets.
- Docker deployment and runtime validation completed.
- Frontend TypeScript validation completed.
- Automated transaction submission disabled after testing.

These results do not constitute an independent security audit.

## Architecture

    Buyer / Autonomous Agent
              |
       Scoped Session Key
              |
       Commerce Smart Account
              |
         tUSD8 Escrow
          /       \
       Seller    Courier
          \       /
       Signed Delivery
              |
       Payment Settlement

AI services provide advisory analysis.
They cannot independently authorize or release escrow funds.

## Network Configuration

| Setting | Value |
|---|---|
| Chain ID | 44005 |
| RPC | https://rpc-test.qday.info |
| Explorer | https://explorer-test.qday.info |
| tUSD8 | 0x456569838f1d43009A91ebA4263147Afd7233483 |
| Token decimals | 6 |
| Solidity | 0.8.24 |

## Technology Stack

- Blockchain: Solidity, Foundry, QDay Aevum, tUSD8.
- Frontend: Next.js, TypeScript, Tailwind CSS, Wagmi, Viem.
- Backend: FastAPI, PostgreSQL, Python.
- AI: Isolation Forest and Gemini.
- Infrastructure: Docker Compose, Azure Container Apps, Azure Container Registry and Neon PostgreSQL.
- Cryptography: EIP-712, ERC-1271 and offline ML-DSA-65.

## Documentation

- [Installation](docs/INSTALLATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Agent architecture](docs/AGENT-ARCHITECTURE.md)
- [Smart accounts](docs/SMART-ACCOUNTS.md)
- [Session keys](docs/SESSION-KEYS.md)
- [API reference](docs/API.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Demo runbook](docs/DEMO.md)
- [Security review](docs/SECURITY-AUDIT.md)
- [Post-quantum design](docs/POST-QUANTUM.md)
- [Judging evidence](docs/JUDGING.md)
- [Known limitations](docs/LIMITATIONS.md)
- [V2 implementation](docs/V2-IMPLEMENTATION.md)
- [Roadmap](docs/ROADMAP.md)

## Limitations

TrustPay is a testnet prototype.

The live demonstration uses separate buyer and seller
addresses controlled by the same wallet owner.
Physical delivery is simulated.

Smart accounts use custom delegated authorization,
not native ERC-4337 infrastructure.

ML-DSA-65 verification is performed offline.
Native on-chain post-quantum verification is not implemented.

ProtectedCOD is locally tested but is not part of the
verified live deployment.

Multi-role authorization has targeted regression coverage.
Other role combinations require further validation.

Disputed funds in the deployed escrow can remain locked
indefinitely if the authorized arbitrator becomes unavailable.

Native ERC-4337, ERC-8004, Checkout and paymaster integrations
remain unimplemented due to incomplete verified deployment information.

The hosted demonstration has passed frontend, backend and
authenticated AI health checks. Order #4 and all five indexed
lifecycle events were retrieved successfully.

Gemini and autonomous transaction submission are intentionally
disabled in the hosted demonstration. Full cloud wallet workflows
and AI analysis remain to be validated.

An independent security audit is required before
production deployment.

## Author

Built by Yahya Ibrahimi for the
PQA Labs Aevum Builder Challenge #1.

## License

Apache-2.0, except files carrying explicit SPDX license identifiers. MIT-licensed Solidity files retain their existing license. See [LICENSE](LICENSE) and [NOTICE](NOTICE.md).
