import logging
from app.internal_access import InternalAccess

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.services.risk_engine import (
    TransactionFeatures,
    assess_risk
)
from app.services.gemini_service import analyze_dispute

app = FastAPI(
    title="QDay TrustPay Intelligence API",
    description="Advisory fraud and dispute analysis",
    version="1.0.0"
)

app.add_middleware(InternalAccess)
logger = logging.getLogger(__name__)


class DisputeEvidence(BaseModel):
    order_id: int = Field(gt=0)
    product: str = Field(min_length=1, max_length=200)
    buyer_claim: str = Field(max_length=2000)
    seller_claim: str = Field(max_length=2000)
    courier_delivery_confirmed: bool
    buyer_delivery_signature_valid: bool
    package_weight_available: bool
    unboxing_video_available: bool


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "trustpay-ai",
        "advisory_only": True
    }


@app.post("/risk/assess")
def risk(features: TransactionFeatures):
    return assess_risk(features)


@app.post("/disputes/analyze")
def dispute(evidence: DisputeEvidence):
    try:
        return analyze_dispute(evidence.model_dump())
    except Exception as exc:
        logger.error(
            "AI analysis failed: %s",
            type(exc).__name__
        )
        raise HTTPException(
            status_code=503,
            detail="AI analysis unavailable"
        )


from fastapi import UploadFile, File
from starlette.concurrency import run_in_threadpool
from PIL import UnidentifiedImageError, Image

from app.services.image_analysis import (
    compare_products,
    MAX_SIZE
)


@app.post("/evidence/compare-images")
async def compare_images(
    expected: UploadFile = File(...),
    received: UploadFile = File(...)
):
    try:
        a = await expected.read(MAX_SIZE + 1)
        b = await received.read(MAX_SIZE + 1)

        if len(a) > MAX_SIZE or len(b) > MAX_SIZE:
            raise HTTPException(
                status_code=413,
                detail="Image too large"
            )

        return await run_in_threadpool(
            compare_products, a, b
        )

    except HTTPException:
        raise

    except (
        ValueError,
        UnidentifiedImageError,
        Image.DecompressionBombError
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid image evidence"
        )

    except Exception as exc:
        logger.error(
            "Image analysis failed: %s",
            type(exc).__name__
        )
        raise HTTPException(
            status_code=503,
            detail="Image analysis unavailable"
        )

    finally:
        await expected.close()
        await received.close()
