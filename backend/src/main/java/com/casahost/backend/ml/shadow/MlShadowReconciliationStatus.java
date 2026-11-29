package com.casahost.backend.ml.shadow;

public enum MlShadowReconciliationStatus {
    UNRESOLVED,
    MATCHED,
    MISMATCHED,
    ABSTAINED,
    NO_OUTCOME_WITHIN_WINDOW,
    UNSUPPORTED_ACTUAL,
    EXPIRED_UNRESOLVED,
    INFERENCE_ERROR
}
