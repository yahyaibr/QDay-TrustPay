# QDay TrustPay

## Secure Commerce & Delivery Protection Protocol

AI-assisted commerce escrow protocol built on QDay Testnet using tUSD8.

## Overview

TrustPay protects buyers and sellers through programmable escrow,
seller collateral, signed delivery verification and dispute resolution.

## Core Features

- Blockchain identity and role management
- Buyer payment escrow
- Seller collateral protection
- EIP-712 delivery verification
- Automated settlement and refunds
- On-chain dispute resolution
- Wallet authentication
- Machine learning fraud detection
- Gemini dispute analysis
- Gemini Vision product comparison

AI provides advisory recommendations only and cannot transfer funds.

## Architecture

    Buyer / Seller / Courier / Arbitrator
                    |
           Next.js Frontend
              /          |
         FastAPI      Wallet
          /    |         |
    PostgreSQL AI     QDay Testnet
               |         |
        Gemini + ML   Smart Contracts
                         |
                       tUSD8

## Technology Stack

- Solidity 0.8.24
- OpenZeppelin 5.0.2
- Foundry
- Python and FastAPI
- PostgreSQL
- Scikit-learn and Isolation Forest
- Google Gemini
- Next.js and TypeScript
- MetaMask, Wagmi and Viem

## Blockchain Deployment

Chain ID: 44005

RPC: https://rpc-test.qday.info

Deployment block: 4797751

| Contract | Address |
|---|---|
| tUSD8 | 0x456569838f1d43009A91ebA4263147Afd7233483 |
| IdentityRegistry | 0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc |
| CommerceEscrow | 0x14189945a10B4F41d8ca7eC8780F00A04269CcdD |

## Verified Testnet Results

- 5 registered identities
- 3 on-chain orders
- 2 completed payments
- 1 resolved dispute
- Zero remaining locked funds
- Protocol solvency verified

### Payment Settlement Transaction

0x0e5d604308d8935e3694fc6e53716fc41669f7b3e4956d766aab653225f28294

### Dispute Resolution Transaction

0x074951b7fa6bc0dfffc507af6d0ddf8b5f1d284b967b04246df3f3379eb383db

## Security Validation

| Test Suite | Passed | Failed |
|---|---:|---:|
| Smart Contracts | 55 | 0 |
| Backend | 22 | 0 |
| AI Engine | 13 | 0 |
| Total | 90 | 0 |

- 2,000 fuzz test runs
- 32,768 invariant handler calls
- Fund conservation and solvency validation
- Replay protection
- Unauthorized settlement rejection
- Double payment and refund prevention
- API authorization and input validation
- Successful frontend production build
- Zero npm audit findings at testing time

## Repository Structure

- contracts/ - Smart contracts and Foundry tests
- backend/ - API and blockchain integration
- ai-engine/ - Machine learning and Gemini services
- frontend/ - Web application
- docs/ - Security reports and demonstration evidence

## Business Model

Target customers include merchants, marketplaces and delivery providers.

Proposed revenue models include transaction fees, merchant subscriptions
and enterprise API integrations.

## Current Limitations

- Testnet prototype, not production-ready.
- Centralized authorized arbitration.
- Funds may remain locked if arbitrators are unavailable.
- Delivery signatures do not prove package contents.
- Synthetic ML training and evaluation data.
- Some automated tests use mocked dependencies.
- Protected cash-on-delivery is not implemented.
- Application signatures are EIP-712, not native post-quantum signatures.
- Static analysis warnings require further review.
- Independent security audit required before production.

## Author

Yahya Ibrahimi

Built for the Aevum Builder Challenge #1.
