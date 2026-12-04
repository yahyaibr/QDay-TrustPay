# TrustPay V2 demo

## Preparation

1. Start PostgreSQL, FastAPI, its separate event indexer, and Next.js using the [installation guide](INSTALLATION.md). Start the private AI engine if presenting advisory features.
2. Prepare distinct buyer, seller, courier and arbitrator wallets on QDay Aevum. Provision testnet gas, tUSD8 for the buyer and seller, and registry permissions. Courier and arbitrator authorization require a registry administrator.
3. Verify the overview loads protocol stats and displays recent indexed events. Have the seller sign in, open Seller center, and create an active product with a public HTTPS image and a collateral amount no greater than the price.

## Happy path

1. The buyer signs in, browses the product and enters the courier wallet at checkout. Review the token approval and escrow request in MetaMask. After confirmation the app opens the actual order.
2. The seller opens the same order from Seller center, posts collateral, accepts, submits a shipping note and marks the order shipped.
3. The buyer saves a delivery note and signs a delivery proof on the order page. Share the proof directly with the assigned courier.
4. The courier pastes the proof into the same order and confirms delivery. The buyer inspects the package and accepts delivery to release payment. The timeline links to the indexed settlement transaction.

## Dispute path

1. For a separate shipped or eligible delivered order, the buyer or seller saves a claim and opens a dispute on chain. The other participant can submit their own claim.
2. From the dispute detail, explain the model's synthetic training data and the unverified claim inputs. Ask for explicit consent before running Gemini reasoning or comparing photographs.
3. The arbitrator opens the order from the arbitration queue, reviews the evidence, enters the buyer allocation, checks the displayed seller allocation, explicitly confirms the split and reviews the transaction in the wallet.
4. After indexing catches up, open the resolution event and show the settled allocations. Use testnet funds and approve each demonstration transaction manually.

## V3 storyboard, approximately four minutes

| Time | Show |
| --- | --- |
| 0:00–0:40 | A buyer and a merchant need delivery assurances. Open the guest catalog and explain the two escrow deposits. |
| 0:40–1:30 | On a configured testnet deployment, connect as owner, open Agent Control, inspect account and balance, and authorize one listing with an expiry and spending caps. |
| 1:30–2:25 | Start the worker. Show its history and the purchase receipt when confirmed. Run the local over-cap and wrong-seller tests to demonstrate rejection. |
| 2:25–3:25 | Show seller collateral, delivery proof, and human acceptance. Use the existing V2 settlement receipt if the V3 live transaction is pending. |
| 3:25–4:00 | Open the dispute evidence flow and explain advisory AI and human resolution. Show the existing V2 resolution receipt and the difference between worker-paid gas and native sponsorship. |
