from __future__ import annotations

import asyncio
import logging
import os
from uuid import UUID, uuid4
from contextlib import asynccontextmanager

from fastapi import Body, Depends, FastAPI, Path, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response

from .config import ServiceConfig
from .errors import ApiError, api_error_handler, unexpected_error_handler
from .middleware import CorrelationMiddleware
from .metrics import prometheus_payload, record_model_components
from .registry import CachedModelRegistry
from .schemas.decision import PersonalizedDecisionRequestV1, PersonalizedDecisionResponseV1
from .schemas.model_status import ModelStatusResponseV1
from .schemas.prediction import NextActionInferenceRequestV1, NextActionInferenceResponseV1
from .schemas.recommendation import ScheduleOpportunityInferenceRequestV1, ScheduleOpportunityInferenceResponseV1
from .security import internal_auth
from .services import InferenceService
from .tracing import configure_tracing
from ..generative.config import GenerativeConfig
from ..generative.language import detect_language
from ..generative.providers.base import CasahostLlmProvider
from ..generative.providers.fake import DeterministicProviderA
from ..generative.providers.hosted import HostedOpenAICompatibleProvider
from ..generative.schemas import ConversationStateV1, AssistantSemanticPlanV1
from .schemas.assistant import SemanticPlanRequestV1


def _semantic_plan_diagnostics(result):
    """Attach only typed intent fields from the provider result to the plan trace."""
    diagnostics = result.safe_provider_diagnostics
    intent = result.intent
    if diagnostics is None or intent is None:
        return diagnostics
    reference = intent.context_reference
    return diagnostics.model_copy(update={
        "ml_plan_intent": intent.intent.value,
        "ml_plan_operation": intent.requested_action.value if intent.requested_action is not None else None,
        "ml_plan_context_reference_kind": reference.kind.value if reference is not None else None,
        "ml_plan_context_reference_ordinal": reference.ordinal if reference is not None else None,
    })


def create_app(
    config: ServiceConfig | None = None,
    service: InferenceService | None = None,
    semantic_provider: CasahostLlmProvider | None = None,
) -> FastAPI:
    configure_tracing()
    config = config or ServiceConfig.from_env()
    auth_dependency = internal_auth(config.service_token)
    registry = service.registry if service is not None else CachedModelRegistry(
        config.model_root, config.recommendation_root, config.cache_max_size
    )
    service = service or InferenceService(registry)
    if semantic_provider is None:
        generative_config = GenerativeConfig.from_environment()
        # The deterministic provider is deliberately an explicit TEST_ONLY
        # seam for isolated E2E runs.  It is selected only when the ML
        # service environment is explicitly test/e2e; production profiles
        # always use the provider-neutral hosted adapter and fail closed when
        # it is not configured.
        test_only = (
            generative_config.provider.casefold() == "test-only"
            and os.getenv("CASAHOST_ML_SERVICE_ENV", "").casefold() in {"test", "e2e"}
        )
        if test_only:
            semantic_provider = DeterministicProviderA()
        else:
            semantic_provider = HostedOpenAICompatibleProvider(generative_config)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.config = config
        application.state.service = service
        application.state.semaphore = asyncio.Semaphore(max(config.max_concurrent_requests, 1))
        logging.getLogger("casahost_ml.api").info("ML inference service started")
        yield

    application = FastAPI(
        title="CASAHOST Internal ML Inference API", version="1.0.0", description="Private, advisory, property-scoped ML inference.",
        docs_url="/docs", redoc_url="/redoc", lifespan=lifespan,
    )
    application.add_middleware(CorrelationMiddleware)
    application.add_exception_handler(ApiError, api_error_handler)
    application.add_exception_handler(Exception, unexpected_error_handler)

    async def limited():
        async with application.state.semaphore:
            yield

    async def bounded(call, *args):  # type: ignore[no-untyped-def]
        try:
            return await asyncio.wait_for(asyncio.to_thread(call, *args), timeout=config.inference_timeout_seconds)
        except asyncio.TimeoutError as exc:
            raise ApiError("INFERENCE_TIMEOUT", "The inference request exceeded its time limit.", 503) from exc

    @application.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError):
        return JSONResponse(status_code=422, content={"error": {
            "code": "INVALID_REQUEST", "message": "The request does not match the inference contract.",
            "request_id": getattr(request.state, "request_id", None),
        }})

    @application.get("/health/live", tags=["health"])
    async def health_live():
        return {"status": "LIVE", "service": "casahost-ml"}

    @application.get("/health/ready", tags=["health"])
    async def health_ready():
        issues = config.validation_issues()
        return JSONResponse(status_code=200 if not issues else 503, content={
            "status": "READY" if not issues else "NOT_READY", "issues": issues,
        })

    @application.get("/metrics", dependencies=[Depends(auth_dependency)], include_in_schema=False)
    async def metrics():
        return Response(content=prometheus_payload(), media_type="text/plain; version=0.0.4")

    property_path = Path(..., min_length=1, max_length=160, pattern=r"^[A-Za-z0-9_.:-]+$")

    @application.post("/internal/v1/properties/{property_id}/predictions/next-action", response_model=NextActionInferenceResponseV1, dependencies=[Depends(auth_dependency), Depends(limited)], tags=["inference"])
    async def next_action(http_request: Request, property_id: str = property_path, request: NextActionInferenceRequestV1 = Body(...)):
        result = await bounded(service.predict_next_action, property_id, request)
        payload = result.model_dump(mode="json")
        payload["predicted_action"] = result.predicted_action.model_dump(mode="json") if result.predicted_action else None
        payload["timing_source"] = "DETERMINISTIC_TIME_BASELINE" if request.deterministic_timing_valid else "NOT_AVAILABLE"
        payload["parameter_status"] = "DATA_NOT_READY"
        payload["request_id"] = getattr(http_request.state, "request_id", None) if http_request else None
        return payload

    @application.post("/internal/v1/properties/{property_id}/recommendations/schedule-opportunity", response_model=ScheduleOpportunityInferenceResponseV1, dependencies=[Depends(auth_dependency), Depends(limited)], tags=["recommendation"])
    async def schedule_opportunity(http_request: Request, property_id: str = property_path, request: ScheduleOpportunityInferenceRequestV1 = Body(...)):
        result = await bounded(service.recommend_schedule, property_id, request)
        result["property_id_pseudo"] = property_id
        result["request_id"] = getattr(http_request.state, "request_id", None) if http_request else None
        return result

    @application.post("/internal/v1/properties/{property_id}/decisions/personalized", response_model=PersonalizedDecisionResponseV1, dependencies=[Depends(auth_dependency), Depends(limited)], tags=["decision"])
    async def personalized_decision(http_request: Request, property_id: str = property_path, request: PersonalizedDecisionRequestV1 = Body(...)):
        result = await bounded(service.personalized_decision, property_id, request)
        return {"result": result, "request_id": getattr(http_request.state, "request_id", None) if http_request else None}

    @application.get("/internal/v1/properties/{property_id}/models/status", response_model=ModelStatusResponseV1, dependencies=[Depends(auth_dependency)], tags=["models"])
    async def model_status(http_request: Request, property_id: str = property_path):
        components = registry.status(property_id)
        record_model_components(components)
        return {"property_id_pseudo": property_id, "components": components, "request_id": getattr(http_request.state, "request_id", None) if http_request else None}

    @application.post(
        "/internal/v1/properties/{property_id}/assistant/semantic-plan",
        response_model=AssistantSemanticPlanV1,
        dependencies=[Depends(auth_dependency), Depends(limited)],
        tags=["assistant"],
    )
    async def assistant_semantic_plan(
        http_request: Request,
        property_id: str = property_path,
        request: SemanticPlanRequestV1 = Body(...),
    ):
        try:
            conversation_id = UUID(request.conversation_id) if request.conversation_id else uuid4()
        except ValueError:
            conversation_id = uuid4()
        state = ConversationStateV1(
            conversation_id=conversation_id,
            property_context_id=property_id,
        )
        result = await bounded(
            lambda: semantic_provider.generate_structured(
                user_text=request.text,
                state=state,
                context={
                    # The caller may omit language; derive a bounded style
                    # hint before the provider call so Arabic/Darija output
                    # is not lost to an UNKNOWN request profile.
                    "language": (
                        request.language
                        if request.language and request.language.upper() != "UNKNOWN"
                        else detect_language(request.text).value
                    ),
                    **{str(key)[:80]: str(value)[:240] for key, value in list(request.context.items())[:20]},
                    "referents": ", ".join(request.referents[:20]),
                },
            )
        )
        return AssistantSemanticPlanV1(
            property_reference=property_id,
            status=result.status,
            intent=result.intent,
            provider=result.provider,
            model=result.model,
            safe_error_code=result.safe_error_code,
            context_resolution=result.context_resolution,
            safe_validation_diagnostics=result.safe_validation_diagnostics,
            safe_provider_diagnostics=_semantic_plan_diagnostics(result),
        ).model_dump(mode="json")

    return application


app = create_app()
