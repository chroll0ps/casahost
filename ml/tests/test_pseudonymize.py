from casahost_ml.extraction.pseudonymize import pseudonym


def test_pseudonyms_are_deterministic_and_namespaced():
    assert pseudonym("device", 7) == pseudonym("device", 7)
    assert pseudonym("device", 7) != pseudonym("property", 7)
    assert pseudonym("device", 7, "secret") == pseudonym("device", 7, "secret")
    assert pseudonym("device", 7, "secret") != pseudonym("device", 7, "other")
