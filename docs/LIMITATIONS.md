# V3 limitations

- Native EntryPoint, factory, bundler, stablecoin paymaster, Checkout and ERC-8004 integration are blocked by incomplete verified deployment information.
- The worker supports one listing per authorization and one configured session signer. It polls catalog prices and gates on an approved on-chain seller. Advanced reputation scoring, push notifications and automated timeout preparation are pending.
- The scoped account is deployed and source-verified on Aevum. A live autonomous purchase and complete settlement were demonstrated in Order #4.
- ML-DSA validates offline merchant evidence. Key onboarding and application integration remain pending.
- The guest route shows public marketplace and protocol activity. Wallet-authorized actions need a real Aevum account.
- The protected COD contract is locally tested. Its marketplace workflow and deployment remain open, along with merchant webhooks and a standalone agent identity registry.
- TrustPay V3 is publicly hosted on Azure Container Apps with persistent Neon PostgreSQL storage.
- [Live demonstration](https://trustpay-v2.delightfulrock-58b38949.francecentral.azurecontainerapps.io/) and [recorded demo video](https://youtu.be/iQYxNPVXrlE) are available.
- The `trustpay-v2` hostname identifies the second infrastructure deployment, not the application version.
- Cloud validation confirmed frontend, backend and authenticated AI health checks, successful database migrations, and retrieval of completed Order #4 with all five indexed lifecycle events.
- Gemini and autonomous transaction submission are intentionally disabled in the public deployment. No agent signing private key is stored on Azure.
- Full cloud wallet workflows and AI analysis have not been exhaustively validated.
- The hosted database does not contain all original local marketplace metadata.
- First-party code is licensed under Apache-2.0, except files carrying explicit SPDX license identifiers.

- The demonstration uses distinct buyer and seller addresses controlled by the same owner. Physical delivery is simulated.
- Custom session authorization is not native ERC-4337 account abstraction.
- ML-DSA-65 verification is offline, not native on-chain post-quantum verification.
- Multi-role authorization has targeted regression coverage; other role combinations require additional validation.
- Disputed funds in the deployed V2 escrow can remain locked indefinitely if arbitration is unavailable.
- An independent security audit is required before production use.
