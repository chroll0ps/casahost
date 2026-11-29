"""Small, failure-isolated OpenTelemetry boundary for the ML service.

The service remains usable when the SDK or exporter is not installed.  Trace
context is extracted from W3C ``traceparent`` headers, while request-level
attributes are deliberately limited to bounded metadata.
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Any, Iterator

try:
    from opentelemetry import context, trace
    from opentelemetry.propagate import extract, inject
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor
    _OTEL_AVAILABLE = True
except Exception:  # pragma: no cover - minimal runtime fallback
    context = trace = extract = inject = Resource = TracerProvider = BatchSpanProcessor = None  # type: ignore[assignment]
    _OTEL_AVAILABLE = False


_configured = False


def configure_tracing() -> bool:
    """Configure a non-blocking SDK exporter when explicitly requested.

    Exporter setup is best-effort and never raises into the inference path.
    An OTLP exporter is loaded lazily so the base service does not require a
    collector or network access.
    """
    global _configured
    if _configured or not _OTEL_AVAILABLE:
        return _OTEL_AVAILABLE
    _configured = True
    try:
        provider = TracerProvider(resource=Resource.create({
            "service.name": os.getenv("OTEL_SERVICE_NAME", "casahost-ml"),
            "service.namespace": "casahost",
        }))
        endpoint = os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT")
        if endpoint:
            try:
                from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
                provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint)))
            except Exception:
                # A missing exporter package or unavailable endpoint must not
                # change service behavior.  The SDK still records local spans.
                pass
        trace.set_tracer_provider(provider)
    except Exception:
        return False
    return True


def tracer():
    if not _OTEL_AVAILABLE:
        return None
    configure_tracing()
    return trace.get_tracer("casahost.ml")


@contextmanager
def span(name: str, attributes: dict[str, Any] | None = None) -> Iterator[Any]:
    current = tracer()
    if current is None:
        yield None
        return
    safe_attributes = {
        str(key): str(value)[:120]
        for key, value in (attributes or {}).items()
        if key in {
            "model_family", "model_version", "feature_version", "decision_type",
            "outcome_category", "operation", "provider", "model", "intent_category",
            "tool_name", "tool_outcome",
            "entity_type", "resolution_status", "resolution_basis",
        }
        and value is not None
    }
    with current.start_as_current_span(name, attributes=safe_attributes) as active:
        yield active


def extract_parent(carrier: dict[str, str]):
    """Extract W3C trace context without logging the traceparent value."""
    if not _OTEL_AVAILABLE:
        return None
    try:
        return extract(carrier)
    except Exception:
        return None


def inject_trace_context(carrier: dict[str, str]) -> dict[str, str]:
    """Inject W3C trace context when the SDK is available; never fail a call."""
    if not _OTEL_AVAILABLE:
        return carrier
    try:
        inject(carrier)
    except Exception:
        pass
    return carrier
def current_trace_id() -> str | None:
    if not _OTEL_AVAILABLE:
        return None
    try:
        identifier = trace.get_current_span().get_span_context().trace_id
        return format(identifier, "032x") if identifier else None
    except Exception:
        return None


__all__ = ["configure_tracing", "current_trace_id", "extract_parent", "inject_trace_context", "span"]
