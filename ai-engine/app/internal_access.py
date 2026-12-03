"""Authenticate backend calls before reading request bodies."""
import os
from hmac import compare_digest

from starlette.responses import JSONResponse


class InternalAccess:
    def __init__(self, app):
        self.app = app
        self.active = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        expected = os.getenv("TRUSTPAY_AI_SERVICE_TOKEN", "").encode()
        credentials = [value for key, value in scope["headers"] if key == b"authorization"]
        if len(expected) < 32 or len(credentials) != 1 or not compare_digest(credentials[0], b"Bearer " + expected):
            await JSONResponse({"detail": "Internal service authorization required"}, 401)(scope, receive, send)
            return
        if self.active >= 2:
            await JSONResponse({"detail": "AI capacity exceeded"}, 429, headers={"Retry-After": "2"})(scope, receive, send)
            return
        if scope["method"] == "POST":
            limit = 11 * 1024 * 1024 if scope["path"] == "/evidence/compare-images" else 48 * 1024
            length = dict(scope["headers"]).get(b"content-length", b"")
            if not length:
                await JSONResponse({"detail": "Content-Length required"}, 411)(scope, receive, send)
                return
            if not length.isdigit() or len(length) > 12 or int(length) > limit:
                await JSONResponse({"detail": "Request body too large"}, 413)(scope, receive, send)
                return
        self.active += 1
        try:
            await self.app(scope, receive, send)
        finally:
            self.active -= 1
