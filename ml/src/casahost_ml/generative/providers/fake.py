from __future__ import annotations

from typing import Mapping

from ..intent import classify_intent
from ..schemas import ConversationStateV1, GenerativeRuntimeStatus, ProviderStructuredResult
from .base import CasahostLlmProvider


class _DeterministicProvider(CasahostLlmProvider):
    def __init__(self, name: str):
        self.name = name

    def generate_structured(self, *, user_text: str, state: ConversationStateV1, context: Mapping[str, str]) -> ProviderStructuredResult:
        intent = classify_intent(user_text, state)
        return ProviderStructuredResult(
            status=GenerativeRuntimeStatus.LLM_AVAILABLE,
            intent=intent,
            response_text=None,
            provider=self.name,
            model="test-only-deterministic",
        )


class DeterministicProviderA(_DeterministicProvider):
    def __init__(self):
        super().__init__("TEST_ONLY_PROVIDER_A")


class DeterministicProviderB(_DeterministicProvider):
    def __init__(self):
        super().__init__("TEST_ONLY_PROVIDER_B")


__all__ = ["DeterministicProviderA", "DeterministicProviderB"]
