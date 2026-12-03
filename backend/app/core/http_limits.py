"""Bound HTTP request rates, concurrency and buffered bodies."""
from asyncio import wait_for
from collections import OrderedDict
from time import monotonic

from starlette.responses import JSONResponse


LIMITS = {
    "auth": (30, 12),
    "rpc": (90, 12),
    "ai": (30, 4),
    "write": (90, 12),
    "read": (180, 24),
}


class RequestLimits:
    def __init__(self, app):
        self.app = app
        self.clients = OrderedDict()
        self.active = dict.fromkeys(LIMITS, 0)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] in {"/", "/health"}:
            await self.app(scope, receive, send)
            return
        path = scope["path"]
        write = scope["method"] in {"POST", "PUT", "PATCH", "DELETE"}
        family = (
            "auth" if path.startswith("/auth/")
            else "ai" if path.startswith("/ai/")
            else "rpc" if path.startswith(("/blockchain/", "/orders/", "/commerce/orders", "/commerce/seller/"))
                or path.endswith("/checkout")
            else "write" if write else "read"
        )
        now = monotonic()
        # Launch Uvicorn with proxy headers disabled. Also collapse requests
        # carrying forwarded identities into one bucket, so unsafe server
        # configuration cannot grant a new budget for each spoofed address.
        forwarded = any(key in {b"x-forwarded-for", b"forwarded", b"x-real-ip"} for key, _ in scope["headers"])
        peer = "forwarded-peer" if forwarded else (scope.get("client") or ("unknown",))[0]
        key = (peer, family)
        while self.clients and next(iter(self.clients.values()))[0] <= now - 60:
            self.clients.popitem(last=False)
        start, count = self.clients.get(key, (now, 0))
        rate, capacity = LIMITS[family]
        if count >= rate or (key not in self.clients and len(self.clients) >= 4096):
            await JSONResponse({"detail": "Request rate limit exceeded"}, 429, headers={"Retry-After": "60"})(scope, receive, send)
            return
        if self.active[family] >= capacity:
            await JSONResponse({"detail": "Request capacity exceeded"}, 429, headers={"Retry-After": "2"})(scope, receive, send)
            return
        self.clients[key] = start, count + 1
        self.active[family] += 1
        try:
            if write:
                await self.bounded_body(scope, receive, send)
            else:
                await self.app(scope, receive, send)
        finally:
            self.active[family] -= 1

    async def bounded_body(self, scope, receive, send):
        path = scope["path"]
        limit = 11 * 1024 * 1024 if path.endswith("/compare-images") else 48 * 1024
        header = dict(scope["headers"]).get(b"content-length")
        if header and (not header.isdigit() or len(header) > 12 or int(header) > limit):
            await JSONResponse({"detail": "Request body too large"}, 413)(scope, receive, send)
            return
        body = bytearray()
        deadline = monotonic() + 15
        while True:
            try:
                message = await wait_for(receive(), timeout=max(0, deadline - monotonic()))
            except TimeoutError:
                await JSONResponse({"detail": "Request body timed out"}, 408)(scope, receive, send)
                return
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > limit:
                await JSONResponse({"detail": "Request body too large"}, 413)(scope, receive, send)
                return
            body.extend(chunk)
            if not message.get("more_body"):
                break
        replayed = False

        async def bounded_receive():
            nonlocal replayed
            if replayed:
                return await receive()
            replayed = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, bounded_receive, send)
