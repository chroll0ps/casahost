from casahost_ml.generative.policy import enforce_foundation_policy
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    ConfirmationState,
    LanguageProfileV1,
    RequestedAction,
)


def test_read_only_persistent_intents_are_typed_and_non_executing() -> None:
    for category, action in (
        (AssistantIntentCategory.SCHEDULE_QUERY, RequestedAction.NEXT),
        (AssistantIntentCategory.SCENE_QUERY, RequestedAction.DETAIL),
        (AssistantIntentCategory.AUTOMATION_QUERY, None),
        (AssistantIntentCategory.AUTOMATION_QUERY, RequestedAction.DETAIL),
    ):
        intent = AssistantIntentV1(
            intent=category,
            language=LanguageProfileV1.ENGLISH,
            response_language=LanguageProfileV1.ENGLISH,
            requested_action=action,
            execution_allowed=False,
        )
        safe = enforce_foundation_policy(intent, "Read the current property data")
        assert safe.intent == category
        assert safe.requested_action == action
        assert safe.confirmation_state == ConfirmationState.NO_CONFIRMATION_REQUIRED
        assert safe.execution_allowed is False


def test_prompt_version_identifies_the_new_read_contract() -> None:
    provider = HostedOpenAICompatibleProvider
    assert provider.classification_prompt_version == "casahost-classifier-v12"
    assert "AUTOMATION_QUERY" in provider.classification_system_prompt
    assert "requested_action=NEXT" in provider.classification_system_prompt


def test_automation_contract_is_typed_non_executing_and_rejects_arbitrary_rule_json() -> None:
    from pydantic import ValidationError
    from casahost_ml.generative.schemas import AutomationSpecV1

    spec = AutomationSpecV1(
        name="Warm room", scene_reference="scene:12", source_device_reference="device:18",
        trigger_type="TELEMETRY_THRESHOLD", source_field="temperature",
        comparison_operator="GT", comparison_value=28, cooldown_seconds=30,
    )
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.AUTOMATION_ACTION_REQUEST,
        language=LanguageProfileV1.ENGLISH,
        response_language=LanguageProfileV1.ENGLISH,
        requested_action=RequestedAction.CREATE,
        automation_spec=spec,
    )
    safe = enforce_foundation_policy(intent, "Create this supported automation")
    assert safe.automation_spec == spec
    assert safe.execution_allowed is False
    assert safe.confirmation_state == ConfirmationState.CONFIRMATION_REQUIRED
    with __import__("pytest").raises(ValidationError):
        AutomationSpecV1.model_validate({"name": "Unsafe", "condition_tree": {"command": "unlock"}})
