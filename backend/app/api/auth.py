import secrets

from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, update, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from web3 import Web3
from eth_account import Account
from eth_account.messages import encode_defunct

from app.core.database import get_db
from app.core.security import (
    create_access_token,
    get_current_wallet
)
from app.models.entities import User, AuthNonce

router = APIRouter(prefix="/auth", tags=["Authentication"])


class ChallengeRequest(BaseModel):
    wallet: str = Field(min_length=42, max_length=42)


class VerifyRequest(ChallengeRequest):
    nonce: str = Field(min_length=64, max_length=64)
    signature: str = Field(min_length=132, max_length=132)


def normalize_wallet(wallet):
    if not Web3.is_address(wallet):
        raise HTTPException(400, "Invalid wallet address")

    return Web3.to_checksum_address(wallet)


@router.post("/challenge")
async def challenge(
    data: ChallengeRequest,
    db: AsyncSession = Depends(get_db)
):
    wallet = normalize_wallet(data.wallet)
    nonce = secrets.token_hex(32)
    now = datetime.now(timezone.utc)
    expiry = now + timedelta(minutes=5)

    message = (
        "QDay TrustPay Authentication\n"
        "Domain: 127.0.0.1:3000\n"
        f"Wallet: {wallet}\n"
        "Chain ID: 44005\n"
        "Purpose: Sign in only. No transaction authorization.\n"
        f"Nonce: {nonce}\n"
        f"Issued At: {now.isoformat()}\n"
        f"Expiration Time: {expiry.isoformat()}"
    )

    db.add(AuthNonce(
        nonce=nonce,
        wallet_address=wallet,
        message=message,
        expires_at=expiry,
        used=False
    ))

    await db.commit()

    return {
        "wallet": wallet,
        "nonce": nonce,
        "message": message,
        "expires_at": expiry
    }


@router.post("/verify")
async def verify(
    data: VerifyRequest,
    db: AsyncSession = Depends(get_db)
):
    wallet = normalize_wallet(data.wallet)

    result = await db.execute(
        select(AuthNonce).where(
            AuthNonce.nonce == data.nonce,
            AuthNonce.wallet_address == wallet,
            AuthNonce.used.is_(False),
            AuthNonce.expires_at > func.now()
        )
    )

    challenge = result.scalar_one_or_none()

    if challenge is None:
        raise HTTPException(401, "Invalid or expired challenge")

    try:
        recovered = Account.recover_message(
            encode_defunct(text=challenge.message),
            signature=data.signature
        )
    except Exception:
        raise HTTPException(401, "Invalid signature")

    if recovered.lower() != wallet.lower():
        raise HTTPException(401, "Signature mismatch")

    consumed = await db.execute(
        update(AuthNonce)
        .where(
            AuthNonce.nonce == data.nonce,
            AuthNonce.wallet_address == wallet,
            AuthNonce.used.is_(False),
            AuthNonce.expires_at > func.now()
        )
        .values(used=True)
        .returning(AuthNonce.nonce)
    )

    if consumed.scalar_one_or_none() is None:
        await db.rollback()
        raise HTTPException(401, "Challenge already consumed")

    await db.execute(
        insert(User)
        .values(wallet_address=wallet, active=True)
        .on_conflict_do_nothing(
            index_elements=["wallet_address"]
        )
    )

    user = await db.get(User, wallet)

    if not user.active:
        await db.rollback()
        raise HTTPException(403, "Account suspended")

    await db.commit()

    return {
        "access_token": create_access_token(wallet),
        "token_type": "bearer",
        "expires_in": 1800
    }


@router.get("/me")
async def me(
    wallet: str = Depends(get_current_wallet),
    db: AsyncSession = Depends(get_db)
):
    user = await db.get(User, wallet)

    if user is None or not user.active:
        raise HTTPException(403, "Account unavailable")

    return {
        "wallet": wallet,
        "authenticated": True
    }
