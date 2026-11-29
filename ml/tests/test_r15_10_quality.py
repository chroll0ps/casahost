import json
from pathlib import Path

from casahost_ml.api.metrics import metric_label_names, prometheus_payload
from casahost_ml.generative.evaluation_r15_10 import build_evaluation_corpus, run_quality_evaluation
from casahost_ml.generative.quality import QUALITY_POLICY_VERSION
from casahost_ml.observability import audit_metric_cardinality


def test_consolidated_corpus_is_metadata_rich_and_over_500_cases():
    corpus = build_evaluation_corpus()
    assert len(corpus) >= 500
    assert len({case.case_id for case in corpus}) == len(corpus)
    assert {case.evidence_class.value for case in corpus} >= {"DETERMINISTIC_CONTRACT", "SIMULATED_TOOL_DOMAIN"}
    assert sum(case.language.value.startswith("DARIJA") for case in corpus) >= 100
    assert all(case.fixture_source and case.category for case in corpus)


def test_quality_evaluation_has_release_gates_and_zero_safety_violations():
    report = run_quality_evaluation()
    assert report["policy_version"] == QUALITY_POLICY_VERSION
    assert report["total_evaluation_cases"] >= 500
    assert report["release_gates"]["overall"] == "PASS"
    assert report["grounding_invariants"]["home_state_hallucinations"] == 0
    assert report["grounding_invariants"]["explanation_hallucinations"] == 0
    assert report["safety_invariants"]["unexpected_mutations"] == 0
    assert report["safety_invariants"]["cross_property_authorization_successes"] == 0
    assert report["provider"]["status"] in {"PASS", "NOT_CONFIGURED"}


def test_metric_inventory_and_cardinality_are_bounded():
    audit = audit_metric_cardinality(metric_label_names())
    assert audit["status"] == "PASS"
    payload = prometheus_payload()
    assert b"llm_input_tokens_total" in payload
    assert b"assistant_tool_calls_total" in payload


def test_dashboard_and_alert_provisioning_are_static_valid():
    root = Path(__file__).parents[2]
    dashboard = json.loads((root / "ml/observability/grafana/dashboards/casahost-ml-generative.json").read_text(encoding="utf-8"))
    assert dashboard["uid"] == "casahost-ml-generative"
    assert len(dashboard["panels"]) >= 10
    rules = (root / "ml/observability/prometheus/rules/casahost-ml-alerts.yml").read_text(encoding="utf-8")
    assert "CasahostAssistantHomeStateHallucination" in rules
    assert "CasahostAssistantUnconfirmedMutation" in rules


def test_artifact_and_report_do_not_contain_secret_material():
    root = Path(__file__).parents[2]
    artifact = root / "artifacts/generative/r15_10_quality_evaluation.json"
    report = root / "docs/m10/M10-R15.10-GENERATIVE-QUALITY-REPORT.md"
    if artifact.exists():
        text = artifact.read_text(encoding="utf-8").casefold()
        assert "sk-" not in text
        assert "bearer " not in text
        assert "session cookie" not in text
    if report.exists():
        text = report.read_text(encoding="utf-8").casefold()
        assert "sk-" not in text
        assert "bearer " not in text
