from casahost_ml.evaluation.review import CandidateReview


def test_candidate_review_has_no_identity_fields():
    review = CandidateReview(candidate_key="candidate", validation_mode="PRODUCTION")
    assert "owner" not in review.model_dump()
    assert review.human_correctness == "PENDING"
