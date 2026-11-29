"""Bounded read-only conversation harness for M10-R15.3.

The harness is deliberately ephemeral: Spring remains the authority for
property state and assistant contexts.  It keeps only the typed, recent
conversation state required to continue a turn and never persists raw
conversation history or credentials.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from .config import GenerativeConfig
from .graph import run_assistant_turn
from .providers.base import CasahostLlmProvider
from .schemas import AssistantResponseV1, ConversationStateV1
from .tools import AssistantToolClient, AssistantToolContextV1
from .semantics import SemanticResolver


class ConversationTurnRequestV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=50000)


class ConversationTurnResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    response: AssistantResponseV1
    state: ConversationStateV1


class ReadOnlyConversationV1:
    """Stateful, one-property assistant session with no mutation capability."""

    def __init__(
        self,
        *,
        assistant_context: AssistantToolContextV1 | None = None,
        property_context_id: str | None = None,
        provider: CasahostLlmProvider | None = None,
        tool_client: AssistantToolClient | None = None,
        action_gateway: Any | None = None,
        creation_gateway: Any | None = None,
        workflow_gateway: Any | None = None,
        semantic_resolver: SemanticResolver | None = None,
        config: GenerativeConfig | None = None,
        state: ConversationStateV1 | None = None,
    ) -> None:
        self.config = config or GenerativeConfig.from_environment()
        self.assistant_context = assistant_context
        self.property_context_id = property_context_id
        self.provider = provider
        self.tool_client = tool_client
        self.action_gateway = action_gateway
        self.creation_gateway = creation_gateway
        self.workflow_gateway = workflow_gateway
        self.semantic_resolver = semantic_resolver
        self.state = state or ConversationStateV1(property_context_id=property_context_id)

    @property
    def conversation_id(self) -> str:
        return str(self.state.conversation_id)

    def turn(self, text: str) -> ConversationTurnResultV1:
        request = ConversationTurnRequestV1(text=text)
        response, self.state = run_assistant_turn(
            request.text,
            state=self.state,
            provider=self.provider,
            property_context_id=self.property_context_id,
            config=self.config,
            tool_client=self.tool_client,
            assistant_context=self.assistant_context,
            action_gateway=self.action_gateway,
            creation_gateway=self.creation_gateway,
            workflow_gateway=self.workflow_gateway,
            semantic_resolver=self.semantic_resolver,
        )
        return ConversationTurnResultV1(response=response, state=self.state)

    def reset(self) -> None:
        """Discard ephemeral context without touching any operational state."""
        self.state = ConversationStateV1(property_context_id=self.property_context_id)


def run_conversation_turn(
    text: str,
    *,
    conversation: ReadOnlyConversationV1 | None = None,
    **kwargs: Any,
) -> ConversationTurnResultV1:
    """Convenience API used by CLI/internal harnesses and test fixtures."""
    session = conversation or ReadOnlyConversationV1(**kwargs)
    return session.turn(text)


__all__ = [
    "ConversationTurnRequestV1",
    "ConversationTurnResultV1",
    "ReadOnlyConversationV1",
    "run_conversation_turn",
]
