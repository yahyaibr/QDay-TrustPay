from sqlalchemy.dialects.postgresql import insert

from app.core.database import SessionLocal
from app.models.entities import User, Order
from app.blockchain.contracts import (
    get_order,
    get_creation_tx,
    ESCROW_ADDRESS
)

async def sync_order(order_id: int):
    data = await get_order(order_id)
    tx_hash = await get_creation_tx(order_id)

    async with SessionLocal() as session:
        async with session.begin():

            for role in ("buyer", "seller", "courier"):
                stmt = insert(User).values(
                    wallet_address=data[role]
                ).on_conflict_do_nothing(
                    index_elements=["wallet_address"]
                )

                await session.execute(stmt)

            stmt = insert(Order).values(
                chain_id=44005,
                contract_address=ESCROW_ADDRESS,
                onchain_id=order_id,
                buyer=data["buyer"],
                seller=data["seller"],
                courier=data["courier"],
                product_name="On-chain product",
                product_hash=data["product_hash"],
                price=int(data["price_raw"]),
                seller_guarantee=int(
                    data["seller_guarantee_raw"]
                ),
                tx_hash=tx_hash,
                status=data["status"]
            )

            stmt = stmt.on_conflict_do_update(
                index_elements=[
                    "chain_id",
                    "contract_address",
                    "onchain_id"
                ],
                set_={
                    "status": data["status"]
                }
            )

            await session.execute(stmt)

    return data
