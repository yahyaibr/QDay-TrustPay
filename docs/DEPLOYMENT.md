# Deployment and source verification

## Verified local Compose project

The existing `trustpay-v3-verified` project uses PostgreSQL volume `trustpay-v3-verified_postgres-data` and binds the frontend to `127.0.0.1:33174`. The ignored root `.env` was restored from the running containers with mode `0600`. It retains the deployed database password, JWT secret and AI service credential. PostgreSQL authentication was checked against the current database. Preserve the project name, volume and credentials when restarting or rebuilding. For a separate fresh installation, create its own configuration from `.env.example` and generate three independent random credentials with `openssl rand -hex 32`.

From the repository root:

```sh
AGENT_ENABLE_SUBMISSION=false docker compose -p trustpay-v3-verified config --quiet
AGENT_ENABLE_SUBMISSION=false docker compose -p trustpay-v3-verified up --build -d --wait
docker compose -p trustpay-v3-verified ps -a
curl --fail --silent --show-error http://127.0.0.1:33174/api/backend/health
docker compose -p trustpay-v3-verified exec -T agent-worker sh -c 'test "$AGENT_ENABLE_SUBMISSION" = false'
```

PostgreSQL, backend and AI engine are reachable on Docker networking. The init service applies additive migrations, including `0003_agent_nonce_recovery`. PostgreSQL, backend, AI and frontend have container health checks. The indexer and worker run as long-lived services. For an approved HTTPS rollout, set `PUBLIC_HOST` and matching `AUTH_DOMAIN`, point DNS to the host, and add `--profile public` to the Compose invocation.

## Aevum factory simulation and verification

Set `DEPLOYER` to the public address of the intended deployer and run from `contracts/`. The factory script checks chain 44005, the existing escrow's tUSD8 and the existing registry before simulating a single factory creation.

```sh
export DEPLOYER='<approved testnet deployer address>'
export AEVUM_RPC='https://rpc-test.qday.info'
export ESCROW='0x14189945a10B4F41d8ca7eC8780F00A04269CcdD'
test "$(cast chain-id --rpc-url "$AEVUM_RPC")" = 44005
forge script script/DeployCommerceAccountFactory.s.sol:DeployCommerceAccountFactory \
  --rpc-url "$AEVUM_RPC" -vvvv
```

The read-only Aevum dry run completed using the public historical deployer address `0xaa48791cfac2607d8f5df5f67b19a5ce917c68a0` as the simulation sender and estimated 2,441,302 gas. Repeat with the approved deployment sender immediately before deployment. The simulated address is a prediction from the sampled sender nonce. Use a mined deployment receipt to obtain the deployed factory address.

After approved deployment, set `FACTORY` from that receipt and run:

```sh
export FACTORY='<mined factory address>'
forge verify-contract "$FACTORY" src/CommerceAccountFactory.sol:CommerceAccountFactory \
  --chain-id 44005 --verifier blockscout --verifier-url https://explorer-test.qday.info/api \
  --compiler-version v0.8.24+commit.e11b9ed9 --evm-version shanghai --num-of-optimizations 200 \
  --constructor-args "$(cast abi-encode 'constructor(address)' "$ESCROW")" --watch
```

For a child account, resolve it from the factory and verify it using its owner and escrow constructor arguments:

```sh
export OWNER='<commerce account owner address>'
ACCOUNT="$(cast call "$FACTORY" 'accounts(address)(address)' "$OWNER" --rpc-url "$AEVUM_RPC")"
forge verify-contract "$ACCOUNT" src/CommerceAccount.sol:CommerceAccount \
  --chain-id 44005 --verifier blockscout --verifier-url https://explorer-test.qday.info/api \
  --compiler-version v0.8.24+commit.e11b9ed9 --evm-version shanghai --num-of-optimizations 200 \
  --constructor-args "$(cast abi-encode 'constructor(address,address)' "$OWNER" "$ESCROW")" --watch
```

Build and verify from the same source tree, Foundry configuration and dependency lockfile. Configure the mined `COMMERCE_ACCOUNT_FACTORY` address and rebuild the frontend with submission disabled. Generations created using the earlier listing-only policy require the new factory and a fresh owner authorization.

## Dedicated testnet signer

From the repository root, use the backend virtual environment to generate a fresh dedicated key into an empty `AGENT_SESSION_PRIVATE_KEY` setting. The command prints only the public session address. It leaves a populated setting intact and requires submission to be disabled. The root `.env` must already exist.

```sh
backend/.venv/bin/python - <<'PYKEY'
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from eth_account import Account

env = Path(".env")
lines = env.read_text().splitlines(keepends=True)
settings = {
    name: [i for i, line in enumerate(lines) if line.startswith(name + "=")]
    for name in ("AGENT_ENABLE_SUBMISSION", "AGENT_SESSION_PRIVATE_KEY")
}
if any(len(indexes) != 1 for indexes in settings.values()):
    raise SystemExit("Expected exactly one setting for each worker variable")
enabled = lines[settings["AGENT_ENABLE_SUBMISSION"][0]].split("=", 1)[1].strip().strip("'\"")
key_index = settings["AGENT_SESSION_PRIVATE_KEY"][0]
existing = lines[key_index].split("=", 1)[1].strip()
if enabled != "false" or existing not in ("", "''", '""'):
    raise SystemExit("Requires disabled submission and an empty session key")
session = Account.create()
lines[key_index] = f"AGENT_SESSION_PRIVATE_KEY='{session.key.hex()}'\n"
with NamedTemporaryFile(mode="w", dir=env.parent, prefix=".env.", delete=False) as temp:
    temp.writelines(lines)
    temp.flush()
    os.fsync(temp.fileno())
os.replace(temp.name, env)
print(session.address)
PYKEY
```

Use the printed address in the owner-signed purchase policy. The signer needs only enough testnet tQDAY for purchase gas and nonce recovery. Keep it dedicated to this worker. After explicit deployment approval, fund the commerce account with testnet tUSD8, register it as a buyer, authorize the exact listing and run a single capped purchase. Keep `AGENT_ENABLE_SUBMISSION=false` until explicitly approved. The configured `AGENT_MAX_FEE_WEI` bounds both purchase and replacement fees. Preserve the original signer while any signed transaction has an uncertain nonce.

V2 was built with Solidity 0.8.24, Shanghai EVM and 200 optimizer runs per repository configuration. Registry constructor takes the original admin. Escrow constructor takes the tUSD8 and registry addresses. Validate creation transaction constructor bytes and exact source tree before submitting source. The official explorer uses Blockscout. [QDay verification guide](https://wiki.qday.info/Knowledge/technical/developer-guide/contract-verification)

## V2 explorer status

Both V2 contracts successfully passed Blockscout source verification on 4 December 2026 using Solidity 0.8.24, Shanghai EVM and 200 optimizer runs.

| Contract | Constructor inputs | Creation transaction |
| --- | --- | --- |
| IdentityRegistry | `0xaa48791cfac2607d8f5df5f67b19a5ce917c68a0` | [Registry creation](https://explorer-test.qday.info/tx/0xa24710bc57766f974f728ef619629bf5e9c5d8a41c52d18a665ec58de8b4dce0) |
| CommerceEscrow | Configured tUSD8 and IdentityRegistry addresses in that order | [Escrow creation](https://explorer-test.qday.info/tx/0x1db0b1eb1e73f85e359155b0a1b4e9c93b0072f34270445f4241400aaa4c9eaa) |

For future verification reproductions, the following command generates Standard JSON compiler input. Both existing V2 contracts are already verified.

```sh
forge verify-contract "$ADDRESS" "$SOURCE_CONTRACT" --chain-id 44005 \
  --verifier blockscout --verifier-url https://explorer-test.qday.info/api \
  --compiler-version 0.8.24 --num-of-optimizations 200 --show-standard-json-input
```

The optional COD prototype has a single `ProtectedCOD(CommerceEscrow)` constructor. Review with `forge create src/ProtectedCOD.sol:ProtectedCOD --rpc-url qday --constructor-args "$ESCROW"` from `contracts/`; use the existing escrow address. Broadcasting and explorer verification of a new address require a reviewed deployment.

## Verified live V3 deployment

Network: QDay Aevum Testnet, chain ID 44005.

| Contract | Verified address |
|---|---|
| IdentityRegistry | [0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc](https://explorer-test.qday.info/address/0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc) |
| CommerceEscrow | [0x14189945a10B4F41d8ca7eC8780F00A04269CcdD](https://explorer-test.qday.info/address/0x14189945a10B4F41d8ca7eC8780F00A04269CcdD) |
| CommerceAccountFactory | [0xeBcD67647CcC97684bf43a55285Bdd9Ff6daE836](https://explorer-test.qday.info/address/0xeBcD67647CcC97684bf43a55285Bdd9Ff6daE836) |
| CommerceAccount | [0x6E64A37ABaA455c1C265c007cAB3CaBD3A421408](https://explorer-test.qday.info/address/0x6E64A37ABaA455c1C265c007cAB3CaBD3A421408) |

[Factory deployment transaction](https://explorer-test.qday.info/tx/0x48968e50cf5ecbe7ae7f5443b3c0e2a9b6b4bf7ac22928a4bd813a4bfd257fe5).

The complete autonomous commerce lifecycle was demonstrated
in Order #4. All five transaction receipts have success status.

See [Order #4 evidence](evidence/order-4.json) and the
individual receipts in the evidence directory.

The local Compose project was rebuilt successfully.
Backend health and mobile guest navigation passed.
Automatic agent submission is disabled.

Public HTTPS hosting has not yet been completed.
