# TrustPay V2 architecture

```mermaid
flowchart LR
  Wallet[MetaMask] --> Web[Next.js workspace]
  Web -->|Same-origin API proxy| API[FastAPI]
  Web -->|Simulate then request wallet approval| Chain[QDay Testnet]
  API -->|Live order and registry reads| Chain
  API --> DB[(PostgreSQL)]
  Indexer[Escrow event indexer] -->|Bounded log queries| Chain
  Indexer -->|Atomic projection and checkpoint| DB
  API -->|Consent-gated evidence| AI[Private AI engine]
  AI --> Gemini[Gemini]
```

## Commerce state

The deployed escrow controls balances, participants, role checks, deadlines and settlements. The registry provides authorization. PostgreSQL stores seller listings, canonical checkout snapshots, text evidence, and a projection for discovery, filtering and event history.

The API serializes catalog terms with sorted JSON keys and hashes the canonical representation with Keccak-256. The snapshot includes the product, terms, participants, network and escrow. Listing edits create new terms for later checkout. The backend verifies observable on-chain terms before attaching a snapshot.

The indexer processes at most 500 blocks per batch, three blocks behind the head, records the checkpoint block hash and commits the projection and its checkpoint together. A checkpoint mismatch stops progress and surfaces in the indexer logs. Rebuilding the derived index after a deep reorganization is an operator task. Wallet lists may lag. Open order pages fetch the latest contract state regardless of indexing lag.

## Delivery and arbitration

The buyer signs the deployed EIP-712 `Delivery` message. The message covers the order ID, buyer, courier, evidence hash and expiry. The domain covers chain ID and verifying contract. The application checks the digest when signing and verifies an externally shared proof before simulating courier submission. The contract verifies the signature again and enforces the assigned courier and order state.

Gemini input is untrusted evidence and generated output is advisory text. The AI engine has no signing credentials or settlement integration. An authorized arbitrator enters and confirms a settlement split in the order UI and then reviews the simulated transaction in their wallet. The contract enforces conservation of locked funds.

## V3 purchase worker

The [agent architecture](AGENT-ARCHITECTURE.md) documents the PostgreSQL execution log, restricted signer and factory association. V3 reuses the V2 escrow and delivery state machine.

## Protected cash on delivery prototype

`ProtectedCOD.sol` is an optional, separate escrow. Reservation locks the buyer deposit for one day. Seller acceptance adds agreed collateral and opens a 14-day delivery window. The cash due is the original price minus the reservation deposit and moves offline. A courier submits the buyer's signature over order terms, remainder and evidence digest. Buyer acceptance or the end of a two-day inspection releases the deposit and returns the guarantee to the seller. When acceptance or delivery is missed, the contract returns posted collateral. A buyer or seller can dispute before the deadline. Only an independent authorized human arbitrator can award refusal compensation or allocate locked funds in a wrong-item claim. Cash recovery outside escrow remains an offline process.

Both buyer and courier can misrepresent physical events. Their cryptographic attestation establishes authorship and agreement on the claimed payment, while physical verification belongs to the merchant and courier. Local tests cover matching and modified evidence, timeout and human resolution. The marketplace and Aevum deployment for this prototype are pending.
