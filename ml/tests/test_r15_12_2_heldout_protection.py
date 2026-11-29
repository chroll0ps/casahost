import json
from pathlib import Path


def test_heldout_utterances_are_not_exact_examples_in_production_routing_or_prompts():
    ml_root = Path(__file__).resolve().parents[1]
    repo_root = ml_root.parent
    corpus_path = ml_root / "evaluation" / "r15_natural_intelligence_heldout.jsonl"
    cases = [json.loads(line) for line in corpus_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    production_roots = (
        ml_root / "src" / "casahost_ml" / "generative",
        repo_root / "backend" / "src" / "main" / "java" / "com" / "casahost" / "backend" / "ai",
    )
    source_files = [
        path
        for root in production_roots
        for path in root.rglob("*")
        if path.is_file() and path.suffix in {".py", ".java"}
    ]
    normalized_source = {
        path: " ".join(path.read_text(encoding="utf-8").casefold().split())
        for path in source_files
    }
    contaminated_files = set()
    for case in cases:
        utterance = " ".join(case["text"].casefold().split())
        for path, source in normalized_source.items():
            if utterance and utterance in source:
                contaminated_files.add(path.relative_to(repo_root).as_posix())

    assert not contaminated_files, "Exact held-out utterance contamination in production files: " + ", ".join(sorted(contaminated_files))
