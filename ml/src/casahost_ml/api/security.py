from __future__ import annotations

import secrets

from collections.abc import Callable

from fastapi import Header

from .errors import ApiError
from .metrics import SERVICE_AUTH_FAILURES


def internal_auth(expected_token: str | None) -> Callable[..., None]:
    """Require a private service token; credentials are never echoed."""
    def dependency(authorization: str | None = Header(default=None), x_casahost_internal_token: str | None = Header(default=None)) -> None:
        presented = None
        if authorization and authorization.startswith("Bearer "):
            presented = authorization[7:].strip()
        elif x_casahost_internal_token:
            presented = x_casahost_internal_token.strip()
        if not expected_token or not presented or not secrets.compare_digest(presented, expected_token):
            SERVICE_AUTH_FAILURES.inc()
            raise ApiError("UNAUTHORIZED_SERVICE", "Internal service authentication required.", 401)
    return dependency


def require_internal_service(authorization: str | None = Header(default=None), x_casahost_internal_token: str | None = Header(default=None)) -> None:
    """Default dependency retained for compatibility with direct imports."""
    return internal_auth(None)(authorization, x_casahost_internal_token)


require_internal_service.expected_token = None  # type: ignore[attr-defined]
