"""Poll catalog and Aevum with a dedicated, scoped transaction signer."""
import argparse
import asyncio
import logging
import os
import time

from eth_account import Account
from eth_account._utils.legacy_transactions import Transaction
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import undefer
from web3 import Web3
from web3.exceptions import ContractLogicError, TransactionNotFound

from app.blockchain.client import token, verify_network, w3
from app.blockchain.contracts import ESCROW_ADDRESS, registry
from app.core.database import SessionLocal
from app.models.agent import PurchaseTask
from app.models.commerce import Checkout, Product
from app.services.agent_chain import account_contract, factory_contract, purchase_scope
from app.models.entities import User

MAX_ATTEMPTS = 4
CONFIRMATION_DEPTH = 3
PENDING_SECONDS = 120
RETRY_SECONDS = 15
REPLACEMENT_SECONDS = 60
IN_FLIGHT = ("ready", "prepared", "pending", "cancelling")


def purchase_reference(task):
    return Web3.keccak(text=f"TrustPay purchase v1:{task.id}")


def fee_ceiling():
    return int(os.environ.get("AGENT_MAX_FEE_WEI", "100000000000000000"))


def eligible_listing(product, policy, remaining, balance):
    return (
        product is not None and product.active
        and product.seller == policy[1].lower()
        and 0 < product.guarantee_raw <= product.price_raw
        and product.price_raw <= min(policy[4], remaining, balance)
    )


async def authorized_purchase(db, task, signer, block, factory):
    owner_address = Web3.to_checksum_address(task.owner)
    # Serialize a local suspension with signing and submission.
    owner = await db.get(User, owner_address, with_for_update=True)
    if owner is None or not owner.active:
        return None, "Owner enrollment is unavailable"
    account = account_contract(task.account)
    at = {"block_identifier": block["number"]}
    if (await factory.functions.accounts(owner_address).call(**at)) != account.address:
        return None, "Account ownership changed"
    current_id = await account.functions.policyId().call(**at)
    policy = await account.functions.policy().call(**at)
    disabled = await account.functions.disabled().call(**at)
    if (
        str(current_id) != task.policy_id or policy[0] != signer.address or disabled
        or block["timestamp"] >= policy[7]
    ):
        return None, "Policy is expired, revoked, or assigned to another key"
    product = await db.get(Product, task.product_id, with_for_update=True)
    if product is None or not product.active or product.seller != policy[1].lower():
        return None, "Authorized listing is unavailable"
    terms, digest, listing, commitment = purchase_scope(product, account.address, policy[2])
    if commitment != policy[3]:
        return None, "Listing terms changed. Authorize the revised listing"
    return (account, current_id, policy, product, terms, digest, listing), None


async def prepare(db, task, signer, block, factory):
    authorization, error = await authorized_purchase(db, task, signer, block, factory)
    if error:
        task.status, task.message = "failed", error
        return

    account, current_id, policy, product, terms, digest, _ = authorization
    now = block["timestamp"]
    spent = await account.functions.spent().call()
    daily = await account.functions.dailySpent(current_id, now // 86400).call()
    remaining = min(policy[5] - daily, policy[6] - spent)
    balance = await token.functions.balanceOf(account.address).call()
    if not eligible_listing(product, policy, remaining, balance):
        task.message = "Waiting for listing eligibility, budget, or funding"
        return
    if not await registry.functions.isAuthorized(policy[1], Web3.keccak(text="SELLER_ROLE")).call():
        task.message = "Seller registry authorization is unavailable"
        return

    action = purchase_call(authorization, task)
    context = {"from": signer.address}
    try:
        await action.call(context)
        gas = await action.estimate_gas(context)
    except ContractLogicError:
        task.message = "On-chain simulation rejected the purchase"
        return

    gas_price = await w3.eth.gas_price
    gas = gas * 120 // 100
    if gas * gas_price > fee_ceiling() or await w3.eth.get_balance(signer.address) < gas * gas_price:
        task.message = "Session signer gas is unavailable or exceeds the fee ceiling"
        return
    nonce = await w3.eth.get_transaction_count(signer.address, "pending")
    if nonce != await w3.eth.get_transaction_count(signer.address, "latest"):
        task.message = "Dedicated signer has an outstanding nonce"
        return
    transaction = await action.build_transaction(context | {
        "nonce": nonce, "gas": gas, "gasPrice": gas_price, "chainId": 44005,
    })
    signed = signer.sign_transaction(transaction)
    await db.execute(insert(Checkout).values(digest=Web3.to_hex(digest), terms=terms).on_conflict_do_nothing())
    task.raw_tx = Web3.to_hex(signed.raw_transaction)
    task.tx_hash = Web3.to_hex(signed.hash)
    task.status, task.message = "ready", "Signed and awaiting submission"
    task.check_after = 0


def finish(task, status, message, order_id=None):
    task.status, task.message = status, message
    task.order_id = str(order_id) if order_id else None
    task.raw_tx = task.replacement_raw_tx = None


def purchase_call(authorization, task):
    account, current_id, policy, product, _, digest, listing = authorization
    return account.functions.purchase(
        current_id, purchase_reference(task), policy[1], policy[2],
        product.price_raw, product.guarantee_raw, listing, digest,
    )


async def submission_error(db, task, signer, block, factory, original):
    authorization, error = await authorized_purchase(db, task, signer, block, factory)
    if error:
        return error
    account = authorization[0]
    action = purchase_call(authorization, task)
    if (
        original.v not in (44005 * 2 + 35, 44005 * 2 + 36) or original.value != 0
        or original.to != Web3.to_bytes(hexstr=account.address)
        or original.data != Web3.to_bytes(hexstr=account.encode_abi("purchase", args=action.args))
    ):
        return "Stored transaction differs from the authorized purchase"
    try:
        await action.call({"from": signer.address})
    except ContractLogicError:
        return "On-chain simulation rejected submission"
    return None


async def find_receipt(task, head):
    try:
        receipt = await w3.eth.get_transaction_receipt(task.tx_hash)
    except TransactionNotFound:
        return False

    if head < receipt["blockNumber"] + CONFIRMATION_DEPTH:
        task.status = "pending" if task.status != "cancelling" else task.status
        task.message = "Transaction mined. Waiting for confirmation depth"
        return True
    if receipt["status"] == 1:
        order_id = await account_contract(task.account).functions.purchaseOrders(purchase_reference(task)).call(
            block_identifier=receipt["blockNumber"]
        )
        if not order_id:
            finish(task, "failed", "Confirmed nonce without the expected purchase")
            return True
        finish(task, "confirmed", "Purchase confirmed on Aevum", order_id)
    else:
        finish(task, "failed", "Purchase reverted on-chain")
    return True


async def send_signed(raw):
    try:
        return await w3.eth.send_raw_transaction(raw)
    except Exception as exc:
        logging.warning("Agent transaction submission returned %s", type(exc).__name__)
        return None


async def replace_with_cancellation(task, signer, original, now):
    if task.status != "cancelling":
        task.status = "cancelling"
        task.check_after = 0
    if now < task.check_after:
        return

    raw = task.replacement_raw_tx
    previous = Transaction.from_bytes(Web3.to_bytes(hexstr=raw)) if raw else original
    # A zero-value transfer to the dedicated signer competes for the original nonce.
    # Persist every new candidate before attempting submission on a later pass.
    suggested = max(await w3.eth.gas_price, previous.gasPrice * 125 // 100 + 1)
    if not raw or suggested * 21000 <= fee_ceiling():
        if suggested * 21000 > fee_ceiling():
            task.message = "Nonce recovery exceeds the fee ceiling"
            return
        if await w3.eth.get_balance(signer.address) < suggested * 21000:
            if not raw:
                task.message = "Dedicated signer needs gas for nonce recovery"
                return
        else:
            task.replacement_raw_tx = Web3.to_hex(signer.sign_transaction({
                "to": signer.address, "value": 0, "nonce": original.nonce,
                "gas": 21000, "gasPrice": suggested, "chainId": 44005,
            }).raw_transaction)
            # The next pass broadcasts this persisted candidate before considering any fee bump.
            task.check_after = -1
            task.message = "Same-nonce cancellation signed"
            return
    await send_signed(raw)
    task.check_after = now + REPLACEMENT_SECONDS


async def reconcile(db, task, signer, submit, block, factory, recover_only=False):
    head = block["number"]
    if task.status != "ready" and await find_receipt(task, head):
        return

    original = Transaction.from_bytes(Web3.to_bytes(hexstr=task.raw_tx))
    sender = Account.recover_transaction(task.raw_tx)
    stable = max(0, head - CONFIRMATION_DEPTH)
    if await w3.eth.get_transaction_count(sender, stable) > original.nonce:
        order_id = await account_contract(task.account).functions.purchaseOrders(purchase_reference(task)).call(
            block_identifier=stable
        )
        if order_id:
            finish(task, "confirmed", "Purchase confirmed by on-chain state", order_id)
        else:
            finish(task, "failed", "Nonce consumed without executing this purchase")
        return

    if not submit:
        return
    if sender != signer.address:
        task.message = "Transaction needs its original dedicated signer for nonce recovery"
        return

    if task.status == "ready":
        if await w3.eth.get_transaction_count(sender, "pending") != original.nonce:
            task.message = "Waiting for the dedicated signer's outstanding nonce"
            return
        error = await submission_error(db, task, signer, block, factory, original)
        if error:
            finish(task, "failed", error)
            task.tx_hash = None
        else:
            # Commit submission intent before the first network call. After a crash
            # this row must be treated as possibly broadcast.
            task.status, task.message = "prepared", "Submission intent recorded"
        return

    if await w3.eth.get_transaction_count(sender, "latest") > original.nonce:
        task.message = "Nonce consumed. Waiting for confirmation depth"
        return

    now = int(time.time())
    if task.status == "cancelling":
        if task.check_after == -1:
            await send_signed(task.replacement_raw_tx)
            task.check_after = now + REPLACEMENT_SECONDS
            task.message = "Checking same-nonce cancellation and original purchase"
        else:
            await replace_with_cancellation(task, signer, original, now)
        return

    if recover_only:
        task.message = "Multiple purchase candidates share this nonce"
        await replace_with_cancellation(task, signer, original, now)
        return

    error = await submission_error(db, task, signer, block, factory, original)
    if error:
        task.message = error
        await replace_with_cancellation(task, signer, original, now)
        return

    if task.status == "pending":
        if task.check_after <= now:
            await replace_with_cancellation(task, signer, original, now)
        return
    if task.check_after > now:
        return
    if task.attempts >= MAX_ATTEMPTS:
        await replace_with_cancellation(task, signer, original, now)
        return

    try:
        await w3.eth.get_transaction(task.tx_hash)
    except TransactionNotFound:
        task.attempts += 1
        if await send_signed(task.raw_tx) is None:
            task.check_after = now + RETRY_SECONDS
            task.message = "Submission uncertain. Checking the original transaction hash"
            return
    task.status, task.message = "pending", "Purchase broadcast. Waiting for receipt"
    task.check_after = now + PENDING_SECONDS


async def tick(signer, submit):
    if await verify_network() != 44005:
        raise RuntimeError("Incorrect network")
    factory = factory_contract()
    if (await factory.functions.escrow().call()).lower() != ESCROW_ADDRESS.lower():
        raise RuntimeError("Incorrect escrow")
    block = await w3.eth.get_block("latest")
    async with SessionLocal.begin() as db:
        # This deployment uses one dedicated session signer. Serialize nonce preparation and submission.
        await db.execute(text("SELECT pg_advisory_xact_lock(440050003)"))
        in_flight = await db.scalars(select(PurchaseTask).where(PurchaseTask.status.in_(IN_FLIGHT))
                                    .options(undefer(PurchaseTask.raw_tx), undefer(PurchaseTask.replacement_raw_tx))
                                    .order_by(PurchaseTask.id).with_for_update())
        active = in_flight.all()
        if active:
            candidates = []
            if submit:
                candidates = sorted(
                    (Transaction.from_bytes(Web3.to_bytes(hexstr=task.raw_tx)).nonce, task.status == "ready", task.id)
                    for task in active if Account.recover_transaction(task.raw_tx) == signer.address
                )
            selected_id = candidates[0][2] if candidates else None
            shared_nonce = (
                len(candidates) > 1 and candidates[0][0] == candidates[1][0] and not candidates[1][1]
            )
            for task in active:
                await reconcile(db, task, signer, task.id == selected_id, block, factory, shared_nonce)
            return
        task = await db.scalar(select(PurchaseTask).where(
            PurchaseTask.status == "watching", PurchaseTask.check_after <= int(time.time()),
        ).order_by(PurchaseTask.check_after, PurchaseTask.id).limit(1).with_for_update(skip_locked=True))
        if task:
            task.check_after = int(time.time()) + 15
            if submit:
                await prepare(db, task, signer, block, factory)
            else:
                task.message = "Worker is in standby. Live signing is disabled"


async def main(once):
    submit = os.environ.get("AGENT_ENABLE_SUBMISSION") == "true"
    signer = Account.from_key(os.environ["AGENT_SESSION_PRIVATE_KEY"]) if submit else None
    if once and not os.environ.get("COMMERCE_ACCOUNT_FACTORY") and not submit:
        return
    while True:
        if not os.environ.get("COMMERCE_ACCOUNT_FACTORY") and not submit:
            await asyncio.sleep(15)
            continue
        try:
            await tick(signer, submit)
        except Exception as exc:
            logging.error("Agent worker step failed (%s)", type(exc).__name__)
            if once:
                raise SystemExit(1) from None
        if once:
            return
        await asyncio.sleep(5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true")
    asyncio.run(main(parser.parse_args().once))
