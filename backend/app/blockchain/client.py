import os

from dotenv import load_dotenv
from web3 import AsyncWeb3, AsyncHTTPProvider, Web3
from app.core.numbers import uint_string
from fastapi import HTTPException


class BoundedRPCProvider(AsyncHTTPProvider):
    active = 0

    async def make_request(self, method, params):
        if self.active >= 16:
            raise HTTPException(429, "Blockchain request capacity exceeded", headers={"Retry-After": "2"})
        self.active += 1
        try:
            return await super().make_request(method, params)
        finally:
            self.active -= 1

load_dotenv()

CHAIN_ID = int(os.environ["QDAY_CHAIN_ID"])

w3 = AsyncWeb3(
    BoundedRPCProvider(
        os.environ["QDAY_RPC"],
        request_kwargs={"timeout": 15}
    )
)

TUSD8_ADDRESS = Web3.to_checksum_address(
    os.environ["TUSD8_ADDRESS"]
)

ERC20_ABI = [
    {
        "name": name,
        "type": "function",
        "stateMutability": "view",
        "inputs": inputs,
        "outputs": [{"name": "", "type": output}]
    }
    for name, inputs, output in [
        ("name", [], "string"),
        ("symbol", [], "string"),
        ("decimals", [], "uint8"),
        ("totalSupply", [], "uint256"),
        ("balanceOf", [
            {"name": "account", "type": "address"}
        ], "uint256")
    ]
]

token = w3.eth.contract(
    address=TUSD8_ADDRESS,
    abi=ERC20_ABI
)


async def verify_network():
    chain_id = await w3.eth.chain_id

    if chain_id != CHAIN_ID:
        raise RuntimeError("Unexpected blockchain network")

    return chain_id


async def network_info():
    chain_id = await verify_network()

    return {
        "network": "QDay Testnet",
        "chain_id": chain_id,
        "block_number": await w3.eth.block_number,
        "connected": True
    }


async def token_info():
    await verify_network()

    return {
        "address": TUSD8_ADDRESS,
        "name": await token.functions.name().call(),
        "symbol": await token.functions.symbol().call(),
        "decimals": await token.functions.decimals().call(),
        "total_supply_raw": uint_string(
            await token.functions.totalSupply().call()
        )
    }


async def wallet_balance(address):
    await verify_network()

    wallet = Web3.to_checksum_address(address)

    return {
        "wallet": wallet,
        "native_balance_wei": uint_string(
            await w3.eth.get_balance(wallet)
        ),
        "tusd8_balance_raw": uint_string(
            await token.functions.balanceOf(wallet).call()
        ),
        "tusd8_decimals": await token.functions.decimals().call()
    }
