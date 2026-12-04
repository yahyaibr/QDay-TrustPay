"""Run a bounded event scan continuously, or process one batch with --once."""
import argparse
import asyncio
import logging
import os

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from web3 import Web3
from web3._utils.events import get_event_data

from app.services.catalog_terms import matches_snapshot
from app.models.commerce import Checkout, IndexCursor, OrderEvent
from app.blockchain.client import w3, verify_network
from app.blockchain.contracts import ESCROW_ADDRESS, escrow, get_order
from app.core.database import SessionLocal
from app.models.entities import Order, User

EVENTS = {Web3.to_hex(Web3.keccak(text=f"{abi['name']}({','.join(arg['type'] for arg in abi['inputs'])})")): abi
          for abi in escrow.abi if abi["type"] == "event"}


async def index_batch():
    await verify_network()
    latest = await w3.eth.block_number
    async with SessionLocal.begin() as db:
        await db.execute(insert(IndexCursor).values(
            contract=ESCROW_ADDRESS, next_block=int(os.environ["DEPLOYMENT_BLOCK"])
        ).on_conflict_do_nothing())
        cursor = await db.scalar(select(IndexCursor).where(IndexCursor.contract == ESCROW_ADDRESS).with_for_update())
        if cursor.previous_hash:
            previous = await w3.eth.get_block(cursor.next_block - 1)
            if Web3.to_hex(previous["hash"]) != cursor.previous_hash:
                raise RuntimeError("Escrow index checkpoint changed. Rebuild the projection before resuming.")
        end = min(cursor.next_block + 499, latest - 3)
        if end < cursor.next_block:
            return False
        checkpoint = await w3.eth.get_block(end)
        logs = await w3.eth.get_logs({"address": ESCROW_ADDRESS, "fromBlock": cursor.next_block,
                                      "toBlock": end, "topics": [list(EVENTS)]})
        changes = {}
        for log in sorted(logs, key=lambda entry: (entry["blockNumber"], entry["logIndex"])):
            decoded = get_event_data(w3.codec, EVENTS[Web3.to_hex(log["topics"][0])], log)
            order_id = decoded["args"]["orderId"]
            tx = Web3.to_hex(log["transactionHash"])
            if decoded["event"] == "OrderCreated":
                changes[order_id] = tx
            else:
                changes.setdefault(order_id, None)
            details = {key: Web3.to_hex(value) if isinstance(value, bytes) else str(value)
                       for key, value in decoded["args"].items()}
            await db.execute(insert(OrderEvent).values(tx_hash=tx, log_index=log["logIndex"], block=log["blockNumber"],
                                                       order_id=str(order_id), event=decoded["event"], details=details).on_conflict_do_nothing())
        for order_id, tx in changes.items():
            data = await get_order(order_id, block_identifier=end)
            if tx is None:
                current = await db.scalar(select(Order).where(Order.chain_id == 44005, Order.contract_address == ESCROW_ADDRESS, Order.onchain_id == order_id))
                if current is None:
                    continue
                current.status = data["status"]
                continue
            for role in ("buyer", "seller", "courier"):
                await db.execute(insert(User).values(wallet_address=data[role]).on_conflict_do_nothing())
            product = await db.get(Checkout, data["product_hash"])
            name = product.terms["name"] if product and matches_snapshot(product.terms, data) else "On-chain product"
            row = insert(Order).values(
                chain_id=44005, contract_address=ESCROW_ADDRESS, onchain_id=order_id,
                buyer=data["buyer"], seller=data["seller"], courier=data["courier"], product_name=name,
                product_hash=data["product_hash"], price=int(data["price_raw"]),
                seller_guarantee=int(data["seller_guarantee_raw"]), tx_hash=tx, status=data["status"],
            )
            await db.execute(row.on_conflict_do_update(index_elements=["chain_id", "contract_address", "onchain_id"],
                                                       set_={"status": data["status"], "product_name": name}))
        confirmed_checkpoint = await w3.eth.get_block(end)
        if checkpoint["hash"] != confirmed_checkpoint["hash"]:
            raise RuntimeError("Chain changed while reading the index batch")
        cursor.previous_hash = Web3.to_hex(checkpoint["hash"])
        cursor.next_block = end + 1
        return end < latest - 3


async def main(once):
    while True:
        try:
            more = await index_batch()
        except Exception:
            if once:
                raise
            logging.exception("Escrow index batch failed")
            more = False
        if once:
            return
        await asyncio.sleep(0.2 if more else 8)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true")
    asyncio.run(main(parser.parse_args().once))
