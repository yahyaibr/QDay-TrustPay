from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from pydantic import BaseModel, Field

BASE = Path(__file__).resolve().parents[2]

artifact = joblib.load(
    BASE / "trained_models/fraud_detector.joblib"
)

model = artifact["model"]
FEATURES = artifact["features"]


class TransactionFeatures(BaseModel):
    amount: float = Field(gt=0, le=1e12)
    account_age_days: int = Field(ge=0)
    previous_orders: int = Field(ge=0)
    dispute_rate: float = Field(ge=0, le=1)
    cancellation_rate: float = Field(ge=0, le=1)
    orders_last_24h: int = Field(ge=0)
    guarantee_ratio: float = Field(gt=0, le=1)


def assess_risk(features: TransactionFeatures):

    data = features.model_dump()

    frame = pd.DataFrame(
        [data], columns=FEATURES
    )

    decision = float(
        model.decision_function(frame)[0]
    )

    anomaly = bool(
        model.predict(frame)[0] == -1
    )

    ml_score = float(np.clip(
        50 - decision * 250, 0, 100
    ))

    rule_score = 0
    reasons = []

    if features.account_age_days < 7:
        rule_score += 15
        reasons.append("Recently created account")

    if features.dispute_rate > 0.30:
        rule_score += 30
        reasons.append("Elevated dispute rate")

    if features.cancellation_rate > 0.40:
        rule_score += 20
        reasons.append("Elevated cancellation rate")

    if features.orders_last_24h > 15:
        rule_score += 20
        reasons.append("Unusual transaction velocity")

    if features.guarantee_ratio < 0.05:
        rule_score += 15
        reasons.append("Low seller collateral")

    rule_score = min(rule_score, 100)

    score = round(
        0.60 * ml_score + 0.40 * rule_score
    )

    if score >= 75:
        level = "CRITICAL"
    elif score >= 55:
        level = "HIGH"
    elif score >= 30:
        level = "MEDIUM"
    else:
        level = "LOW"

    return {
        "risk_score": score,
        "risk_level": level,
        "ml_score": round(ml_score, 2),
        "rule_score": rule_score,
        "anomaly_detected": anomaly,
        "risk_factors": reasons,
        "model_version": artifact["version"],
        "advisory_only": True
    }
