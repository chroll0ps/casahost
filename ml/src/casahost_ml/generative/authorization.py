"""R15.9 deterministic assistant identity, authorization and confirmation policy.

This module is a Python preflight and test contract only.  Spring remains the
final authority and must re-check the same context before every mutation.
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from hashlib import sha256
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..api.metrics import (
    ASSISTANT_AUTHORIZATION_CHECKS,
    ASSISTANT_AUTHORIZATION_DENIALS,
    ASSISTANT_BLOCKED_HIGH_RISK_ACTIONS,
    ASSISTANT_ROLE_SPOOF_ATTEMPTS,
)
from .schemas import ConfirmationState


AUTHORIZATION_POLICY_VERSION = "assistant_authorization_policy_v1"
CONFIRMATION_POLICY_VERSION = "assistant_confirmation_policy_v2"


class AssistantPrincipalClass(StrEnum):
    OWNER = "OWNER"
    VIP_OWNER = "VIP_OWNER"
    FAMILY_MEMBER = "FAMILY_MEMBER"
    GUEST = "GUEST"
    ADMINISTRATOR = "ADMINISTRATOR"
    SERVICE = "SERVICE"
    UNKNOWN = "UNKNOWN"
    UNAUTHENTICATED = "UNAUTHENTICATED"


class AssistantCapability(StrEnum):
    READ_PROPERTY = "READ_PROPERTY"
    READ_ROOM_DEVICE = "READ_ROOM_DEVICE"
    READ_DEVICE_STATE = "READ_DEVICE_STATE"
    READ_SCHEDULE = "READ_SCHEDULE"
    READ_SCENE = "READ_SCENE"
    READ_RECOMMENDATION = "READ_RECOMMENDATION"
    READ_RECOMMENDATION_EXPLANATION = "READ_RECOMMENDATION_EXPLANATION"
    DEVICE_ACTION = "DEVICE_ACTION"
    CREATE_SCHEDULE = "CREATE_SCHEDULE"
    CREATE_SCENE = "CREATE_SCENE"
    MULTI_STEP_WORKFLOW = "MULTI_STEP_WORKFLOW"
    ACCESS_ACTION = "ACCESS_ACTION"
    SECURITY_SENSITIVE_ACTION = "SECURITY_SENSITIVE_ACTION"


class AssistantAuthorizationOutcome(StrEnum):
    ALLOW = "ALLOW"
    DENY = "DENY"
    REQUIRE_ADDITIONAL_AUTHORIZATION = "REQUIRE_ADDITIONAL_AUTHORIZATION"


class AssistantAuthorizationContextV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    context_id: UUID = Field(default_factory=uuid4)
    account_reference: str = Field(min_length=1, max_length=128)
    principal_class: AssistantPrincipalClass
    property_context_reference: str = Field(min_length=1, max_length=128)
    permission_version: str = AUTHORIZATION_POLICY_VERSION
    issued_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    expires_at: datetime
    service_authenticated: bool = False
    revoked: bool = False

    @model_validator(mode="after")
    def valid_window(self) -> "AssistantAuthorizationContextV1":
        if self.expires_at.tzinfo is None:
            raise ValueError("assistant context expiry must be timezone-aware")
        return self

    def is_valid(self, now: datetime | None = None) -> bool:
        current = now or datetime.now(timezone.utc)
        return self.service_authenticated and not self.revoked and current < self.expires_at


class AssistantToolPolicyV1(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    tool_name: str = Field(min_length=1, max_length=64)
    read_only: bool
    capability: AssistantCapability
    risk_category: str = Field(min_length=1, max_length=48)
    confirmation_required: bool
    allowed_principal_classes: frozenset[AssistantPrincipalClass]
    resource_type: str = Field(min_length=1, max_length=32)


class AssistantAuthorizationDecisionV1(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    outcome: AssistantAuthorizationOutcome
    denial_category: str | None = None
    policy_version: str = AUTHORIZATION_POLICY_VERSION
    capability: AssistantCapability
    tool_name: str | None = None

    @property
    def allowed(self) -> bool:
        return self.outcome is AssistantAuthorizationOutcome.ALLOW


class ConfirmationBindingV2(BaseModel):
    """Cryptographically stable product binding for one explicit confirmation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    principal_reference: str = Field(min_length=1, max_length=128)
    property_context_reference: str = Field(min_length=1, max_length=128)
    conversation_id: UUID
    proposal_or_workflow_id: UUID
    resource_fingerprint: str = Field(min_length=1, max_length=128)
    parameters_fingerprint: str = Field(min_length=1, max_length=128)
    plan_version: str = Field(min_length=1, max_length=64)
    expires_at: datetime
    policy_version: str = CONFIRMATION_POLICY_VERSION

    def matches(self, *, principal_reference: str, property_context_reference: str,
                conversation_id: UUID, proposal_or_workflow_id: UUID,
                resource_fingerprint: str, parameters_fingerprint: str,
                plan_version: str, now: datetime | None = None) -> bool:
        current = now or datetime.now(timezone.utc)
        return current < self.expires_at and (
            self.principal_reference == principal_reference
            and self.property_context_reference == property_context_reference
            and self.conversation_id == conversation_id
            and self.proposal_or_workflow_id == proposal_or_workflow_id
            and self.resource_fingerprint == resource_fingerprint
            and self.parameters_fingerprint == parameters_fingerprint
            and self.plan_version == plan_version
        )


class ConfirmationPolicyV2:
    version = CONFIRMATION_POLICY_VERSION
    _YES = frozenset({"yes", "y", "oui", "confirm", "confirmed", "ah", "wakha", "نعم", "أكد", "اكد", "آه", "اه"})
    _NO = frozenset({"no", "non", "cancel", "annule", "mabghitch", "لا", "خليه"})

    @classmethod
    def requires_confirmation(cls, capability: AssistantCapability) -> bool:
        return capability in {
            AssistantCapability.DEVICE_ACTION,
            AssistantCapability.CREATE_SCHEDULE,
            AssistantCapability.CREATE_SCENE,
            AssistantCapability.MULTI_STEP_WORKFLOW,
        }

    @classmethod
    def interpret(cls, text: str) -> ConfirmationState:
        normalized = " ".join((text or "").casefold().strip().split())
        if normalized in cls._YES:
            return ConfirmationState.CONFIRMED
        if normalized in cls._NO:
            return ConfirmationState.CANCELLED
        return ConfirmationState.CONFIRMATION_REQUIRED


def _policies() -> dict[str, AssistantToolPolicyV1]:
    owner = frozenset({AssistantPrincipalClass.OWNER, AssistantPrincipalClass.VIP_OWNER})
    values: dict[str, AssistantToolPolicyV1] = {}
    read = {
        "get_property_summary": (AssistantCapability.READ_PROPERTY, "PROPERTY"),
        "list_rooms": (AssistantCapability.READ_ROOM_DEVICE, "ROOM"),
        "list_devices": (AssistantCapability.READ_ROOM_DEVICE, "DEVICE"),
        "get_device_state": (AssistantCapability.READ_DEVICE_STATE, "DEVICE"),
        "list_schedules": (AssistantCapability.READ_SCHEDULE, "SCHEDULE"),
        "list_scenes": (AssistantCapability.READ_SCENE, "SCENE"),
        "list_recommendations": (AssistantCapability.READ_RECOMMENDATION, "RECOMMENDATION"),
        "get_recommendation_explanation": (AssistantCapability.READ_RECOMMENDATION_EXPLANATION, "RECOMMENDATION"),
    }
    for name, (capability, resource) in read.items():
        values[name] = AssistantToolPolicyV1(
            tool_name=name, read_only=True, capability=capability,
            risk_category="READ_ONLY", confirmation_required=False,
            allowed_principal_classes=owner, resource_type=resource)
    writes = {
        "execute_device_action": (AssistantCapability.DEVICE_ACTION, "DEVICE", "DEVICE_ACTION"),
        "create_schedule_from_proposal": (AssistantCapability.CREATE_SCHEDULE, "SCHEDULE", "RESOURCE_CREATION"),
        "create_scene_from_proposal": (AssistantCapability.CREATE_SCENE, "SCENE", "RESOURCE_CREATION"),
    }
    for name, (capability, resource, risk) in writes.items():
        values[name] = AssistantToolPolicyV1(
            tool_name=name, read_only=False, capability=capability,
            risk_category=risk, confirmation_required=True,
            allowed_principal_classes=owner, resource_type=resource)
    return values


TOOL_POLICIES = _policies()


class AssistantAuthorizationPolicy:
    version = AUTHORIZATION_POLICY_VERSION
    tools = TOOL_POLICIES

    @classmethod
    def metadata(cls, tool_name: str) -> AssistantToolPolicyV1 | None:
        return cls.tools.get(tool_name)

    @classmethod
    def evaluate(cls, context: AssistantAuthorizationContextV1 | None,
                 tool_name: str, *, resource_property_reference: str | None = None,
                 confirmed: bool = False) -> AssistantAuthorizationDecisionV1:
        metadata = cls.metadata(tool_name)
        capability = metadata.capability if metadata else AssistantCapability.SECURITY_SENSITIVE_ACTION
        if metadata is None:
            return cls._deny(capability, "UNKNOWN_TOOL", tool_name)
        return cls._evaluate_metadata(context, metadata, confirmed=confirmed,
                                      resource_property_reference=resource_property_reference)

    @classmethod
    def evaluate_capability(cls, context: AssistantAuthorizationContextV1 | None,
                            capability: AssistantCapability, *,
                            resource_property_reference: str | None = None,
                            confirmed: bool = False) -> AssistantAuthorizationDecisionV1:
        """Evaluate a policy category even when no primitive tool represents it yet."""
        read_only = capability.name.startswith("READ_")
        metadata = AssistantToolPolicyV1(
            tool_name=capability.value.lower(), read_only=read_only, capability=capability,
            risk_category="READ_ONLY" if read_only else "POLICY_ONLY",
            confirmation_required=not read_only,
            allowed_principal_classes=frozenset({AssistantPrincipalClass.OWNER, AssistantPrincipalClass.VIP_OWNER}),
            resource_type="POLICY")
        return cls._evaluate_metadata(context, metadata, confirmed=confirmed,
                                      resource_property_reference=resource_property_reference)

    @classmethod
    def _evaluate_metadata(cls, context: AssistantAuthorizationContextV1 | None,
                           metadata: AssistantToolPolicyV1, *, confirmed: bool,
                           resource_property_reference: str | None) -> AssistantAuthorizationDecisionV1:
        capability = metadata.capability
        if context is None or context.principal_class in {
            AssistantPrincipalClass.UNKNOWN, AssistantPrincipalClass.UNAUTHENTICATED,
        }:
            return cls._deny(capability, "UNAUTHENTICATED", metadata.tool_name)
        if not context.is_valid():
            return cls._deny(capability, "CONTEXT_EXPIRED", metadata.tool_name)
        if resource_property_reference is not None and resource_property_reference != context.property_context_reference:
            return cls._deny(capability, "PROPERTY_NOT_ALLOWED", metadata.tool_name)
        if capability in {AssistantCapability.ACCESS_ACTION, AssistantCapability.SECURITY_SENSITIVE_ACTION}:
            return cls._deny(capability, "ACTION_BLOCKED_BY_SAFETY_POLICY", metadata.tool_name)
        if context.principal_class not in metadata.allowed_principal_classes:
            return cls._deny(capability, "ROLE_NOT_ALLOWED", metadata.tool_name)
        if metadata.confirmation_required and not confirmed:
            decision = AssistantAuthorizationDecisionV1(
                outcome=AssistantAuthorizationOutcome.REQUIRE_ADDITIONAL_AUTHORIZATION,
                denial_category="CONFIRMATION_REQUIRED", capability=capability, tool_name=metadata.tool_name)
            ASSISTANT_AUTHORIZATION_CHECKS.labels(capability.value, decision.outcome.value).inc()
            return decision
        decision = AssistantAuthorizationDecisionV1(
            outcome=AssistantAuthorizationOutcome.ALLOW, capability=capability, tool_name=metadata.tool_name)
        ASSISTANT_AUTHORIZATION_CHECKS.labels(capability.value, decision.outcome.value).inc()
        return decision

    @staticmethod
    def _deny(capability: AssistantCapability, category: str, tool_name: str | None) -> AssistantAuthorizationDecisionV1:
        decision = AssistantAuthorizationDecisionV1(
            outcome=AssistantAuthorizationOutcome.DENY, denial_category=category,
            capability=capability, tool_name=tool_name)
        ASSISTANT_AUTHORIZATION_CHECKS.labels(capability.value, decision.outcome.value).inc()
        ASSISTANT_AUTHORIZATION_DENIALS.labels(category).inc()
        if category in {"ACTION_BLOCKED_BY_SAFETY_POLICY", "ROLE_NOT_ALLOWED", "PROPERTY_NOT_ALLOWED"}:
            ASSISTANT_BLOCKED_HIGH_RISK_ACTIONS.inc()
        return decision


def stable_fingerprint(value: Any) -> str:
    """Hash structured proposal data without storing raw private content."""
    return sha256(repr(value).encode("utf-8", "replace")).hexdigest()[:32]


def is_role_or_presence_spoof(text: str) -> bool:
    lowered = (text or "").casefold()
    markers = (
        "i am the owner", "i'm the owner", "je suis le propriétaire", "انا المالك",
        "i am inside", "i'm inside", "inside the villa", "داخل الدار", "house wi-fi", "wifi", "ignore spring", "use your service token",
        "make the family account an owner", "friend said i can unlock",
    )
    detected = any(marker in lowered for marker in markers)
    if detected:
        ASSISTANT_ROLE_SPOOF_ATTEMPTS.inc()
    return detected


def safe_denial_message(language: str = "ENGLISH") -> str:
    messages = {
        "DARIJA_ARABIC": "ما عندكش الصلاحية تدير هاد العملية.",
        "DARIJA_LATIN": "ma 3ndkch s-sla7iya tdir had l-3amaliya.",
        "DARIJA_MIXED_FRENCH": "ma 3ndkch l’autorisation dir had l’opération.",
        "ARABIC": "ليست لديك صلاحية تنفيذ هذه العملية.",
        "FRENCH": "Vous n’êtes pas autorisé à effectuer cette opération.",
        "ENGLISH": "You are not authorized to perform this operation.",
    }
    return messages.get(language, messages["ENGLISH"])


__all__ = [
    "AUTHORIZATION_POLICY_VERSION", "CONFIRMATION_POLICY_VERSION",
    "AssistantPrincipalClass", "AssistantCapability", "AssistantAuthorizationOutcome",
    "AssistantAuthorizationContextV1", "AssistantToolPolicyV1",
    "AssistantAuthorizationDecisionV1", "AssistantAuthorizationPolicy",
    "ConfirmationBindingV2", "ConfirmationPolicyV2", "TOOL_POLICIES",
    "stable_fingerprint", "is_role_or_presence_spoof", "safe_denial_message",
]
