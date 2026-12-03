import os
import jwt

from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from fastapi import HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from web3 import Web3

load_dotenv()

SECRET = os.environ["JWT_SECRET"]
ALGORITHM = "HS256"
ISSUER = "qday-trustpay"
AUDIENCE = "trustpay-api"

bearer = HTTPBearer(auto_error=False)


def create_access_token(wallet: str):
    now = datetime.now(timezone.utc)

    return jwt.encode({
        "sub": wallet,
        "iat": now,
        "exp": now + timedelta(minutes=30),
        "iss": ISSUER,
        "aud": AUDIENCE
    }, SECRET, algorithm=ALGORITHM)


def get_current_wallet(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer)
):
    if credentials is None:
        raise HTTPException(401, "Authentication required")

    try:
        payload = jwt.decode(
            credentials.credentials,
            SECRET,
            algorithms=[ALGORITHM],
            issuer=ISSUER,
            audience=AUDIENCE,
            options={"require": ["sub", "exp", "iat", "iss", "aud"]}
        )
        wallet = payload["sub"]
        if not isinstance(wallet, str) or not Web3.is_address(wallet):
            raise jwt.InvalidTokenError("Invalid wallet subject")
        return Web3.to_checksum_address(wallet)

    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid or expired token")
