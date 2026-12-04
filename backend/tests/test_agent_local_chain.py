"""Exercise real signed worker transactions using a disposable database and Anvil."""
import json
import os
from pathlib import Path
from uuid import uuid4

import pytest
import pytest_asyncio
from eth_account import Account
from sqlalchemy import select

from app.blockchain import client, contracts
from app.core.database import SessionLocal, engine
from app.models.agent import PurchaseTask
from app.models.commerce import Product
from app.models.entities import User
from app.services import agent_chain, agent_worker

pytestmark = pytest.mark.skipif(
    os.getenv("TRUSTPAY_LOCAL_AGENT") != "1" or os.getenv("TRUSTPAY_DISPOSABLE_DB") != "1",
    reason="Requires disposable PostgreSQL and loopback Anvil",
)

ARTIFACTS = Path(__file__).resolve().parents[2] / "contracts" / "out"


@pytest_asyncio.fixture
async def close_test_connections():
    yield
    await engine.dispose()
    await client.w3.provider.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize("outcome", ["confirmed", "suspended", "revoked", "expired", "pending_timeout"])
async def test_worker_reconciles_purchase(monkeypatch, close_test_connections, outcome):
    w3 = client.w3
    assert w3.provider.endpoint_uri == "http://127.0.0.1:58545"
    assert await w3.eth.chain_id == 44005
    assert (await w3.client_version).lower().startswith("anvil")
    owner, seller, courier = (await w3.eth.accounts)[:3]
    signer = Account.create()

    async def transact(function, sender=owner):
        tx = await function.transact({"from": sender})
        receipt = await w3.eth.wait_for_transaction_receipt(tx)
        assert receipt.status == 1
        return receipt

    async def deploy(name, *args):
        artifact = json.loads((ARTIFACTS / f"{name}.sol" / f"{name}.json").read_text())
        wrapper = w3.eth.contract(abi=artifact["abi"], bytecode=artifact["bytecode"]["object"])
        receipt = await transact(wrapper.constructor(*args))
        return w3.eth.contract(address=receipt.contractAddress, abi=artifact["abi"])

    registry = await deploy("IdentityRegistry", owner)
    token = await deploy("MockTUSD8")
    escrow = await deploy("CommerceEscrow", token.address, registry.address)
    factory = await deploy("CommerceAccountFactory", escrow.address)
    monkeypatch.setenv("COMMERCE_ACCOUNT_FACTORY", factory.address)
    monkeypatch.setattr(contracts, "ESCROW_ADDRESS", escrow.address)
    monkeypatch.setattr(agent_worker, "ESCROW_ADDRESS", escrow.address)
    monkeypatch.setattr(agent_chain, "ESCROW_ADDRESS", escrow.address)
    monkeypatch.setattr(agent_worker, "token", token)
    monkeypatch.setattr(agent_worker, "registry", registry)

    await transact(factory.functions.createAccount())
    address = await factory.functions.accounts(owner).call()
    account = agent_chain.account_contract(address)
    product_id = uuid4().hex
    reference = agent_chain.product_reference(product_id)
    await transact(account.functions.registerBuyer(reference))
    await transact(registry.functions.register(reference, True), seller)
    await transact(registry.functions.register(reference, False), courier)
    await transact(registry.functions.authorizeRole(courier, await registry.functions.COURIER_ROLE().call()))
    await transact(token.functions.mint(address, 90_000_000))
    await w3.eth.send_transaction({"from": owner, "to": signer.address, "value": 10**18})
    product = Product(
            id=product_id, seller=seller.lower(), name="Worker integration item", category="Testing",
            description="Untrusted listing", image_url="https://example.com/item.png",
            price_raw=45_000_000, guarantee_raw=5_000_000, active=True,
    )
    block = await w3.eth.get_block("latest")
    await transact(account.functions.authorize((
        signer.address, seller, courier, agent_chain.purchase_scope(product, address, courier)[3],
        50_000_000, 50_000_000, 50_000_000, block.timestamp + 3600, 1,
    )))

    async with SessionLocal.begin() as db:
        await db.merge(User(wallet_address=owner, active=True))
        db.add(product)
        db.add(PurchaseTask(id=uuid4().hex, owner=owner.lower(), account=address.lower(),
                            policy_id="1", product_id=product_id))

    async def snapshot():
        async with SessionLocal() as db:
            return await db.scalar(select(PurchaseTask).where(PurchaseTask.product_id == product_id))

    await agent_worker.tick(signer, True)
    prepared = await snapshot()
    assert prepared.status == "ready"
    assert await escrow.functions.nextOrderId().call() == 1
    if outcome == "suspended":
        async with SessionLocal.begin() as db:
            enrolled = await db.get(User, owner)
            enrolled.active = False
    if outcome == "revoked":
        await transact(account.functions.revoke())
    if outcome == "expired":
        await w3.provider.make_request("evm_increaseTime", [3600])
        await w3.provider.make_request("anvil_mine", [1])
    await agent_worker.tick(signer, True)
    if outcome in ("suspended", "revoked", "expired"):
        failed = await snapshot()
        assert failed.status == "failed", failed.message
        assert failed.tx_hash is None
        assert await w3.eth.get_transaction_count(signer.address, "pending") == 0
        assert await escrow.functions.nextOrderId().call() == 1
        return

    assert (await snapshot()).status == "prepared"
    assert await escrow.functions.nextOrderId().call() == 1
    if outcome == "pending_timeout":
        await w3.provider.make_request("evm_setAutomine", [False])
        try:
            await agent_worker.tick(signer, True)
            assert (await snapshot()).status == "pending"
            async with SessionLocal.begin() as db:
                task = await db.get(PurchaseTask, prepared.id)
                task.check_after = 0
            await agent_worker.tick(signer, True)
            assert (await snapshot()).status == "cancelling"
            await agent_worker.tick(signer, True)
            await w3.provider.make_request("anvil_mine", [4])
            await agent_worker.tick(None, False)
            failed = await snapshot()
            assert failed.status == "failed", failed.message
            assert await w3.eth.get_transaction_count(signer.address) == 1
            assert await escrow.functions.nextOrderId().call() == 1
        finally:
            await w3.provider.make_request("evm_setAutomine", [True])
        return

    await agent_worker.tick(signer, True)
    submitted = await snapshot()
    assert submitted.status == "pending", submitted.message
    receipt = await w3.eth.wait_for_transaction_receipt(prepared.tx_hash, timeout=10)
    assert receipt.status == 1
    assert await escrow.functions.nextOrderId().call() == 2
    await w3.provider.make_request("anvil_mine", [3])
    await agent_worker.tick(signer, True)
    confirmed = await snapshot()
    assert confirmed.status == "confirmed"
    assert confirmed.tx_hash == prepared.tx_hash
    assert confirmed.order_id == "1"
    await agent_worker.tick(signer, True)
    assert await escrow.functions.nextOrderId().call() == 2
    assert await token.functions.balanceOf(address).call() == 45_000_000
