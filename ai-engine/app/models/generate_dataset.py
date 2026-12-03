import numpy as np
import pandas as pd

rng = np.random.default_rng(42)

def generate(n, anomalous=False):
    return pd.DataFrame({
        "amount": rng.lognormal(
            5 if anomalous else 3, 1, n
        ),
        "account_age_days": rng.integers(
            1, 15 if anomalous else 730, n
        ),
        "previous_orders": rng.poisson(
            2 if anomalous else 25, n
        ),
        "dispute_rate": rng.beta(
            5 if anomalous else 1,
            2 if anomalous else 30, n
        ),
        "cancellation_rate": rng.beta(
            5 if anomalous else 1,
            2 if anomalous else 20, n
        ),
        "orders_last_24h": rng.poisson(
            25 if anomalous else 2, n
        ),
        "guarantee_ratio": rng.uniform(
            0.01, 0.10 if anomalous else 0.50, n
        ),
        "label": int(anomalous)
    })

df = pd.concat([
    generate(9000),
    generate(1000, anomalous=True)
], ignore_index=True)

df = df.sample(
    frac=1, random_state=42
).reset_index(drop=True)

df.to_csv("datasets/commerce_transactions.csv", index=False)

print("Total samples:", len(df))
print("Normal:", (df.label == 0).sum())
print("Anomalous:", (df.label == 1).sum())
print("[PASS] Dataset generated")
