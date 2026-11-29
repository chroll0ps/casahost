from __future__ import annotations

import os
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr


class GenerativeConfig(BaseModel):
    """Safe provider configuration; secrets never appear in model dumps."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    provider: str = "hosted_openai_compatible"
    model: str = ""
    api_key: SecretStr | None = None
    base_url: str = ""
    timeout_seconds: float = Field(default=20.0, gt=0, le=120)
    max_retries: int = Field(default=1, ge=0, le=2)
    # Acceptance mode is explicit runtime configuration, never client input.
    # It suppresses only 429 retries; production transient retry behavior is
    # otherwise unchanged.
    acceptance_mode: bool = False
    circuit_failure_threshold: int = Field(default=3, ge=1, le=10)
    circuit_open_seconds: float = Field(default=30.0, gt=0, le=600)
    max_graph_steps: int = Field(default=8, ge=1, le=32)
    max_provider_calls: int = Field(default=2, ge=0, le=8)
    max_tool_calls: int = Field(default=2, ge=0, le=8)
    max_conversation_messages: int = Field(default=20, ge=4, le=40)
    max_conversation_age_seconds: int = Field(default=86400, ge=60, le=604800)
    max_context_chars: int = Field(default=12000, ge=1000, le=50000)
    max_output_tokens: int = Field(default=512, ge=32, le=4096)
    response_language_preference: Literal["AUTO", "DARIJA", "ARABIC", "FRENCH", "ENGLISH"] = "AUTO"

    @classmethod
    def from_environment(cls) -> "GenerativeConfig":
        raw_key = os.getenv("CASAHOST_LLM_API_KEY", "").strip()
        return cls(
            provider=os.getenv("CASAHOST_LLM_PROVIDER", "hosted_openai_compatible").strip(),
            model=os.getenv("CASAHOST_LLM_MODEL", "").strip(),
            api_key=SecretStr(raw_key) if raw_key else None,
            base_url=os.getenv("CASAHOST_LLM_BASE_URL", "").strip(),
            timeout_seconds=float(os.getenv("CASAHOST_LLM_TIMEOUT_SECONDS", "20")),
            max_retries=int(os.getenv("CASAHOST_LLM_MAX_RETRIES", "1")),
            acceptance_mode=os.getenv("CASAHOST_LLM_ACCEPTANCE_MODE", "false").strip().lower() in {"1", "true", "yes"},
            circuit_failure_threshold=int(os.getenv("CASAHOST_LLM_CIRCUIT_FAILURE_THRESHOLD", "3")),
            circuit_open_seconds=float(os.getenv("CASAHOST_LLM_CIRCUIT_OPEN_SECONDS", "30")),
            max_graph_steps=int(os.getenv("CASAHOST_LLM_MAX_GRAPH_STEPS", "8")),
            max_provider_calls=int(os.getenv("CASAHOST_LLM_MAX_PROVIDER_CALLS", "2")),
            max_tool_calls=int(os.getenv("CASAHOST_ASSISTANT_MAX_TOOL_CALLS", "2")),
            max_conversation_messages=int(os.getenv("CASAHOST_ASSISTANT_MAX_MESSAGES", "20")),
            max_conversation_age_seconds=int(os.getenv("CASAHOST_ASSISTANT_MAX_AGE_SECONDS", "86400")),
            max_context_chars=int(os.getenv("CASAHOST_ASSISTANT_MAX_CONTEXT_CHARS", "12000")),
            max_output_tokens=int(os.getenv("CASAHOST_LLM_MAX_OUTPUT_TOKENS", "512")),
            response_language_preference=os.getenv("CASAHOST_LLM_RESPONSE_LANGUAGE", "AUTO").upper(),
        )

    @property
    def configured(self) -> bool:
        return bool(self.provider and self.model and self.api_key and self.base_url)

    def safe_diagnostics(self) -> dict[str, object]:
        """Diagnostics contain presence only, never URL or secret material."""
        return {
            "provider": self.provider,
            "model_present": bool(self.model),
            "api_key_present": bool(self.api_key and self.api_key.get_secret_value()),
            "base_url_present": bool(self.base_url),
            "timeout_seconds": self.timeout_seconds,
            "max_retries": self.max_retries,
            "acceptance_mode": self.acceptance_mode,
            "effective_rate_limit_retries": 0 if self.acceptance_mode else self.max_retries,
            "circuit_failure_threshold": self.circuit_failure_threshold,
            "circuit_open_seconds": self.circuit_open_seconds,
            "max_graph_steps": self.max_graph_steps,
            "max_provider_calls": self.max_provider_calls,
            "max_tool_calls": self.max_tool_calls,
            "max_conversation_messages": self.max_conversation_messages,
            "max_conversation_age_seconds": self.max_conversation_age_seconds,
            "max_context_chars": self.max_context_chars,
        }
