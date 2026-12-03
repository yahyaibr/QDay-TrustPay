import json
import joblib
import pandas as pd

from sklearn.ensemble import IsolationForest
from sklearn.model_selection import train_test_split
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    roc_auc_score
)

df = pd.read_csv("datasets/commerce_transactions.csv")

X = df.drop(columns=["label"])
y = df["label"]

X_train, X_test, y_train, y_test = train_test_split(
    X, y,
    test_size=0.25,
    random_state=42,
    stratify=y
)

model = IsolationForest(
    n_estimators=200,
    contamination=0.05,
    random_state=42,
    n_jobs=2
)

model.fit(X_train[y_train == 0])

predictions = (
    model.predict(X_test) == -1
).astype(int)

scores = -model.decision_function(X_test)

print("=== EVALUATION ===")

print(classification_report(
    y_test,
    predictions,
    target_names=["Normal", "Anomalous"],
    zero_division=0
))

print("Confusion matrix:")
print(confusion_matrix(y_test, predictions))

auc = roc_auc_score(y_test, scores)
print("ROC-AUC:", round(auc, 4))

joblib.dump({
    "model": model,
    "features": list(X.columns),
    "version": "trustpay-iforest-v1"
}, "trained_models/fraud_detector.joblib")

metrics = classification_report(
    y_test,
    predictions,
    output_dict=True,
    zero_division=0
)

metrics["roc_auc"] = float(auc)
metrics["dataset_type"] = "synthetic"

with open("trained_models/metrics.json", "w") as f:
    json.dump(metrics, f, indent=2)

print("\n[PASS] Model trained and saved")
