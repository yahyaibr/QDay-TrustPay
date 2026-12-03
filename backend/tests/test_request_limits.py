import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from app.core.http_limits import LIMITS, RequestLimits


def test_forwarding_headers_do_not_change_expensive_route_budget(monkeypatch):
    monkeypatch.setitem(LIMITS, "rpc", (2, 12))
    app = FastAPI()
    app.add_middleware(RequestLimits)

    async def unsafe_proxy(app_scope, receive, send):
        # Simulate a transport that already trusted an unverified forwarding header.
        headers = dict(app_scope.get("headers", []))
        if b"x-forwarded-for" in headers:
            app_scope = dict(app_scope, client=(headers[b"x-forwarded-for"].decode(), 1234))
        await app(app_scope, receive, send)

    @app.get("/orders/stats")
    async def stats():
        return {"ok": True}

    with TestClient(unsafe_proxy) as client:
        for address in ("192.0.2.1", "192.0.2.2"):
            assert client.get("/orders/stats", headers={"X-Forwarded-For": address}).status_code == 200
        result = client.get("/orders/stats", headers={"X-Forwarded-For": "192.0.2.3", "Forwarded": "for=192.0.2.4"})
        assert result.status_code == 429
        assert result.headers["Retry-After"] == "60"


def test_rpc_saturation_rejects_requests_without_queueing(monkeypatch):
    monkeypatch.setitem(LIMITS, "rpc", (10, 1))

    async def scenario():
        entered = asyncio.Event()
        release = asyncio.Event()
        app = FastAPI()
        app.add_middleware(RequestLimits)

        @app.get("/orders/stats")
        async def stats():
            entered.set()
            await release.wait()
            return {"ok": True}

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            first = asyncio.create_task(client.get("/orders/stats"))
            await asyncio.wait_for(entered.wait(), timeout=2)
            try:
                assert (await client.get("/orders/stats")).status_code == 429
            finally:
                release.set()
                assert (await first).status_code == 200
    asyncio.run(scenario())
