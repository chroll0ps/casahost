package com.casahost.backend.recommendations.controller;

import com.casahost.backend.recommendations.service.RecommendationMetrics;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Internal aggregate recommendation/feedback exposition for Prometheus. */
@RestController
@RequestMapping("/api/internal/ml/recommendations/metrics")
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN','METRICS_SERVICE')")
@RequiredArgsConstructor
public class RecommendationPrometheusController {
    private final RecommendationMetrics metrics;

    @GetMapping(produces = "text/plain; version=0.0.4")
    public ResponseEntity<String> metrics() {
        String payload = "# TYPE recommendations_generated_total counter\n"
                + "recommendations_generated_total " + metrics.generatedCount() + "\n"
                + "# TYPE recommendations_presented_total counter\n"
                + "recommendations_presented_total " + metrics.presentedCount() + "\n"
                + "# TYPE recommendations_accepted_total counter\n"
                + "recommendations_accepted_total " + metrics.acceptedCount() + "\n"
                + "# TYPE recommendations_dismissed_total counter\n"
                + "recommendations_dismissed_total " + metrics.dismissedCount() + "\n"
                + "# TYPE recommendations_expired_total counter\n"
                + "recommendations_expired_total " + metrics.expiredCount() + "\n"
                + "# TYPE recommendations_superseded_total counter\n"
                + "recommendations_superseded_total " + metrics.supersededCount() + "\n"
                + "# TYPE recommendations_suppressed_total counter\n"
                + "recommendations_suppressed_total " + metrics.suppressedCount() + "\n"
                + "# TYPE recommendations_gateway_failures_total counter\n"
                + "recommendations_gateway_failures_total " + metrics.gatewayFailureCount() + "\n"
                + "# TYPE feedback_presented_total counter\n"
                + "feedback_presented_total " + metrics.feedbackPresentedCount() + "\n"
                + "# TYPE feedback_accepted_total counter\n"
                + "feedback_accepted_total " + metrics.feedbackAcceptedCount() + "\n"
                + "# TYPE feedback_dismissed_total counter\n"
                + "feedback_dismissed_total " + metrics.feedbackDismissedCount() + "\n"
                + "# TYPE feedback_expired_total counter\n"
                + "feedback_expired_total " + metrics.feedbackExpiredCount() + "\n"
                + "# TYPE feedback_superseded_total counter\n"
                + "feedback_superseded_total " + metrics.feedbackSupersededCount() + "\n"
                + "# TYPE feedback_unlabeled_total counter\n"
                + "feedback_unlabeled_total " + metrics.feedbackUnlabeledCount() + "\n"
                + "# TYPE feedback_positive_labels_total counter\n"
                + "feedback_positive_labels_total " + metrics.feedbackAcceptedCount() + "\n"
                + "# TYPE feedback_negative_labels_total counter\n"
                + "feedback_negative_labels_total " + metrics.feedbackDismissedCount() + "\n";
        return ResponseEntity.ok().body(payload);
    }
}
