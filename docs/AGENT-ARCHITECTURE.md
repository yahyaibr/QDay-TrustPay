# Autonomous purchase worker

```mermaid
flowchart LR
  Owner -->|wallet transactions| Factory
  Factory --> Account[Commerce account]
  Owner -->|Bearer session| API
  API --> DB[(PostgreSQL)]
  Worker -->|read catalog and prepare transaction| DB
  Worker -->|simulate and submit| Account
  Account --> Escrow[V2 CommerceEscrow]
  Escrow --> Indexer
  Indexer --> DB
```

The task stores account, policy generation, listing ID, state and receipt reference. One task per account and policy prevents duplicate scheduling. The worker checks chain ID, configured escrow, factory ownership, current policy, seller registry authorization, integer price, budget and balance. Listing text is committed as data in the checkout snapshot. Only typed policy fields and the snapshot digest drive authorization. The dedicated key has no owner privileges and cannot access other wallet funds.

After simulation the worker commits a signed transaction in `ready`. It rechecks owner and policy authorization before recording submission intent in `prepared`, then rechecks again before sending. The `pending` state means the RPC accepted or observed the transaction. One PostgreSQL advisory lock serializes signing and submission. After four ambiguous attempts or two minutes pending, `cancelling` uses a zero-value replacement at the same nonce. The worker retains both the purchase and the replacement until it can reconcile confirmed chain state. Reserve the signer for this worker and keep it funded for pending nonce recovery.

An authorized buyer can follow a confirmed order from history, see deadlines and invoke the existing permissionless timeout action. The worker does not submit timeouts automatically. The factory account address and policy generation provide audit identity. A standalone agent registry, seller reputation scoring and outbound notifications remain open.
