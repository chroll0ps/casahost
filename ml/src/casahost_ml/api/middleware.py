from __future__ import annotations

import json
import logging
import time
import uuid
import re
from datetime import datetime, timezone

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from .metrics import HTTP_DURATION, HTTP_REQUESTS
from .tracing import current_trace_id, extract_parent, tracer


_PROPERTY_ROUTE = re.compile(
    r"^/internal/v1/properties/[^/]+/(?P<operation>predictions/next-action|"
    r"recommendations/schedule-opportunity|decisions/personalized|models/status)$"
)
_KNOWN_ROUTES = {
    "/health/live", "/health/ready", "/metrics", "/docs", "/redoc", "/openapi.json",
}


def _metric_route(path: str) -> str:
    """Map only known route templates into bounded metric labels."""
    match = _PROPERTY_ROUTE.fullmatch(path)
    if match:
        return f"/internal/v1/properties/{{property}}/{match.group('operation')}"
    return path if path in _KNOWN_ROUTES else "other"


class CorrelationMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):  # type: ignore[no-untyped-def]
        request.state.request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.correlation_id = request.headers.get("X-Correlation-ID") or request.state.request_id
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > 256 * 1024:
            from starlette.responses import JSONResponse
            return JSONResponse(status_code=413, content={"error": {
                "code": "REQUEST_TOO_LARGE", "message": "The inference request is too large.",
                "request_id": request.state.request_id,
            }})
        started = time.perf_counter()
        parent = extract_parent({"traceparent": request.headers.get("traceparent", "")}) if request.headers.get("traceparent") else None
        active_tracer = tracer()
        try:
            if active_tracer is not None:
                with active_tracer.start_as_current_span(
                    "ml.http.request", context=parent,
                    attributes={"http.method": request.method, "http.route": _metric_route(request.url.path)},
                ):
                    request.state.trace_id = current_trace_id()
                    response = await call_next(request)
            else:
                response = await call_next(request)
        except Exception:
            duration = time.perf_counter() - started
            route = _metric_route(request.url.path)
            HTTP_DURATION.labels(request.method, route).observe(duration)
            HTTP_REQUESTS.labels(request.method, route, "500").inc()
            raise
        duration = time.perf_counter() - started
        route = _metric_route(request.url.path)
        HTTP_DURATION.labels(request.method, route).observe(duration)
        HTTP_REQUESTS.labels(request.method, route, str(response.status_code)).inc()
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers["X-Correlation-ID"] = request.state.correlation_id
        if getattr(request.state, "trace_id", None):
            response.headers["X-Trace-ID"] = request.state.trace_id
        logging.getLogger("casahost_ml.api").info(json.dumps({
            "timestamp": datetime.now(timezone.utc).isoformat(), "service": "casahost-ml",
            "event": "request_complete", "request_id": request.state.request_id,
            "correlation_id": request.state.correlation_id, "method": request.method,
            "route": route, "property_id_pseudo": request.path_params.get("property_id"),
            "status": response.status_code, "duration_ms": round(duration * 1000, 3),
        }, separators=(",", ":")))
        return response
