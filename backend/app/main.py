import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.core.http_limits import RequestLimits

app = FastAPI(
    title="QDay TrustPay API",
    description="Secure Commerce and Delivery Protection Protocol",
    version="2.0.0"
)


@app.get("/")
async def root():
    return {
        "project": "QDay TrustPay",
        "version": "2.0.0",
        "network": "QDay Testnet",
        "chain_id": 44005
    }


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "trustpay-backend"
    }


from app.api.auth import router as auth_router

app.include_router(auth_router)


from app.api.blockchain import router as blockchain_router

app.include_router(blockchain_router)

from app.api.orders import router as orders_router
app.include_router(orders_router)


from app.api.ai import router as ai_router
app.include_router(ai_router)


from app.api.commerce import router as commerce_router
app.include_router(commerce_router)
from app.api.agents import router as agent_router
app.include_router(agent_router)


app.add_middleware(RequestLimits)


@app.exception_handler(SQLAlchemyError)
async def database_unavailable(request: Request, exc: SQLAlchemyError):
    logging.getLogger(__name__).error("Database operation failed: %s", type(exc).__name__)
    return JSONResponse({"detail": "Database service unavailable"}, status_code=503)
