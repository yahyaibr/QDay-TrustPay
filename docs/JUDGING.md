# Judging evidence

The [official challenge page](https://qday.io/builder-challenge) gives the seven weights below. The table summarizes implementation evidence and remaining open items, rather than predicting judging scores.

| Criterion | Weight | Evidence | Open items |
| --- | ---: | --- | --- |
| Innovation and originality | 20 | Custom smart account with scoped session keys, on-chain spending caps, replay protection and exact listing-term enforcement. Autonomous tUSD8 purchase demonstrated in Order #4. | Advanced reputation scoring and expanded agent policies. |
| Technical quality and platform integration | 15 | Four source-verified contracts on Aevum, complete tUSD8 payment lifecycle, 180 automated tests across final test runs. | Native ERC-4337, ERC-8004, Checkout and paymaster integrations remain unavailable due to incomplete verified deployment information. |
| Safety, trust and controls | 15 | On-chain spending limits, expiry, revocation, seller and courier restrictions, ERC-1271 delivery signatures, replay protection and worker recovery tests. | Independent audit and broader multi-role testing. Disputed funds can remain locked if arbitration is unavailable. |
| Real-world utility | 15 | Dual-sided escrow, merchant collateral, delegated purchasing, signed delivery and human arbitration. Protected COD locally tested. | COD deployment, marketplace integration and merchant webhooks. |
| User experience and presentation | 15 | Agent Control Center, mobile Chromium guest navigation test, public HTTPS application and completed demo video. | Exhaustive cloud wallet workflows and independent mobile validation. |
| Demo clarity and on-chain execution | 10 | Order #4 completed on Aevum: 0.2 tUSD8 purchase, 0.1 tUSD8 collateral, zero remaining locked funds and five successful lifecycle receipts. All five events retrieved through the hosted API. | Hosted autonomous transaction submission remains disabled for safety. |
| Comprehensive documentation | 10 | Architecture, installation, deployment, security review, archived transaction receipts, limitations and Apache-2.0 licensing with existing SPDX identifiers preserved. | Production readiness documentation and independent audit. |

## Public demonstration

- [Live TrustPay V3 application](https://trustpay-v2.delightfulrock-58b38949.francecentral.azurecontainerapps.io/)
- [Recorded demo video](https://youtu.be/iQYxNPVXrlE)
- [DoraHacks submission](https://dorahacks.io/build/53268/)
- [Order #4 settlement transaction](https://explorer-test.qday.info/tx/0x9758b2496fa16e6cd922d0c702f8e7c583c9cb3820674c381ffc8ecd80adc5b9)

The Azure hostname contains v2 because it identifies the second
infrastructure deployment. The hosted application is TrustPay V3.

Frontend, backend and authenticated AI health checks returned HTTP 200.
Neon PostgreSQL migrations succeeded, and the hosted API returned
Order #4 with Completed status and all five indexed lifecycle events.

Gemini and autonomous transaction submission are intentionally disabled
in the hosted demonstration. Full cloud wallet workflows and AI
analysis have not been exhaustively validated.

## Acceptance evidence

| # | Scenario | Status | Reproduction |
| --- | --- | --- | --- |
| 1 | Authorized purchase | Implemented and verified | `test_agent_local_chain.py` submits and confirms a locally signed transaction. |
| 2 | Per-transaction ceiling | Implemented and verified | `testFuzz_OverTransactionCap`, 1,000 inputs. |
| 3 | Daily and cumulative ceilings | Implemented and verified | `testDailyAndCumulativeLimits` and the V3 spending invariant. |
| 4 | Unauthorized seller and substituted listing terms | Implemented and verified | `testWrongSeller`, `testEachPurchaseTermIsBoundIndependently` and 1,000 fuzzed substitutions. |
| 5 | Unauthorized token or target function | Implemented and verified | Immutable escrow/token and `testSessionCannotWithdrawOrApprove`. |
| 6 | Expiry | Implemented and verified | `testExpired`. |
| 7 | Revocation | Implemented and verified | `testRevoked` and `testEmergencySwitchRequiresNewPolicy`. |
| 8 | Replay | Implemented and verified | `testReplay` and V2 cross-contract, cross-order and cross-chain delivery replay tests. |
| 9 | Concurrent caps | Implemented and verified | Same-block sequential submissions in `testDailyAndCumulativeLimits` exercise the EVM's serialized state transitions. |
| 10 | Modified PQ signature | Implemented and verified | `pq-delivery.test.mjs` exercises modification, wrong signer, expiry and replay. |
| 11 | Prompt injection | Implemented and verified | `test_listing_text_cannot_override_scope_or_limits`. Worker has no input path from an LLM. |
| 12 | Duplicate settlement | Implemented and verified | V2 `test_RevertDoublePayment` and COD `testAttestedCashSettlesAndCannotBePaidTwice`. |
| 13 | Successful settlement | Implemented and verified | V2 `test_CompletePayment` and local `testContractBuyerDeliverySettlement`. |
| 14 | Timeout recovery | Implemented and verified | `testPurchaseAndTimeout`, V2 timeout suite and the COD test that returns original contributions after a 30-day disputed lock. |
| 15 | Human arbitration | Implemented and verified | V2 unauthorized resolution test and COD independent arbitrator test. |
| 16 | Account and EOA workflows | Partially implemented | Live smart-account purchase, owner delivery signature and settlement validated. Courier used CLI; exhaustive browser coverage remains open. |
| 17 | Financial values across DB, UI and chain | Partially implemented | Backend PostgreSQL, actual local worker and frontend amount tests pass. Live Order #4 confirms 0.2 tUSD8 purchase, 0.1 collateral and zero remaining locked funds. |
| 18 | Agent retries | Implemented and verified | Anvil covers one confirmed order, suspended, revoked and expired authorizations, and cancellation of a pending purchase with its original nonce. Unit tests cover retry exhaustion, identical raw bytes and standby reconciliation. |

The original sixteen acceptance scenarios remain verified in their stated scope. Live Order #4 additionally demonstrates smart-account purchasing, exact financial accounting, delivery and settlement. All five lifecycle receipts succeeded. Four deployed contracts are source-verified. Exhaustive wallet-browser coverage remains open.

## Final validation

| Area | Result |
| --- | --- |
| Foundry | 78 passed in seven suites. Six fuzz tests ran 1,000 cases each. The V2 and two V3 invariant suites each ran 256 campaigns at depth 128, or 32,768 handler calls per suite. |
| Backend | 63 integration and unit tests passed, plus five targeted multi-role evidence regression tests, for 68 total. |
| AI engine | 16 passed in the production image with networking disabled. |
| Frontend | Fourteen tests passed, including seven targeted role-selection regressions and the cross-language scope digest. ESLint, TypeScript and the Docker Turbopack production build passed. |
| Post-quantum | Three offline ML-DSA tests passed. |
| Browser | One mobile Chromium guest navigation regression passed against the loopback Compose frontend. |
| Dependencies | npm and both pinned Python requirements audits found zero known vulnerabilities. |
| Slither | 27 contracts, 102 detectors, 22 first-party or mixed findings individually dispositioned. See the [security review](SECURITY-AUDIT.md). |
| Compose | PostgreSQL, backend, AI engine and frontend passed health checks. The indexer and worker were running, init exited successfully, and the worker's submission flag was false. |
| Aevum live execution | Order #4 completed successfully. All five receipts are archived under [evidence](evidence/). Four deployed contracts have verified source code. |

## Final testnet evidence — 4 December 2026

- 180 automated tests passed across the final test runs.
- Four deployed contracts source-verified on QDay Explorer.
- Five successful transaction receipts for Order #4.
- 0.2 tUSD8 autonomous purchase and 0.1 tUSD8 seller collateral.
- Final status: Completed, zero remaining locked funds.
- Escrow solvency check returned true.
- Source and reachable Git history scans reported no detected secrets.

These results represent implementation evidence, not predicted judging scores.
