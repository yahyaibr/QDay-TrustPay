# QDay TrustPay - Installation Guide

## Prerequisites

- Git
- Python 3.14
- Node.js 24
- Docker and Docker Compose
- Foundry
- MetaMask
- Google Gemini API key

## 1. Clone the repository

git clone --recurse-submodules https://github.com/yahyaibr/QDay-TrustPay.git
cd QDay-TrustPay

## 2. Smart contracts

cd contracts
forge build
forge test -vv
cd ..

## 3. Backend

cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

Replace the password and JWT secret placeholders.
Use the same database password in DATABASE_URL.
Generate secure random secrets using Python secrets.

docker compose up -d --wait
python -m app.core.init_db
uvicorn app.main:app --host 127.0.0.1 --port 8000

## 4. AI Engine - Separate terminal

cd ai-engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

Configure your Gemini API key.

uvicorn app.main:app --host 127.0.0.1 --port 8001

## 5. Frontend - Separate terminal

cd frontend
npm ci
npx next typegen
npx tsc --noEmit
cp .env.example .env.local
npm run dev

Open http://127.0.0.1:3000

## 6. Wallet Configuration

Network: QDay Testnet
Chain ID: 44005
RPC: https://rpc-test.qday.info
Native currency: ETH

## 7. Security Notes

Never commit real environment files or private keys.
Use only testnet funds.
AI recommendations are advisory only.
The existing deployment is configured for demonstration.
Marketplace participants and some demo order IDs are fixed.
Production use requires further security hardening.
