package com.casahost.backend.ml.shadow;

import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Protected aggregate shadow metrics; no property or recommendation IDs are labels. */
@RestController
@RequestMapping("/api/internal/ml/shadow/metrics")
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN','METRICS_SERVICE')")
@RequiredArgsConstructor
public class MlShadowPrometheusController {
    private final MlShadowMetrics metrics;

    @GetMapping(produces = "text/plain; version=0.0.4")
    public ResponseEntity<String> metrics() {
        String payload = "# TYPE ml_shadow_predictions_total counter\n"
                + "ml_shadow_predictions_total " + metrics.predictions() + "\n"
                + "# TYPE ml_shadow_abstentions_total counter\n"
                + "ml_shadow_abstentions_total " + metrics.abstentions() + "\n"
                + "# TYPE ml_shadow_reconciliations_total counter\n"
                + "ml_shadow_reconciliations_total " + metrics.reconciliations() + "\n"
                + "# TYPE ml_shadow_matches_total counter\n"
                + "ml_shadow_matches_total " + metrics.matches() + "\n"
                + "# TYPE ml_shadow_mismatches_total counter\n"
                + "ml_shadow_mismatches_total " + metrics.mismatches() + "\n"
                + "# TYPE ml_shadow_false_confident_total counter\n"
                + "ml_shadow_false_confident_total " + metrics.falseConfident() + "\n"
                + "# TYPE ml_shadow_unresolved_total counter\n"
                + "ml_shadow_unresolved_total " + metrics.unresolved() + "\n"
                + "# TYPE ml_shadow_inference_errors_total counter\n"
                + "ml_shadow_inference_errors_total " + metrics.inferenceErrors() + "\n"
                + "# TYPE ml_shadow_resolved_observations gauge\n"
                + "ml_shadow_resolved_observations " + metrics.resolvedObservations() + "\n"
                + "# TYPE ml_shadow_qualification_status gauge\n"
                + "ml_shadow_qualification_status{status=\"COLLECTING\"} " + gauge(metrics.qualificationStatus(), "COLLECTING") + "\n"
                + "ml_shadow_qualification_status{status=\"QUALIFIED\"} " + gauge(metrics.qualificationStatus(), "QUALIFIED") + "\n"
                + "ml_shadow_qualification_status{status=\"FAILED_QUALIFICATION\"} " + gauge(metrics.qualificationStatus(), "FAILED_QUALIFICATION") + "\n"
                + "# TYPE ml_shadow_evidence_gate gauge\n"
                + "ml_shadow_evidence_gate{status=\"INSUFFICIENT_DATA\"} " + gauge(metrics.evidenceStatus(), "INSUFFICIENT_DATA") + "\n"
                + "ml_shadow_evidence_gate{status=\"SUFFICIENT_DATA\"} " + gauge(metrics.evidenceStatus(), "SUFFICIENT_DATA") + "\n";
        return ResponseEntity.ok().body(payload);
    }

    private int gauge(String actual, String expected) { return expected.equals(actual) ? 1 : 0; }
}
