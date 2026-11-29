"""Deterministic strict JSON-Schema compatibility for hosted providers.

The transport schema is deliberately derived from the authoritative Pydantic
model.  It only normalizes constrained-decoding details (closed objects,
required nullable properties, and scalar nullable unions); provider responses
are still validated by the original Pydantic model after transport.
"""

from __future__ import annotations

import copy
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel


def _is_object_schema(schema: Mapping[str, Any]) -> bool:
    return schema.get("type") == "object" or "properties" in schema


def _is_scalar_schema(schema: Mapping[str, Any]) -> bool:
    types = schema.get("type")
    if isinstance(types, list):
        return all(item in {"string", "number", "integer", "boolean", "null"} for item in types)
    return types in {"string", "number", "integer", "boolean", "null"} or "enum" in schema


def _resolve_ref(schema: Mapping[str, Any], root: Mapping[str, Any]) -> dict[str, Any]:
    reference = schema.get("$ref")
    if not isinstance(reference, str) or not reference.startswith("#/$defs/"):
        return dict(schema)
    definition = root.get("$defs", {}).get(reference.removeprefix("#/$defs/"))
    return copy.deepcopy(definition) if isinstance(definition, Mapping) else dict(schema)


def _normalize_scalar_union(branches: list[Mapping[str, Any]], root: Mapping[str, Any]) -> dict[str, Any] | None:
    resolved = [_resolve_ref(branch, root) for branch in branches]
    if not all(_is_scalar_schema(branch) for branch in resolved):
        return None
    types: list[str] = []
    enum_values: list[Any] = []
    has_enum = False
    merged: dict[str, Any] = {}
    for branch in resolved:
        branch_types = branch.get("type")
        if isinstance(branch_types, list):
            branch_type_values = branch_types
        elif isinstance(branch_types, str):
            branch_type_values = [branch_types]
        else:
            branch_type_values = []
        for branch_type in branch_type_values:
            if branch_type not in types:
                types.append(branch_type)
        if "enum" in branch:
            has_enum = True
            for value in branch["enum"]:
                if value not in enum_values:
                    enum_values.append(value)
        for key in ("maxLength", "minLength", "minimum", "maximum", "pattern", "format"):
            if key in branch and key not in merged:
                merged[key] = copy.deepcopy(branch[key])
        if "title" in branch and "title" not in merged:
            merged["title"] = branch["title"]
    if not types:
        return None
    result: dict[str, Any] = {"type": types[0] if len(types) == 1 else types}
    result.update(merged)
    if has_enum:
        if "null" in types and None not in enum_values:
            enum_values.append(None)
        result["enum"] = enum_values
    return result


def _normalize_nullable_object_union(branches: list[Mapping[str, Any]], root: Mapping[str, Any], path: str) -> dict[str, Any] | None:
    """Collapse ``object | null`` into one closed nullable object schema.

    Strict hosted providers reject an optional nested object when it is left as
    an ambiguous ``anyOf``. The property remains required and nullable; only
    the transport representation is normalized.
    """
    resolved = [_resolve_ref(branch, root) for branch in branches]
    object_branches = [branch for branch in resolved if _is_object_schema(branch)]
    null_branches = [branch for branch in resolved if branch.get("type") == "null"]
    if len(object_branches) != 1 or len(null_branches) != 1:
        return None
    normalized = _normalize_node(object_branches[0], root, f"{path}/object")
    if not isinstance(normalized, dict):
        return None
    normalized["type"] = ["object", "null"]
    return normalized


def _normalize_node(node: Any, root: Mapping[str, Any], path: str) -> Any:
    if isinstance(node, list):
        return [_normalize_node(item, root, f"{path}/{index}") for index, item in enumerate(node)]
    if not isinstance(node, Mapping):
        return node
    if "anyOf" in node and isinstance(node.get("anyOf"), list):
        branches = list(node["anyOf"])
        tagged = [branch for branch in branches if isinstance(branch, Mapping) and "oneOf" in branch]
        nulls = [branch for branch in branches if isinstance(branch, Mapping) and branch.get("type") == "null"]
        if len(tagged) == 1 and len(nulls) == 1 and len(tagged) + len(nulls) == len(branches) and _discriminator_is_valid(tagged[0], root):
            # Flatten an optional discriminated union to anyOf(tagged variants,
            # null), rather than nesting a second union under the property.
            node = {key: value for key, value in node.items() if key != "anyOf"}
            node["anyOf"] = [*tagged[0]["oneOf"], *nulls]
    # Pydantic emits oneOf + discriminator for tagged unions. OpenAI-compatible
    # strict structured output accepts the equivalent anyOf form; the literal
    # discriminator values make branches mutually exclusive. Pydantic performs
    # the authoritative tagged-union validation after decoding.
    if "oneOf" in node and _discriminator_is_valid(node, root):
        node = {key: value for key, value in node.items() if key != "discriminator"}
        node = {("anyOf" if key == "oneOf" else key): value for key, value in node.items()}
    if "anyOf" in node:
        scalar_union = _normalize_scalar_union(list(node["anyOf"]), root)
        if scalar_union is not None:
            return scalar_union
        object_union = _normalize_nullable_object_union(list(node["anyOf"]), root, path)
        if object_union is not None:
            return object_union
    result = {str(key): copy.deepcopy(value) for key, value in node.items()}
    if "const" in result:
        const_value = result.pop("const")
        result["enum"] = [const_value]
    if "anyOf" in result:
        result["anyOf"] = [_normalize_node(branch, root, f"{path}/anyOf/{index}") for index, branch in enumerate(result["anyOf"])]
    if "oneOf" in result:
        result["oneOf"] = [_normalize_node(branch, root, f"{path}/oneOf/{index}") for index, branch in enumerate(result["oneOf"])]
    if "properties" in result and isinstance(result["properties"], Mapping):
        normalized_properties = {
            str(name): _normalize_node(value, root, f"{path}/properties/{name}")
            for name, value in result["properties"].items()
        }
        result["properties"] = normalized_properties
        result["required"] = list(normalized_properties.keys())
        result["additionalProperties"] = False
    elif result.get("type") == "object":
        result["additionalProperties"] = False
    if "items" in result:
        result["items"] = _normalize_node(result["items"], root, f"{path}/items")
    if "$defs" in result and isinstance(result["$defs"], Mapping):
        result["$defs"] = {
            str(name): _normalize_node(value, root, f"{path}/$defs/{name}")
            for name, value in result["$defs"].items()
        }
    return result


def build_strict_provider_schema(model: type[BaseModel]) -> dict[str, Any]:
    """Build a provider-compatible schema without changing ``model``."""
    original = model.model_json_schema()
    return _normalize_node(original, original, "$")


def _discriminator_is_valid(schema: Mapping[str, Any], root: Mapping[str, Any]) -> bool:
    discriminator = schema.get("discriminator")
    if not isinstance(discriminator, Mapping):
        return False
    property_name = discriminator.get("propertyName")
    branches = schema.get("oneOf") or schema.get("anyOf")
    if not isinstance(property_name, str) or not isinstance(branches, list):
        return False
    values: list[Any] = []
    for branch in branches:
        resolved = _resolve_ref(branch, root)
        property_schema = (resolved.get("properties") or {}).get(property_name)
        if not isinstance(property_schema, Mapping):
            return False
        branch_values = property_schema.get("enum")
        if branch_values is None and "const" in property_schema:
            branch_values = [property_schema["const"]]
        if not isinstance(branch_values, list) or not branch_values or set(values).intersection(branch_values):
            return False
        values.extend(branch_values)
    return True


def _object_key_sets_are_disjoint(schema: Mapping[str, Any], root: Mapping[str, Any]) -> bool:
    branches = schema.get("oneOf") or schema.get("anyOf")
    if not isinstance(branches, list) or not branches:
        return False
    resolved_branches = [_resolve_ref(branch, root) for branch in branches]
    object_branches = [branch for branch in resolved_branches if _is_object_schema(branch)]
    non_object_branches = [branch for branch in resolved_branches if not _is_object_schema(branch)]
    if not object_branches or any(branch.get("type") != "null" for branch in non_object_branches):
        return False
    key_sets: list[set[str]] = []
    for resolved in object_branches:
        if not _is_object_schema(resolved) or resolved.get("additionalProperties") is not False:
            return False
        required = resolved.get("required")
        if not isinstance(required, list) or not required:
            return False
        key_sets.append(set(str(item) for item in required))
    if all(left.isdisjoint(right) for index, left in enumerate(key_sets) for right in key_sets[index + 1 :]):
        return True
    # Tagged object variants necessarily share their discriminator key. They
    # remain unambiguous when that required property has pairwise-disjoint
    # literal enum values in every closed branch.
    common_required = set.intersection(*key_sets)
    for name in common_required:
        values: list[set[str]] = []
        for resolved in object_branches:
            prop = (resolved.get("properties") or {}).get(name)
            if not isinstance(prop, Mapping) or not isinstance(prop.get("enum"), list):
                break
            values.append({str(item) for item in prop["enum"]})
        if len(values) == len(object_branches) and all(values[i].isdisjoint(values[j]) for i in range(len(values)) for j in range(i + 1, len(values))):
            return True
    return False


def audit_strict_schema(schema: Mapping[str, Any]) -> list[dict[str, str]]:
    """Return deterministic Groq-style strict-schema compatibility findings."""
    findings: list[dict[str, str]] = []

    def add(code: str, path: str) -> None:
        findings.append({"code": code, "path": path})

    def visit(node: Any, path: str, root: Mapping[str, Any]) -> None:
        if isinstance(node, list):
            for index, item in enumerate(node):
                visit(item, f"{path}/{index}", root)
            return
        if not isinstance(node, Mapping):
            return
        if _is_object_schema(node):
            if node.get("additionalProperties") is not False:
                add("OPEN_OBJECT" if "properties" not in node else "MISSING_ADDITIONAL_PROPERTIES_FALSE", path)
            properties = node.get("properties")
            if isinstance(properties, Mapping):
                required = set(node.get("required", [])) if isinstance(node.get("required"), list) else set()
                for name in properties:
                    if name not in required:
                        add("OPTIONAL_PROPERTY_NOT_REQUIRED", f"{path}/properties/{name}")
                for name, value in properties.items():
                    visit(value, f"{path}/properties/{name}", root)
        for keyword in ("anyOf", "oneOf"):
            branches = node.get(keyword)
            if isinstance(branches, list) and len(branches) > 1:
                if not _discriminator_is_valid(node, root) and not _object_key_sets_are_disjoint(node, root):
                    add("AMBIGUOUS_ANYOF", f"{path}/{keyword}")
                for index, branch in enumerate(branches):
                    visit(branch, f"{path}/{keyword}/{index}", root)
        if "discriminator" in node and not _discriminator_is_valid(node, root):
            add("INVALID_DISCRIMINATOR", path)
        if "items" in node:
            visit(node["items"], f"{path}/items", root)
        if "$defs" in node and isinstance(node["$defs"], Mapping):
            for name, value in node["$defs"].items():
                visit(value, f"{path}/$defs/{name}", root)

    visit(schema, "$", schema)
    return findings


__all__ = ["audit_strict_schema", "build_strict_provider_schema"]
