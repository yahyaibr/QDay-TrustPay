# Delegated authorization

The owner sends `authorize` with a session address, one seller and courier, metadata digest, price ceiling, UTC-day ceiling, cumulative ceiling, expiry and maximum order count. Contract state tracks the current policy generation, cumulative spend, UTC-day spend and processed purchase identifiers. Replacing an authorization increments its generation. Refunds preserve historical budget consumption. Each accepted purchase grants the escrow an exact temporary allowance and clears it within the same transaction.

The delegated surface has one purchase function. Token, target and downstream selector are fixed. The contract exposes no generic execution, approval, batching or delegatecall entry point. Budget checks and writes occur atomically under a reentrancy guard. Owner revocation deletes the live key. Emergency disable revokes and prevents authorizing again until the owner reenables it. On-chain ordering determines whether a pending purchase or revocation executes first.

The UI configures one order per policy. The owner authorizes the ABI-encoded commitment to the listing reference, exact price, seller guarantee and checkout snapshot hash. The account checks all four values on chain and passes the same snapshot hash to escrow. Any change to the snapshot requires a new policy.
