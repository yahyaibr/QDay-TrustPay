#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
pg_bin="${TRUSTPAY_PG_BIN:-$(pg_config --bindir)}"
test_dir="$(mktemp -d /tmp/trustpay-agent-test.XXXXXX)"
cd "$repo_dir/contracts"
forge build --offline

"$pg_bin/initdb" -D "$test_dir/postgres" -A trust --no-locale > "$test_dir/init.log"
"$pg_bin/pg_ctl" -D "$test_dir/postgres" -l "$test_dir/postgres.log" \
  -o "-h 127.0.0.1 -p 55448 -k $test_dir" -w start
anvil --silent --chain-id 44005 --host 127.0.0.1 --port 58545 > "$test_dir/anvil.log" 2>&1 &
anvil_pid=$!
cleanup() {
  kill "$anvil_pid" 2>/dev/null || true
  "$pg_bin/pg_ctl" -D "$test_dir/postgres" -m fast -w stop
}
trap cleanup EXIT
export DATABASE_URL="postgresql+asyncpg://$(id -un)@127.0.0.1:55448/postgres"
export QDAY_CHAIN_ID=44005 QDAY_RPC=http://127.0.0.1:58545
export TUSD8_ADDRESS=0x456569838f1d43009A91ebA4263147Afd7233483
export REGISTRY_ADDRESS=0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc
export ESCROW_ADDRESS=0x14189945a10B4F41d8ca7eC8780F00A04269CcdD
export AUTH_DOMAIN=127.0.0.1:3000
export JWT_SECRET="disposable-local-agent-test-only-$(openssl rand -hex 32)"
unset COMMERCE_ACCOUNT_FACTORY
cd "$repo_dir/backend"
.venv/bin/python -m app.core.init_db
TRUSTPAY_DISPOSABLE_DB=1 TRUSTPAY_LOCAL_AGENT=1 .venv/bin/python -m pytest -q
