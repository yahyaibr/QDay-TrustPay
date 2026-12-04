# Commerce accounts and QDay infrastructure

Aevum RPC returned chain ID 44005. Read-only calls found 1,496 bytes at tUSD8, 2,889 at IdentityRegistry and 11,248 at CommerceEscrow. tUSD8 returned six decimals, and the escrow getters returned the configured token and registry.

| Component | Address |
| --- | --- |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| IdentityRegistry | `0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc` |
| CommerceEscrow | `0x14189945a10B4F41d8ca7eC8780F00A04269CcdD` |

The [wallet guide](https://wiki.qday.info/Knowledge/technical/developer-guide/wallet-integration), [architecture](https://wiki.qday.info/Knowledge/technical/system-architecture/smart-account-architecture) and [Starter Kit](https://drive.google.com/file/d/1QvkDX_lgbnKh4wZHc-gWMpWsn8YdHCOu/view) describe account abstraction, session keys and stablecoin fees. The tested public RPC returned method unavailable for `eth_supportedEntryPoints`. The public documentation leaves the Aevum deployment addresses and bundler details unpublished and shows a planned SDK interface. The official [payment guide](https://wiki.qday.info/Knowledge/technical/developer-guide/payment-development) documents tUSD8 transfer support and describes Checkout. This implementation uses standard ERC-20 allowance and transferFrom semantics. No tUSD8 permit, native Checkout API, or ERC-8004 registry address was independently verified.

The TrustPay factory maps each owner to a commerce account with immutable token and escrow targets. The account registers itself as buyer and owns escrow positions. The MetaMask owner keeps control of withdrawals, cancellations, dispute opening and acceptance. The frontend obtains owner-to-account association from the configured factory. Delivery uses escrow EIP-712 domains and EIP-1271 validation with an account- and chain-bound owner signature. EOA delivery signs the existing typed data.

V3 uses ordinary Aevum transactions. A dedicated session EOA pays tQDAY for delegated purchases. The contract build and local tests establish V2 contract compatibility. V3 factory deployment and live purchase receipts are pending.
