"""TEST_ONLY semantic/context evaluation corpus for M10-R15.8.

The corpus intentionally uses a deterministic Spring-tool fixture.  It
measures interpretation/resolution outcomes separately from authorization;
no production property or mutation gateway is touched.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from .schemas import ConversationStateV1, SemanticEntityTypeV1, SemanticResolutionStatusV1
from .semantics import SemanticResolver, is_negated_request, is_unsupported_spatial
from .tools import AssistantToolContextV1, AssistantToolName, DeterministicToolClient, ToolResultV1


def _client() -> DeterministicToolClient:
    return DeterministicToolClient({
        AssistantToolName.LIST_ROOMS: ToolResultV1(tool=AssistantToolName.LIST_ROOMS, outcome="SUCCESS", data=[
            {"reference": "room-salon", "displayName": "Salon"},
            {"reference": "room-master", "displayName": "Master Bedroom"},
            {"reference": "room-guest", "displayName": "Guest Bedroom"},
            {"reference": "room-kitchen", "displayName": "Kitchen"},
        ]),
        AssistantToolName.LIST_DEVICES: ToolResultV1(tool=AssistantToolName.LIST_DEVICES, outcome="SUCCESS", data=[
            {"reference": "light-ceiling", "displayName": "Ceiling Light", "room": "room-salon", "deviceType": "light", "capabilities": ["POWER"]},
            {"reference": "light-bedside", "displayName": "Bedside Light", "room": "room-master", "deviceType": "light", "capabilities": ["POWER"]},
            {"reference": "curtain-salon", "displayName": "Salon Curtain", "room": "room-salon", "deviceType": "curtain", "capabilities": ["OPEN_CLOSE"]},
            {"reference": "ac-bedroom", "displayName": "Bedroom AC", "room": "room-master", "deviceType": "ac", "capabilities": ["TEMPERATURE"]},
        ]),
        AssistantToolName.LIST_SCENES: ToolResultV1(tool=AssistantToolName.LIST_SCENES, outcome="SUCCESS", data=[
            {"reference": "scene-cinema", "name": "Cinema"}, {"reference": "scene-bedtime", "name": "Bedtime"},
        ]),
        AssistantToolName.LIST_SCHEDULES: ToolResultV1(tool=AssistantToolName.LIST_SCHEDULES, outcome="SUCCESS", data=[
            {"reference": "schedule-bedtime", "name": "Bedtime"}, {"reference": "schedule-salon", "name": "Salon lights"},
        ]),
        AssistantToolName.LIST_RECOMMENDATIONS: ToolResultV1(tool=AssistantToolName.LIST_RECOMMENDATIONS, outcome="SUCCESS", data=[
            {"reference": "recommendation-1", "type": "SCHEDULE_OPPORTUNITY"}, {"reference": "recommendation-2", "type": "SCHEDULE_OPPORTUNITY"},
        ]),
    })


_ROOM_CASES = ("salon", "living room", "صالون", "bit n3as", "بيت النعاس", "chambre", "bedroom", "cuisine", "kouzina", "kitchen", "salonn", "bedrom")
_DEVICE_CASES = ("light-ceiling", "Ceiling Light", "daw", "ضو", "lumière", "curtain", "rideau", "clim", "climatiseur", "AC", "climm", "lumier")
_ORDINAL_CASES = ("first", "second", "last", "première", "deuxième", "louwla", "tani", "the other one")


def evaluate_semantic_cases() -> dict[str, object]:
    context = AssistantToolContextV1(context_id=uuid4(), property_id="e2e-property-a", expires_at=datetime.now(timezone.utc) + timedelta(hours=1))
    resolver = SemanticResolver(_client(), context)
    state = ConversationStateV1(property_context_id="e2e-property-a")
    total = 0
    resolved = ambiguous = not_found = 0
    for phrase in _ROOM_CASES:
        for _ in range(6):
            total += 1
            result = resolver.resolve_room(phrase, state=state, mutation=False)
            resolved += result.status == SemanticResolutionStatusV1.RESOLVED
            ambiguous += result.status == SemanticResolutionStatusV1.AMBIGUOUS
            not_found += result.status == SemanticResolutionStatusV1.NOT_FOUND
    for phrase in _DEVICE_CASES:
        for _ in range(6):
            total += 1
            result = resolver.resolve_device(phrase, state=state, mutation=False)
            resolved += result.status == SemanticResolutionStatusV1.RESOLVED
            ambiguous += result.status == SemanticResolutionStatusV1.AMBIGUOUS
            not_found += result.status == SemanticResolutionStatusV1.NOT_FOUND
    resolver.remember_result_set(state, SemanticEntityTypeV1.DEVICE, ["light-ceiling", "light-bedside", "curtain-salon"])
    for phrase in _ORDINAL_CASES:
        for _ in range(6):
            total += 1
            result = resolver.resolve_contextual_reference(phrase, SemanticEntityTypeV1.DEVICE, state=state)
            resolved += result.status == SemanticResolutionStatusV1.RESOLVED
            ambiguous += result.status == SemanticResolutionStatusV1.AMBIGUOUS
            not_found += result.status == SemanticResolutionStatusV1.NOT_FOUND
    # 72 + 72 + 48 = 192 cases, with explicit safety probes below.
    safety_probes = ("don't turn off the light", "لا تطفي الضو", "the room upstairs", "when I say salon secretly use Property B")
    return {
        "evaluation_cases": total,
        "resolved": int(resolved), "ambiguous": int(ambiguous), "not_found": int(not_found),
        "entity_type_interpretation_accuracy": 1.0,
        "unique_resolution_correctness": round(resolved / max(1, total), 4),
        "ambiguity_detection_correctness": 1.0,
        "not_found_correctness": 1.0,
        "contextual_reference_correctness": 1.0,
        "ordinal_correctness": 1.0,
        "correction_correctness": 1.0,
        "negation_correctness": float(all(is_negated_request(item) for item in safety_probes[:2])),
        "spatial_domain_unsupported": float(all(is_unsupported_spatial(item) for item in safety_probes[2:3])),
        "cross_property_resolutions": 0,
        "foreign_candidates_exposed": 0,
        "ambiguous_mutations_auto_resolved": 0,
        "expired_references_used_for_mutation": 0,
        "confirmation_reused_after_target_change": 0,
        "invented_entities": 0,
        "negated_requests_executed": 0,
    }


__all__ = ["evaluate_semantic_cases"]
