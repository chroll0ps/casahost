"""Loopback-only scripted semantic fixture for Mobile Assistant security E2E.

The fixture supplies one typed interpretation at a time through the normal
FastAPI semantic endpoint. It tests Spring's authority and client contracts;
it is not evidence of hosted language-model interpretation.
"""

from __future__ import annotations

import hmac
import os
from threading import Lock

from fastapi import Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from casahost_ml.api.app import create_app
from casahost_ml.generative.providers.fake import DeterministicProviderA
from casahost_ml.generative.schemas import (
    AssistantIntentV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
    ProviderStructuredResult,
)


class FixturePlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    case_id: str = Field(min_length=1, max_length=80)
    expected_property_id: str = Field(min_length=1, max_length=80)
    intent: AssistantIntentV1


class ScriptedProvider:
    name = "TEST_ONLY_MOBILE_CLOSURE"

    def __init__(self) -> None:
        self._fallback = DeterministicProviderA()
        self._lock = Lock()
        self._pending: FixturePlan | None = None
        self._last_consumed_case_id: str | None = None

    def queue(self, plan: FixturePlan) -> None:
        with self._lock:
            if self._pending is not None:
                raise ValueError("LOCAL_FIXTURE_ALREADY_QUEUED")
            self._pending = plan

    def status(self) -> dict[str, object]:
        with self._lock:
            return {
                "pending_case_id": self._pending.case_id if self._pending else None,
                "last_consumed_case_id": self._last_consumed_case_id,
            }

    def generate_structured(
        self, *, user_text: str, state: ConversationStateV1, context: dict[str, str]
    ) -> ProviderStructuredResult:
        with self._lock:
            plan = self._pending
            self._pending = None
            if plan is not None:
                self._last_consumed_case_id = plan.case_id
        if plan is None:
            return self._fallback.generate_structured(user_text=user_text, state=state, context=context)
        if not user_text.strip() or plan.expected_property_id != state.property_context_id:
            raise ValueError("LOCAL_FIXTURE_SCOPE_MISMATCH")
        return ProviderStructuredResult(
            status=GenerativeRuntimeStatus.LLM_AVAILABLE,
            intent=plan.intent,
            provider=self.name,
            model="test-only-scripted",
        )


if (
    os.getenv("CASAHOST_ML_SERVICE_ENV", "").lower() != "e2e"
    or os.getenv("CASAHOST_LLM_PROVIDER", "").lower() != "test-only"
):
    raise RuntimeError("LOCAL_E2E_PROFILE_REQUIRED")

_local_key = os.getenv("CASAHOST_LOCAL_E2E_KEY", "")
if not _local_key:
    raise RuntimeError("CASAHOST_LOCAL_E2E_KEY_REQUIRED")

_provider = ScriptedProvider()
app = create_app(semantic_provider=_provider)


def _require_local_key(request: Request, supplied: str | None) -> None:
    if request.client is None or request.client.host not in {"127.0.0.1", "::1"}:
        raise HTTPException(status_code=403)
    if not supplied or not hmac.compare_digest(supplied, _local_key):
        raise HTTPException(status_code=403)


@app.post("/local-e2e/plan")
async def queue_plan(
    request: Request,
    plan: FixturePlan,
    key: str | None = Header(default=None, alias="X-Casahost-Local-E2E-Key"),
) -> dict[str, object]:
    _require_local_key(request, key)
    try:
        _provider.queue(plan)
    except ValueError:
        raise HTTPException(status_code=409) from None
    return {"queued": True, "case_id": plan.case_id}


@app.get("/local-e2e/plan/status")
async def plan_status(
    request: Request,
    key: str | None = Header(default=None, alias="X-Casahost-Local-E2E-Key"),
) -> dict[str, object]:
    _require_local_key(request, key)
    return _provider.status()
