from fastapi import FastAPI

app = FastAPI(
    title="QDay TrustPay API",
    description="Secure Commerce and Delivery Protection Protocol",
    version="1.0.0"
)


@app.get("/")
async def root():
    return {
        "project": "QDay TrustPay",
        "version": "1.0.0",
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
