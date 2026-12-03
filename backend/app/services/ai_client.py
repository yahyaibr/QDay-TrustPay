import os
import httpx

from dotenv import load_dotenv

load_dotenv()

AI_URL = os.getenv(
    "AI_SERVICE_URL",
    "http://127.0.0.1:8001"
).rstrip("/")


async def ai_health():
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            f"{AI_URL}/health"
        )
        response.raise_for_status()
        return response.json()


async def assess_transaction(features: dict):
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            f"{AI_URL}/risk/assess",
            json=features
        )
        response.raise_for_status()
        return response.json()


async def analyze_evidence(evidence: dict):
    async with httpx.AsyncClient(timeout=120) as client:
        response = await client.post(
            f"{AI_URL}/disputes/analyze",
            json=evidence
        )
        response.raise_for_status()
        return response.json()


async def compare_evidence_images(
    expected: bytes,
    received: bytes
):
    async with httpx.AsyncClient(timeout=120) as client:
        response = await client.post(
            f"{AI_URL}/evidence/compare-images",
            files={
                "expected": ("expected.png", expected),
                "received": ("received.png", received)
            }
        )
        response.raise_for_status()
        return response.json()
