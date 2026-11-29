from casahost_ml.extraction.normalize import normalize_action


def test_normalize_allowlisted_actions_without_raw_json_export():
    assert normalize_action("TURN_ON", "{}")[0] == "ON"
    assert normalize_action("SET_TEMPERATURE", '{"temperature": 22.5}') == ("SET_TEMPERATURE", "22.5")
    assert normalize_action("SET_BRIGHTNESS", '{"brightness": 101}')[1] == "INVALID_PARAMETER"
    assert normalize_action("SET_MODE", '{"mode": "cool"}') == ("SET_MODE", "COOL")
    assert normalize_action("SET_FAN_SPEED", '{"fanSpeed": "high"}') == ("SET_FAN_SPEED", "HIGH")


def test_legacy_review_action_contract_is_explicit_and_stable():
    assert normalize_action("TURN_ON", '{"value": true}') == ("ON", None)
    assert normalize_action("TURN_OFF", '{"value": false}') == ("OFF", None)
    assert normalize_action("SET_POSITION", '{"position": 50}') == ("SET_POSITION", "50")
    assert normalize_action("SET_POSITION", '{"position": "050.0"}') == ("SET_POSITION", "50")
    assert normalize_action("SET_MODE", '{"mode": " Cool "}') == ("SET_MODE", "COOL")
    assert normalize_action("SET_POSITION", '{"position": null}')[1] == "INVALID_PARAMETER"
    assert normalize_action("SET_POSITION", '{}')[1] == "INVALID_PARAMETER"
