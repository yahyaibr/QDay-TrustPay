import asyncio

from app.services.order_sync import sync_order
from app.blockchain.contracts import protocol_stats, w3
from app.core.database import engine

async def main():
    try:
        stats = await protocol_stats()
        total = stats["total_orders"]

        print(f"On-chain orders: {total}")

        for order_id in range(1, total + 1):
            order = await sync_order(order_id)

            print(
                f"[SYNC] Order #{order_id}: "
                f"{order['status']}"
            )

        print("[PASS] Synchronization completed")

    finally:
        await engine.dispose()
        await w3.provider.disconnect()

if __name__ == "__main__":
    asyncio.run(main())
