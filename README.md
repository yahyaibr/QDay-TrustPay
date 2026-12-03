# QDay TrustPay V2

TrustPay combines a seller-managed marketplace with payment escrow, seller collateral, signed delivery confirmation and human-led dispute settlement on QDay Aevum Testnet. The application uses Next.js, Tailwind CSS, TypeScript, Wagmi, Viem, FastAPI, PostgreSQL, Solidity, Foundry, Isolation Forest and Gemini.

- [Install and run](docs/INSTALLATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API](docs/API.md)
- [Demo runbook](docs/DEMO.md)
- [V2 implementation and verification](docs/V2-IMPLEMENTATION.md)

## QDay deployment

| Setting | Value |
|---|---|
| Chain ID | 44005 |
| RPC | `https://rpc-test.qday.info` |
| Explorer | [QDay Aevum Testnet](https://explorer-test.qday.info) |
| Deployment block | 4797751 |
| IdentityRegistry | `0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc` |
| CommerceEscrow | `0x14189945a10B4F41d8ca7eC8780F00A04269CcdD` |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| tUSD8 precision | 6 decimal places |

## Repository

- `frontend/` contains the web application and wallet integration.
- `backend/` contains API, persistence and the event indexer.
- `ai-engine/` contains Isolation Forest and Gemini advisory services.
- `contracts/` contains Solidity and Foundry tests.
- `docs/` contains operating instructions and deployment evidence.

TrustPay is a testnet application. An independent security review is required before production use.

Built by Yahya Ibrahimi for the Aevum Builder Challenge #1.
