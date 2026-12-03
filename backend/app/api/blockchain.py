import logging

from fastapi import APIRouter, HTTPException
from web3 import Web3

from app.blockchain.client import (
    network_info,
    token_info,
    wallet_balance
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/blockchain",
    tags=["Blockchain"]
)


@router.get("/network")
async def get_network():
    try:
        return await network_info()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Network query failed")
        raise HTTPException(503, "Blockchain unavailable")


@router.get("/token")
async def get_token():
    try:
        return await token_info()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Token query failed")
        raise HTTPException(503, "Token service unavailable")


@router.get("/balance/{wallet}")
async def get_balance(wallet: str):

    if not Web3.is_address(wallet):
        raise HTTPException(400, "Invalid wallet address")

    try:
        return await wallet_balance(wallet)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Balance query failed")
        raise HTTPException(503, "Balance service unavailable")
