"""Run a bounded cleanup of expired challenges on an authorized database."""
import argparse
import asyncio

from sqlalchemy import delete, func, select

from app.core.database import SessionLocal, engine
from app.models.entities import AuthNonce


async def cleanup_expired_nonces(batch_size: int) -> int:
    if not 1 <= batch_size <= 10000:
        raise ValueError("Batch size must be between 1 and 10000")
    async with SessionLocal.begin() as db:
        expired = select(AuthNonce.nonce).where(AuthNonce.expires_at <= func.clock_timestamp()).order_by(
            AuthNonce.expires_at, AuthNonce.nonce
        ).limit(batch_size).with_for_update(skip_locked=True)
        result = await db.execute(delete(AuthNonce).where(
            AuthNonce.nonce.in_(expired), AuthNonce.expires_at <= func.clock_timestamp()
        ))
        return result.rowcount


async def main(size):
    try:
        print(f"Expired nonces removed: {await cleanup_expired_nonces(size)}")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch-size", type=int, default=1000)
    asyncio.run(main(parser.parse_args().batch_size))
