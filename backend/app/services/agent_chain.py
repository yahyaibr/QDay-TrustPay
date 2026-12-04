import json
import os

from web3 import Web3
from eth_abi import encode

from app.blockchain.client import w3
from app.blockchain.contracts import ABI_DIR, ESCROW_ADDRESS
from app.services.catalog_terms import product_data


def account_contract(address):
    return contract("CommerceAccount", address)


def factory_contract():
    return contract("CommerceAccountFactory", os.environ["COMMERCE_ACCOUNT_FACTORY"])


def contract(name, address):
    return w3.eth.contract(
        address=Web3.to_checksum_address(address),
        abi=json.loads((ABI_DIR / f"{name}.json").read_text()),
    )


def product_reference(product_id):
    return Web3.keccak(text="TrustPay listing v1:" + product_id)


def purchase_scope(product, buyer, courier):
    terms = product_data(product) | {
        "buyer": buyer.lower(), "courier": courier.lower(), "chain_id": 44005,
        "escrow": ESCROW_ADDRESS.lower(), "version": 1,
    }
    digest = Web3.keccak(text=json.dumps(terms, sort_keys=True, separators=(",", ":"), ensure_ascii=False))
    listing = product_reference(product.id)
    commitment = Web3.keccak(encode(
        ["bytes32", "uint256", "uint256", "bytes32"],
        [listing, int(product.price_raw), int(product.guarantee_raw), digest],
    ))
    return terms, digest, listing, commitment


async def registered_commerce_account(wallet):
    if not os.environ.get("COMMERCE_ACCOUNT_FACTORY"):
        return None
    from app.blockchain.client import verify_network

    if await verify_network() != 44005:
        raise RuntimeError("Incorrect network")
    factory = factory_contract()
    if (await factory.functions.escrow().call()).lower() != ESCROW_ADDRESS.lower():
        raise RuntimeError("Incorrect escrow")
    address = await factory.functions.accounts(Web3.to_checksum_address(wallet)).call()
    return address if int(address, 16) else None
