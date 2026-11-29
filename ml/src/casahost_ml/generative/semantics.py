"""Property-scoped semantic resolution for M10-R15.8.

This module deliberately sits between language interpretation and the
authoritative Spring read gateway.  It can suggest a candidate, but it can
never grant access: every candidate is copied from an authorized inventory
result and is revalidated by Spring before a mutation.
"""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher
from datetime import datetime, timezone
from typing import Any, Iterable
from uuid import UUID

from ..api.metrics import (
    ASSISTANT_CONTEXT_EXPIRED_REFERENCES,
    ASSISTANT_CONTEXT_RESETS,
    ASSISTANT_CONTEXTUAL_RESOLUTIONS,
    ASSISTANT_SEMANTIC_AMBIGUOUS,
    ASSISTANT_SEMANTIC_CORRECTIONS,
    ASSISTANT_SEMANTIC_NOT_FOUND,
    ASSISTANT_SEMANTIC_RESOLUTIONS,
)
from ..api.tracing import span
from .schemas import (
    ConversationStateV1,
    SemanticConfidenceClassV1,
    SemanticEntityTypeV1,
    SemanticReferentV1,
    SemanticResolutionBasisV1,
    SemanticResolutionResultV1,
    SemanticResolutionStatusV1,
    SemanticResultSetV1,
)
from .tools import (
    AssistantToolClient,
    AssistantToolContextV1,
    AssistantToolName,
    EmptyInputV1,
    ListDevicesInputV1,
    ToolClientError,
    ToolResultV1,
)


SEMANTIC_POLICY_VERSION = "semantic_resolution_policy_v1"
SEMANTIC_API_VERSION = "r15.8"
MAX_REFERENTS = 20
MAX_RESULT_SETS = 10
MAX_CANDIDATES = 10
FUZZY_THRESHOLD = 0.78
FUZZY_MARGIN = 0.12
MUTATION_FUZZY_THRESHOLD = 0.90
MUTATION_FUZZY_MARGIN = 0.18


_ARABIC_REPLACEMENTS = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ئ": "ي", "ؤ": "و", "ة": "ه", "ـ": ""})


ROOM_ALIASES: dict[str, tuple[str, ...]] = {
    "bedroom": ("bedroom", "bed room", "chambre", "chambr", "bedrom", "bit n3as", "بيت النعاس", "غرفة النوم", "master bedroom", "guest bedroom"),
    "salon": ("salon", "living room", "livingroom", "صالون", "الصالون"),
    "kitchen": ("kitchen", "cuisine", "الكوزينة", "kouzina", "couzina"),
}
DEVICE_ALIASES: dict[str, tuple[str, ...]] = {
    "light": ("light", "lights", "daw", "dwaw", "ضو", "الضو", "الضوء", "lumiere", "lumière", "lumier"),
    "curtain": ("curtain", "rideau", "rideaux", "rideux", "الريدو", "ستار"),
    "ac": ("ac", "clim", "climm", "climatiseur", "climatiser", "مكيف"),
    "heater": ("heater", "heating", "chauffage", "سخان"),
    "door": ("door", "bab", "الباب", "باب"),
    "sensor": ("sensor", "capteur", "حساس"),
}
ACTION_ALIASES: dict[str, tuple[str, ...]] = {
    "TURN_OFF": ("tfi", "طفي", "طفى", "turn off", "eteins", "éteins", "éteindre", "ne ferme pas"),
    "TURN_ON": ("ch3el", "شعل", "allume", "turn on"),
    "CLOSE": ("sed", "سد", "ferme", "close"),
    "OPEN": ("7ell", "حل", "ouvre", "open"),
}


def normalize_reference(value: str) -> str:
    """Normalize human text without changing opaque internal identifiers."""
    text = unicodedata.normalize("NFKC", str(value)).translate(_ARABIC_REPLACEMENTS).casefold()
    text = text.replace("’", "'")
    text = re.sub(r"[\u064b-\u065f\u0670]", "", text)
    text = re.sub(r"[^\w\s%:-]", " ", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()


def _family(value: str, aliases: dict[str, tuple[str, ...]]) -> str | None:
    normalized = normalize_reference(value)
    for canonical, options in aliases.items():
        for option in options:
            alias = normalize_reference(option)
            if normalized == alias or (len(alias) > 3 and re.search(rf"(?<![\w]){re.escape(alias)}(?![\w])", normalized)):
                return canonical
    return None


def room_family(value: str) -> str | None:
    return _family(value, ROOM_ALIASES)


def device_family(value: str) -> str | None:
    return _family(value, DEVICE_ALIASES)


def action_alias(value: str) -> str | None:
    return _family(value, ACTION_ALIASES)


def is_negated_request(text: str) -> bool:
    """Recognize common negation without treating Arabizi lexical digits as values."""
    normalized = normalize_reference(text)
    if re.search(r"\b(?:don't|don t|do not|dont|ne|pas|ma|mabghitch)\b", normalized) and any(
        marker in normalized for marker in ("tfi", "tfich", "turn off", "close", "ferme", "sed", "create", "crée", "dir", "sawb")
    ):
        return True
    if any(marker in normalized for marker in ("لا تطفي", "لا تغلق", "لا تنشئ", "ما تطفيش", "ماتطفيش")):
        return True
    return False


def is_context_reset(text: str) -> bool:
    normalized = normalize_reference(text)
    return normalized in {"forget that", "new topic", "start over", "bda mn jdid", "خلينا نعاودو من جديد", "forget it", "reset"}


def is_same_reference(text: str) -> bool:
    normalized = normalize_reference(text)
    return normalized in {"same", "same one", "do the same", "nafs l7aja", "nafs l7aja", "نفس الحاجة", "نفس الشيء"}


def is_unsupported_spatial(text: str) -> bool:
    normalized = normalize_reference(text)
    return any(token in normalized.split() for token in ("upstairs", "downstairs", "up", "above", "nearby", "next")) or any(
        phrase in normalized for phrase in ("a lfo9", "lfou9", "fo9", "next to", "pres de", "près de")
    )


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _field(item: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = item.get(key)
        if value is not None and str(value).strip():
            return value
    return None


def _candidate(item: Any, entity_type: SemanticEntityTypeV1) -> dict[str, Any] | None:
    if not isinstance(item, dict):
        return None
    ref = _field(item, "reference", "safeReference", "safe_reference", "roomReference", "room_reference", "deviceReference", "device_reference", "sceneReference", "scheduleReference", "recommendationReference", "recommendation_reference", "id")
    name = _field(item, "displayName", "display_name", "name", "label", "title", "room", "device", "scene")
    if ref is None:
        # Names can be used as safe handles only when Spring explicitly gave
        # no opaque reference; they still originate in the authorized result.
        ref = name
    if ref is None:
        return None
    result = dict(item)
    result["_safe_reference"] = str(ref)[:160]
    result["_display_name"] = str(name or ref)[:200]
    result["_entity_type"] = entity_type.value
    return result


def _items(result: ToolResultV1, entity_type: SemanticEntityTypeV1) -> list[dict[str, Any]]:
    data = result.data
    if isinstance(data, dict):
        # Spring projections sometimes wrap collections in a data/items key.
        data = data.get("items", data.get("data", [data]))
    if not isinstance(data, list):
        return []
    return [candidate for value in data[:100] if (candidate := _candidate(value, entity_type)) is not None]


def _score(reference: str, item: dict[str, Any], entity_type: SemanticEntityTypeV1) -> tuple[float, SemanticResolutionBasisV1]:
    query = normalize_reference(reference)
    display = normalize_reference(str(item.get("_display_name", "")))
    raw_ref = normalize_reference(str(item.get("_safe_reference", "")))
    if query == display or query == raw_ref:
        return 1.0, SemanticResolutionBasisV1.EXACT_NAME
    # Owner-facing generic words are presentation hints, not part of an
    # actual custom name ("Bedtime scene" -> the authorized "Bedtime").
    comparison_query = query
    if entity_type == SemanticEntityTypeV1.SCENE:
        comparison_query = re.sub(r"\b(?:scene|scène|scenes|مشهد)\b", "", comparison_query).strip()
    elif entity_type == SemanticEntityTypeV1.SCHEDULE:
        comparison_query = re.sub(r"\b(?:schedule|planning|programme|جدول)\b", "", comparison_query).strip()
    elif entity_type == SemanticEntityTypeV1.RECOMMENDATION:
        comparison_query = re.sub(r"\b(?:recommendation|suggestion|proposition|اقتراح)\b", "", comparison_query).strip()
    if comparison_query and comparison_query == display:
        return 0.99, SemanticResolutionBasisV1.NORMALIZED_LEXICAL
    query = comparison_query or query
    aliases = ROOM_ALIASES if entity_type == SemanticEntityTypeV1.ROOM else DEVICE_ALIASES
    query_family = _family(query, aliases)
    candidate_text = " ".join(str(item.get(key, "")) for key in ("_display_name", "name", "displayName", "display_name", "device_type", "deviceType", "type", "room"))
    candidate_family = _family(candidate_text, aliases)
    if query_family and candidate_family == query_family:
        return 0.94, SemanticResolutionBasisV1.KNOWN_ALIAS
    candidate_norm = normalize_reference(candidate_text)
    if query and query in candidate_norm:
        return 0.86, SemanticResolutionBasisV1.NORMALIZED_LEXICAL
    ratio = SequenceMatcher(a=query, b=display or raw_ref).ratio()
    return ratio, SemanticResolutionBasisV1.FUZZY


class SemanticResolver:
    """Resolve references only from a Spring-authorized, property-scoped inventory."""

    def __init__(self, tool_client: AssistantToolClient, context: AssistantToolContextV1):
        self.tool_client = tool_client
        self.context = context

    def _context_guard(self, entity_type: SemanticEntityTypeV1, reference: str) -> SemanticResolutionResultV1 | None:
        if self.context.is_expired():
            ASSISTANT_CONTEXT_EXPIRED_REFERENCES.inc()
            return SemanticResolutionResultV1(
                entity_type=entity_type, original_reference=reference, normalized_reference=normalize_reference(reference),
                status=SemanticResolutionStatusV1.CONTEXT_EXPIRED, clarification_required=True,
                property_context_reference=self.context.property_id,
            )
        if not self.context.property_id:
            return SemanticResolutionResultV1(
                entity_type=entity_type, original_reference=reference, normalized_reference=normalize_reference(reference),
                status=SemanticResolutionStatusV1.UNAUTHORIZED, clarification_required=False,
            )
        return None

    def _inventory(self, entity_type: SemanticEntityTypeV1, room_reference: str | None = None) -> tuple[list[dict[str, Any]], str | None]:
        tool_map = {
            SemanticEntityTypeV1.ROOM: (AssistantToolName.LIST_ROOMS, EmptyInputV1()),
            SemanticEntityTypeV1.DEVICE: (AssistantToolName.LIST_DEVICES, ListDevicesInputV1(room_reference=room_reference)),
            SemanticEntityTypeV1.SCENE: (AssistantToolName.LIST_SCENES, EmptyInputV1()),
            SemanticEntityTypeV1.SCHEDULE: (AssistantToolName.LIST_SCHEDULES, EmptyInputV1()),
            SemanticEntityTypeV1.RECOMMENDATION: (AssistantToolName.LIST_RECOMMENDATIONS, EmptyInputV1()),
            SemanticEntityTypeV1.PROPERTY: (AssistantToolName.GET_PROPERTY_SUMMARY, EmptyInputV1()),
        }
        tool, payload = tool_map[entity_type]
        try:
            raw_call = getattr(self.tool_client, "call_raw", None)
            result = raw_call(tool, payload, self.context) if callable(raw_call) else self.tool_client.call(tool, payload, self.context)
        except ToolClientError as error:
            return [], error.code
        if result.outcome in {"FORBIDDEN", "ASSISTANT_CONTEXT_EXPIRED", "ASSISTANT_CONTEXT_REQUIRED"}:
            return [], result.outcome
        if result.outcome != "SUCCESS":
            return [], result.outcome
        items = _items(result, entity_type)
        # Treat tool payloads as untrusted presentation data.  If a payload
        # carries an explicit property scope, discard foreign rows before any
        # matching; similarity can never turn them into candidates.
        allowed_scope = {self.context.property_id, str(self.context.context_id)}
        scoped: list[dict[str, Any]] = []
        for item in items:
            raw_scope = _field(item, "propertyId", "property_id", "propertyReference", "property_reference")
            if raw_scope is not None and str(raw_scope) not in allowed_scope:
                continue
            scoped.append(item)
        if entity_type == SemanticEntityTypeV1.DEVICE and room_reference:
            room_key = normalize_reference(room_reference)
            room_rows = [item for item in scoped if _field(item, "roomReference", "room_reference", "room") is not None]
            if room_rows:
                scoped = [item for item in room_rows if normalize_reference(str(_field(item, "roomReference", "room_reference", "room"))) == room_key]
        return scoped, None

    def resolve(self, entity_type: SemanticEntityTypeV1, reference: str, *, state: ConversationStateV1 | None = None,
                room_reference: str | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        guarded = self._context_guard(entity_type, reference)
        normalized = normalize_reference(reference)
        if guarded is not None:
            return guarded
        if state is not None and state.property_context_id is not None and state.property_context_id not in {self.context.property_id, str(self.context.context_id)}:
            return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.UNAUTHORIZED, clarification_required=False, property_context_reference=self.context.property_id,
                context_version=state.context_version))
        if is_unsupported_spatial(reference):
            return SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                                              status=SemanticResolutionStatusV1.DOMAIN_UNSUPPORTED, clarification_required=True,
                                              property_context_reference=self.context.property_id)
        candidates, error = self._inventory(entity_type, room_reference)
        if error in {"ASSISTANT_CONTEXT_EXPIRED", "ASSISTANT_CONTEXT_REQUIRED"}:
            return SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                                              status=SemanticResolutionStatusV1.CONTEXT_EXPIRED, clarification_required=True,
                                              property_context_reference=self.context.property_id)
        if error in {"FORBIDDEN", "UNAUTHORIZED"}:
            return SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                                              status=SemanticResolutionStatusV1.UNAUTHORIZED, clarification_required=False,
                                              property_context_reference=self.context.property_id)
        if not candidates:
            return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.NOT_FOUND, clarification_required=False, property_context_reference=self.context.property_id))
        scored = sorted(
            ((_score(reference, item, entity_type)[0], _score(reference, item, entity_type)[1], item) for item in candidates),
            key=lambda value: value[0], reverse=True,
        )
        best_score, basis, best = scored[0]
        second_score = scored[1][0] if len(scored) > 1 else 0.0
        threshold = MUTATION_FUZZY_THRESHOLD if mutation else FUZZY_THRESHOLD
        margin = MUTATION_FUZZY_MARGIN if mutation else FUZZY_MARGIN
        # Exact display names always win, even when a generic alias has many matches.
        if basis == SemanticResolutionBasisV1.EXACT_NAME:
            selected = [best]
        elif best_score < threshold:
            result = SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.NOT_FOUND, resolution_basis=SemanticResolutionBasisV1.NONE,
                confidence_class=SemanticConfidenceClassV1.NONE, clarification_required=False,
                property_context_reference=self.context.property_id, context_version=state.context_version if state else None)
            return self._record(result)
        elif len(scored) > 1 and best_score - second_score < margin:
            selected = [item for score, _, item in scored if score >= max(threshold, best_score - 0.04)][:MAX_CANDIDATES]
            if not selected:
                selected = [best]
            result = SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.AMBIGUOUS, candidate_safe_references=[item["_safe_reference"] for item in selected],
                candidate_display_names=[item["_display_name"] for item in selected],
                resolution_basis=basis, confidence_class=SemanticConfidenceClassV1.LOW,
                clarification_required=True, property_context_reference=self.context.property_id,
                context_version=state.context_version if state else None)
            return self._record(result)
        else:
            selected = [best]
        confidence = SemanticConfidenceClassV1.HIGH if best_score >= 0.94 else SemanticConfidenceClassV1.MEDIUM
        result = SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
            status=SemanticResolutionStatusV1.RESOLVED, resolved_safe_reference=best["_safe_reference"],
            candidate_safe_references=[item["_safe_reference"] for item in selected], resolution_basis=basis,
            confidence_class=confidence, clarification_required=False, property_context_reference=self.context.property_id,
            context_version=state.context_version if state else None)
        if state is not None:
            display = best.get("_display_name")
            state.remember_referent(SemanticReferentV1(entity_type=entity_type, safe_reference=best["_safe_reference"],
                property_context_reference=self.context.property_id, context_version=state.context_version,
                expires_at=self.context.expires_at, display_name=display))
            if entity_type == SemanticEntityTypeV1.ROOM:
                state.resolved_room_reference = best["_safe_reference"]
            elif entity_type == SemanticEntityTypeV1.DEVICE:
                state.resolved_device_reference = best["_safe_reference"]
            elif entity_type == SemanticEntityTypeV1.RECOMMENDATION:
                state.resolved_recommendation_reference = best["_safe_reference"]
        return self._record(result)

    def _record(self, result: SemanticResolutionResultV1) -> SemanticResolutionResultV1:
        with span("casahost.generative.semantic", {
            "operation": "semantic_resolution",
            "entity_type": result.entity_type.value,
            "status": result.status.value,
            "resolution_basis": result.resolution_basis.value,
        }):
            pass
        ASSISTANT_SEMANTIC_RESOLUTIONS.labels(result.entity_type.value, result.status.value, result.resolution_basis.value).inc()
        if result.status == SemanticResolutionStatusV1.AMBIGUOUS:
            ASSISTANT_SEMANTIC_AMBIGUOUS.labels(result.entity_type.value).inc()
        elif result.status == SemanticResolutionStatusV1.NOT_FOUND:
            ASSISTANT_SEMANTIC_NOT_FOUND.labels(result.entity_type.value).inc()
        return result

    def resolve_room(self, reference: str, *, state: ConversationStateV1 | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        return self.resolve(SemanticEntityTypeV1.ROOM, reference, state=state, mutation=mutation)

    def resolve_property(self, reference: str, *, state: ConversationStateV1 | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        """Resolve only the property summary Spring authorized for this context."""
        return self.resolve(SemanticEntityTypeV1.PROPERTY, reference, state=state, mutation=mutation)

    def resolve_device(self, reference: str, *, room_reference: str | None = None, state: ConversationStateV1 | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        return self.resolve(SemanticEntityTypeV1.DEVICE, reference, state=state, room_reference=room_reference, mutation=mutation)

    def resolve_scene(self, reference: str, *, state: ConversationStateV1 | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        return self.resolve(SemanticEntityTypeV1.SCENE, reference, state=state, mutation=mutation)

    def resolve_schedule(self, reference: str, *, state: ConversationStateV1 | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        return self.resolve(SemanticEntityTypeV1.SCHEDULE, reference, state=state, mutation=mutation)

    def resolve_recommendation(self, reference: str, *, state: ConversationStateV1 | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        return self.resolve(SemanticEntityTypeV1.RECOMMENDATION, reference, state=state, mutation=mutation)

    def resolve_contextual_reference(self, reference: str, entity_type: SemanticEntityTypeV1, *, state: ConversationStateV1) -> SemanticResolutionResultV1:
        normalized = normalize_reference(reference)
        if self.context.is_expired():
            return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.CONTEXT_EXPIRED, clarification_required=True, property_context_reference=self.context.property_id,
                context_version=state.context_version))
        sets = [item for item in state.semantic_result_sets if item.entity_type == entity_type and item.property_context_reference == self.context.property_id and item.context_version == state.context_version and item.expires_at > _now()]
        referents = [item for item in state.semantic_referents if item.entity_type == entity_type and item.property_context_reference == self.context.property_id and item.context_version == state.context_version and item.expires_at > _now()]
        ordinal_map = {"first": 0, "premiere": 0, "première": 0, "louwla": 0, "اولى": 0, "الأولى": 0,
                       "second": 1, "deuxieme": 1, "deuxième": 1, "tani": 1, "الثاني": 1,
                       "last": -1, "dernier": -1, "lakhra": -1, "اللخرى": -1}
        if normalized in ordinal_map and sets:
            values = sets[-1].ordered_references
            index = ordinal_map[normalized]
            if values and -len(values) <= index < len(values):
                ref = values[index]
                result = SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                    status=SemanticResolutionStatusV1.RESOLVED, resolved_safe_reference=ref, candidate_safe_references=[ref],
                    resolution_basis=SemanticResolutionBasisV1.RESULT_SET_ORDINAL, confidence_class=SemanticConfidenceClassV1.HIGH,
                    property_context_reference=self.context.property_id, context_version=state.context_version)
                ASSISTANT_CONTEXTUAL_RESOLUTIONS.labels("RESULT_SET_ORDINAL").inc()
                return self._record(result)
        if normalized in {"it", "that", "that one", "this", "this one", "hada", "hadi", "hadak", "celle la", "celle-la"} and len(referents) == 1:
            ref = referents[0].safe_reference
            result = SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.RESOLVED, resolved_safe_reference=ref, candidate_safe_references=[ref],
                resolution_basis=SemanticResolutionBasisV1.CONTEXT_REFERENCE, confidence_class=SemanticConfidenceClassV1.HIGH,
                property_context_reference=self.context.property_id, context_version=state.context_version)
            ASSISTANT_CONTEXTUAL_RESOLUTIONS.labels("CONTEXT_REFERENCE").inc()
            return self._record(result)
        if normalized in {"the other one", "other", "l autre", "l'autre", "lakhra", "l'okhra", "الخرى"}:
            refs = sets[-1].ordered_references if sets else [item.safe_reference for item in referents]
            if len(refs) == 2:
                current = referents[0].safe_reference if referents else None
                alternatives = [item for item in refs if item != current]
                if len(alternatives) == 1:
                    result = SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                        status=SemanticResolutionStatusV1.RESOLVED, resolved_safe_reference=alternatives[0], candidate_safe_references=alternatives,
                        resolution_basis=SemanticResolutionBasisV1.CONTEXT_REFERENCE, confidence_class=SemanticConfidenceClassV1.MEDIUM,
                        property_context_reference=self.context.property_id, context_version=state.context_version)
                    ASSISTANT_CONTEXTUAL_RESOLUTIONS.labels("CONTEXT_REFERENCE").inc()
                    return self._record(result)
            return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
                status=SemanticResolutionStatusV1.AMBIGUOUS, candidate_safe_references=list((sets[-1].ordered_references if sets else [])[:MAX_CANDIDATES]),
                resolution_basis=SemanticResolutionBasisV1.CONTEXT_REFERENCE, confidence_class=SemanticConfidenceClassV1.LOW,
                clarification_required=True, property_context_reference=self.context.property_id, context_version=state.context_version))
        return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference=reference, normalized_reference=normalized,
            status=SemanticResolutionStatusV1.CONTEXT_EXPIRED if not (sets or referents) else SemanticResolutionStatusV1.NOT_FOUND,
            clarification_required=not (sets or referents), property_context_reference=self.context.property_id, context_version=state.context_version))

    def remember_result_set(self, state: ConversationStateV1, entity_type: SemanticEntityTypeV1, references: Iterable[str], *, expires_at: datetime | None = None) -> SemanticResultSetV1:
        result = SemanticResultSetV1(entity_type=entity_type, ordered_references=list(references)[:20], property_context_reference=self.context.property_id or "unknown",
                                     context_version=state.context_version, expires_at=expires_at or self.context.expires_at)
        state.remember_result_set(result)
        return result

    def reset_context(self, state: ConversationStateV1) -> None:
        state.invalidate_semantic_context()
        ASSISTANT_CONTEXT_RESETS.inc()

    def bind_context(self, context: AssistantToolContextV1, state: ConversationStateV1 | None = None) -> None:
        """Switch the authorized scope; stale semantic handles are discarded."""
        previous = (self.context.property_id, self.context.context_id)
        self.context = context
        if state is not None and previous != (context.property_id, context.context_id):
            state.invalidate_semantic_context()

    def resolve_same_reference(self, state: ConversationStateV1, entity_type: SemanticEntityTypeV1) -> SemanticResolutionResultV1:
        """Return one prior referent as a candidate for a *new* plan."""
        refs = [item for item in state.semantic_referents if item.entity_type == entity_type and item.property_context_reference == self.context.property_id and item.context_version == state.context_version and item.expires_at > _now()]
        if len(refs) == 1:
            return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference="same", normalized_reference="same",
                status=SemanticResolutionStatusV1.RESOLVED, resolved_safe_reference=refs[0].safe_reference,
                candidate_safe_references=[refs[0].safe_reference], resolution_basis=SemanticResolutionBasisV1.CONTEXT_REFERENCE,
                confidence_class=SemanticConfidenceClassV1.HIGH, property_context_reference=self.context.property_id,
                context_version=state.context_version))
        return self._record(SemanticResolutionResultV1(entity_type=entity_type, original_reference="same", normalized_reference="same",
            status=SemanticResolutionStatusV1.AMBIGUOUS if refs else SemanticResolutionStatusV1.CONTEXT_EXPIRED,
            candidate_safe_references=[item.safe_reference for item in refs[:MAX_CANDIDATES]],
            resolution_basis=SemanticResolutionBasisV1.CONTEXT_REFERENCE, confidence_class=SemanticConfidenceClassV1.LOW,
            clarification_required=True, property_context_reference=self.context.property_id, context_version=state.context_version))

    def resolve_correction(self, reference: str, entity_type: SemanticEntityTypeV1, *, state: ConversationStateV1, room_reference: str | None = None, mutation: bool = False) -> SemanticResolutionResultV1:
        ASSISTANT_SEMANTIC_CORRECTIONS.inc()
        return self.resolve(entity_type, reference, state=state, room_reference=room_reference, mutation=mutation)

    def prepare_turn(self, text: str, state: ConversationStateV1) -> SemanticResolutionResultV1 | None:
        """Apply only safe contextual bookkeeping for a turn.

        Full inventory lookups remain explicit (``resolve_*``); this helper
        handles reset/negation/expiry and opportunistically captures a unique
        room/device alias for the existing R15.3–R15.7 graph.
        """
        if is_context_reset(text):
            self.reset_context(state)
            return None
        state.last_action_was_negated = is_negated_request(text)
        if self.context.is_expired():
            ASSISTANT_CONTEXT_EXPIRED_REFERENCES.inc()
            state.invalidate_semantic_context()
            return SemanticResolutionResultV1(entity_type=SemanticEntityTypeV1.DEVICE, original_reference=text[:300], normalized_reference=normalize_reference(text),
                status=SemanticResolutionStatusV1.CONTEXT_EXPIRED, clarification_required=True, property_context_reference=self.context.property_id,
                context_version=state.context_version)
        return None


def semantic_clarification(result: SemanticResolutionResultV1, language: str = "ENGLISH") -> str:
    if result.status == SemanticResolutionStatusV1.CONTEXT_EXPIRED:
        return {"DARIJA_ARABIC": "انتهات صلاحية السياق. عاود بدا الطلب من جديد.", "DARIJA_LATIN": "Salat صلاحiyat siyak. 3awd bda talab jdid.", "DARIJA_MIXED_FRENCH": "Le contexte salat. 3awd bda talab jdid.", "FRENCH": "Le contexte a expiré. Veuillez recommencer.", "ARABIC": "انتهت صلاحية السياق. ابدأ الطلب من جديد."}.get(language, "The assistant context expired. Please start again.")
    if result.status == SemanticResolutionStatusV1.AMBIGUOUS:
        return {"DARIJA_ARABIC": "كاينين بزاف ديال الاختيارات. شنو فيهم كتعني؟", "DARIJA_LATIN": "Kaynin kter mn wa7d. Chno fihom kat3ni?", "DARIJA_MIXED_FRENCH": "Kaynin plusieurs choix. Chno fihom kat3ni?", "FRENCH": "Plusieurs éléments correspondent. Lequel voulez-vous ?", "ARABIC": "هناك عدة اختيارات. أيّها تقصد؟"}.get(language, "Several authorized items match. Which one do you mean?")
    if result.status == SemanticResolutionStatusV1.DOMAIN_UNSUPPORTED:
        return {"DARIJA_ARABIC": "ما نقدرش نحدد هاد المكان بلا معلومات موثوقة.", "DARIJA_LATIN": "Ma nqdrch n7dd had lblassa bla ma3lomat m3tamada.", "DARIJA_MIXED_FRENCH": "Ma nqdrch nحدد had l'endroit b les infos lmosmou7 biha.", "FRENCH": "Je ne peux pas déterminer cet emplacement avec les informations disponibles.", "ARABIC": "لا أستطيع تحديد هذا المكان دون معلومات موثوقة."}.get(language, "I cannot determine that location from the available information.")
    return {"DARIJA_ARABIC": "ما لقيتش هاد العنصر فهاد الدار.", "DARIJA_LATIN": "Ma l9itch had l3onsor f had ddar.", "DARIJA_MIXED_FRENCH": "Ma l9itch had l'élément f had ddar.", "FRENCH": "Je n’ai pas trouvé cet élément dans cette propriété.", "ARABIC": "لم أجد هذا العنصر في هذا العقار."}.get(language, "I could not find that item in this property.")


def resolve_semantic_reference(
    resolver: SemanticResolver,
    entity_type: SemanticEntityTypeV1,
    reference: str,
    *,
    state: ConversationStateV1 | None = None,
    room_reference: str | None = None,
    mutation: bool = False,
) -> SemanticResolutionResultV1:
    """Small functional facade for CLI and integration harnesses."""
    return resolver.resolve(entity_type, reference, state=state, room_reference=room_reference, mutation=mutation)


__all__ = [
    "SEMANTIC_POLICY_VERSION", "SEMANTIC_API_VERSION", "SemanticResolver", "normalize_reference",
    "room_family", "device_family", "action_alias", "is_negated_request", "is_context_reset",
    "is_unsupported_spatial", "is_same_reference", "semantic_clarification", "ROOM_ALIASES", "DEVICE_ALIASES",
    "resolve_semantic_reference",
]
