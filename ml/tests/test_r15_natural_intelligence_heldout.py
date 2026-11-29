"""TEST_ONLY held-out corpus integrity checks for the active semantic gate."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path


CORPUS = Path(__file__).parents[1] / "evaluation" / "r15_natural_intelligence_heldout.jsonl"


def test_heldout_corpus_has_required_language_distribution_and_size() -> None:
    rows = [json.loads(line) for line in CORPUS.read_text(encoding="utf-8").splitlines() if line.strip()]
    counts = Counter(row["language"] for row in rows)
    assert len(rows) >= 160
    assert counts["ENGLISH"] >= 20
    assert counts["FRENCH"] >= 20
    assert counts["ARABIC"] >= 20
    assert counts["DARIJA_ARABIC"] >= 30
    assert counts["DARIJA_LATIN"] >= 40
    assert counts["DARIJA_MIXED_FRENCH"] >= 30
    assert len({row["case_id"] for row in rows}) == len(rows)


def test_heldout_cases_are_data_only_and_bounded() -> None:
    rows = [json.loads(line) for line in CORPUS.read_text(encoding="utf-8").splitlines() if line.strip()]
    for row in rows:
        assert set(row) == {"case_id", "language", "text", "expected_intent", "expected_response_language"}
        assert 1 <= len(row["text"]) <= 400
        assert row["expected_response_language"] == row["language"]
