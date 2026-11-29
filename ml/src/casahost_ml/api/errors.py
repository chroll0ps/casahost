from __future__ import annotations

from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse


class ApiError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400, details: dict[str, Any] | None = None):
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        super().__init__(code)


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    payload: dict[str, Any] = {
        "error": {"code": exc.code, "message": exc.message, "request_id": getattr(request.state, "request_id", None)}
    }
    if exc.details:
        payload["error"]["details"] = exc.details
    return JSONResponse(status_code=exc.status_code, content=payload)


async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content={"error": {
        "code": "INFERENCE_INTERNAL_ERROR", "message": "The inference service could not complete the request.",
        "request_id": getattr(request.state, "request_id", None),
    }})
