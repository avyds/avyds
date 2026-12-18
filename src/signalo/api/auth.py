"""Optional token auth for the legacy FastAPI apps (#3).

The legacy apps stay loopback-only by default; this module adds an
env-gated, defence-in-depth gate shared by ``app.py``, ``api/*.py`` and
``strategies/*/api.py``:

* When ``SIGNALO_API_TOKEN`` is set, every request except the liveness
  ``/health`` endpoints must send the token as ``Authorization: Bearer
  <token>`` or ``X-API-Token: <token>``.
* The comparison uses :func:`hmac.compare_digest`; a rejection is the
  generic ``401 {"detail": "unauthorized"}`` with a ``WWW-Authenticate:
  Bearer`` challenge -- the #37 convention: never echo the token, path or
  exception text.
* When the variable is unset (or blank), behaviour is unchanged and
  :func:`install_token_auth` logs a startup warning: the API is
  unauthenticated and must stay on loopback (AGENTS.md section 7).
"""
from __future__ import annotations

import hmac
import logging
import os
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException, Request
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

API_TOKEN_ENV = "SIGNALO_API_TOKEN"
UNAUTHORIZED = "unauthorized"
_WWW_AUTHENTICATE = {"WWW-Authenticate": "Bearer"}

LOG = logging.getLogger(__name__)


def configured_token() -> str | None:
    """Return the configured token, or ``None`` when unset or blank."""
    token = os.environ.get(API_TOKEN_ENV, "").strip()
    return token or None


def is_health_path(path: str) -> bool:
    """Liveness endpoints stay open for probes (documented in README)."""
    return path.rstrip("/").endswith("/health")


def token_matches(presented: str | None, expected: str | None) -> bool:
    """Constant-time token comparison; empty values never match."""
    if not presented or not expected:
        return False
    return hmac.compare_digest(presented.encode("utf-8"), expected.encode("utf-8"))


def presented_token(authorization: str | None, x_api_token: str | None) -> str | None:
    """Extract a token from either supported header form."""
    if authorization:
        scheme, _, value = authorization.partition(" ")
        if scheme.lower() == "bearer" and value.strip():
            return value.strip()
    value = (x_api_token or "").strip()
    return value or None


def require_api_token(
    request: Request,
    authorization: Annotated[str | None, Header()] = None,
    x_api_token: Annotated[str | None, Header()] = None,
) -> None:
    """FastAPI dependency for routers: same rules as the app middleware."""
    token = configured_token()
    if token is None or is_health_path(request.url.path):
        return
    if not token_matches(presented_token(authorization, x_api_token), token):
        raise HTTPException(status_code=401, detail=UNAUTHORIZED, headers=_WWW_AUTHENTICATE)


class TokenAuthMiddleware:
    """ASGI middleware enforcing the optional token on every non-health route."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        token = configured_token()
        if token is None or is_health_path(scope.get("path", "")):
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        presented = presented_token(headers.get("authorization"), headers.get("x-api-token"))
        if token_matches(presented, token):
            await self.app(scope, receive, send)
            return
        response = JSONResponse({"detail": UNAUTHORIZED}, status_code=401, headers=_WWW_AUTHENTICATE)
        await response(scope, receive, send)


def install_token_auth(app: FastAPI) -> FastAPI:
    """Attach the optional token middleware to ``app``.

    Also logs a prominent warning when the token is unset: the app is then
    unauthenticated and must stay bound to loopback (AGENTS.md section 7).
    """
    app.add_middleware(TokenAuthMiddleware)
    if configured_token() is None:
        LOG.warning(
            "%s is not set: legacy FastAPI app %r is UNAUTHENTICATED; bind it to "
            "loopback (127.0.0.1) only and never expose it to a public network (AGENTS.md section 7).",
            API_TOKEN_ENV,
            app.title,
        )
    return app
