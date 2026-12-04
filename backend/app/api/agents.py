import os
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.api.commerce import DB, Wallet, find_product
from app.blockchain.client import w3
from app.models.agent import PurchaseTask
from app.services.agent_chain import account_contract, purchase_scope, registered_commerce_account

router = APIRouter(prefix="/agents", tags=["Commerce Agents"])


class StartPurchase(BaseModel):
    product_id: str = Field(pattern=r"^[a-f0-9]{32}$")


def task_data(task):
    return {field: getattr(task, field) for field in (
        "id", "account", "policy_id", "product_id", "status", "attempts", "message", "tx_hash", "order_id"
    )}


@router.get("/purchases")
async def purchases(db: DB, wallet: Wallet):
    tasks = await db.scalars(select(PurchaseTask).where(PurchaseTask.owner == wallet.lower())
                             .order_by(PurchaseTask.id).limit(100))
    return [task_data(task) for task in tasks]


@router.post("/purchases")
async def start_purchase(data: StartPurchase, db: DB, wallet: Wallet):
    if not os.environ.get("COMMERCE_ACCOUNT_FACTORY"):
        raise HTTPException(503, "Commerce account factory is unavailable")
    product = await find_product(db, data.product_id)
    try:
        address = await registered_commerce_account(wallet)
        if address is None:
            raise HTTPException(409, "Create your commerce account first")
        account = account_contract(address)
        policy_id = await account.functions.policyId().call()
        policy = await account.functions.policy().call()
        disabled = await account.functions.disabled().call()
        block = await w3.eth.get_block("latest")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(503, "Commerce account could not be verified") from exc
    if (
        disabled or policy[7] <= block["timestamp"] or policy[1].lower() != product.seller
        or policy[3] != purchase_scope(product, address, policy[2])[3]
    ):
        raise HTTPException(409, "Authorize a live policy for this listing first")

    await db.execute(insert(PurchaseTask).values(
        id=uuid4().hex, owner=wallet.lower(), account=address.lower(),
        policy_id=str(policy_id), product_id=product.id,
    ).on_conflict_do_nothing(index_elements=["account", "policy_id"]))
    task = await db.scalar(select(PurchaseTask).where(
        PurchaseTask.account == address.lower(), PurchaseTask.policy_id == str(policy_id)
    ).with_for_update())
    if task.owner != wallet.lower() or task.product_id != product.id:
        raise HTTPException(409, "Policy already has a purchase task")
    if task.status == "stopped":
        task.status = "watching"
        task.message = "Waiting for an eligible listing"
        task.check_after = 0
    await db.commit()
    return task_data(task)


@router.post("/purchases/{task_id}/stop")
async def stop_purchase(task_id: str, db: DB, wallet: Wallet):
    task = await db.scalar(select(PurchaseTask).where(
        PurchaseTask.id == task_id, PurchaseTask.owner == wallet.lower()
    ).with_for_update())
    if task is None:
        raise HTTPException(404, "Purchase task unavailable")
    if task.status not in ("watching", "ready"):
        raise HTTPException(409, "Use on-chain revocation once submission may have started")
    task.raw_tx = None
    task.replacement_raw_tx = None
    task.tx_hash = None
    task.status = "stopped"
    task.message = "Stopped by owner"
    await db.commit()
    return task_data(task)
