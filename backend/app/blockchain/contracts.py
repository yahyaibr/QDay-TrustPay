import asyncio
import os
import json
from pathlib import Path
from web3 import Web3
from app.blockchain.client import w3, verify_network
from app.core.numbers import uint_string

ABI_DIR = Path(__file__).parent / "abis"

REGISTRY_ADDRESS = Web3.to_checksum_address(
    os.environ["REGISTRY_ADDRESS"]
)

ESCROW_ADDRESS = Web3.to_checksum_address(
    os.environ["ESCROW_ADDRESS"]
)

registry = w3.eth.contract(
    address=REGISTRY_ADDRESS,
    abi=json.loads(
        (ABI_DIR / "IdentityRegistry.json").read_text()
    )
)

escrow = w3.eth.contract(
    address=ESCROW_ADDRESS,
    abi=json.loads(
        (ABI_DIR / "CommerceEscrow.json").read_text()
    )
)

STATUSES = [
    "Created",
    "Accepted",
    "Shipped",
    "Delivered",
    "Completed",
    "Cancelled",
    "Disputed",
    "Resolved"
]


async def get_order(order_id: int, block_identifier="latest"):
    await verify_network()

    order = await escrow.functions.getOrder(
        order_id
    ).call(block_identifier=block_identifier)

    return {
        "order_id": order_id,
        "buyer": order[0],
        "seller": order[1],
        "courier": order[2],
        "price_raw": uint_string(order[3]),
        "seller_guarantee_raw": uint_string(order[4]),
        "locked_amount_raw": uint_string(order[5]),
        "deadline": order[6],
        "product_hash": Web3.to_hex(order[7]),
        "shipping_hash": Web3.to_hex(order[8]),
        "delivery_hash": Web3.to_hex(order[9]),
        "status": STATUSES[order[10]]
    }


async def protocol_stats():
    await verify_network()

    users, next_order, locked, solvent = await asyncio.gather(
        registry.functions.totalUsers().call(),
        escrow.functions.nextOrderId().call(),
        escrow.functions.totalLocked().call(),
        escrow.functions.isSolvent().call(),
    )
    return {
        "registry": REGISTRY_ADDRESS,
        "escrow": ESCROW_ADDRESS,
        "total_users": users,
        "total_orders": next_order - 1,
        "total_locked_raw": uint_string(locked),
        "solvent": solvent,
    }



async def get_creation_tx(order_id: int):
    await verify_network()

    start = int(os.environ["DEPLOYMENT_BLOCK"])
    latest = await w3.eth.block_number

    while start <= latest:
        end = min(start + 999, latest)

        logs = await escrow.events.OrderCreated().get_logs(
            from_block=start,
            to_block=end,
            argument_filters={"orderId": order_id}
        )

        if logs:
            return Web3.to_hex(logs[0]["transactionHash"])

        start = end + 1

    raise LookupError("Order creation transaction not found")
