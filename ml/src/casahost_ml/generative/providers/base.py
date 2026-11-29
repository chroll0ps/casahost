from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Mapping

from ..schemas import ConversationStateV1, ProviderStructuredResult


class CasahostLlmProvider(ABC):
    """Replaceable provider boundary; Spring/tool contracts never depend on SDK types."""

    name = "provider"

    @abstractmethod
    def generate_structured(
        self,
        *,
        user_text: str,
        state: ConversationStateV1,
        context: Mapping[str, str],
    ) -> ProviderStructuredResult:
        raise NotImplementedError

