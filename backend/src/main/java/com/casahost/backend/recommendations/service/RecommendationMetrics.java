package com.casahost.backend.recommendations.service;

import com.casahost.backend.recommendations.entity.RecommendationFeedbackEventType;
import org.springframework.stereotype.Component;

import java.util.concurrent.atomic.AtomicLong;

/** Small in-process counters; no recommendation data or secrets are logged. */
@Component
public class RecommendationMetrics {
    private final AtomicLong generated = new AtomicLong();
    private final AtomicLong suppressed = new AtomicLong();
    private final AtomicLong accepted = new AtomicLong();
    private final AtomicLong dismissed = new AtomicLong();
    private final AtomicLong gatewayFailures = new AtomicLong();
    private final AtomicLong presented = new AtomicLong();
    private final AtomicLong expired = new AtomicLong();
    private final AtomicLong superseded = new AtomicLong();
    private final AtomicLong feedbackPresented = new AtomicLong();
    private final AtomicLong feedbackAccepted = new AtomicLong();
    private final AtomicLong feedbackDismissed = new AtomicLong();
    private final AtomicLong feedbackExpired = new AtomicLong();
    private final AtomicLong feedbackSuperseded = new AtomicLong();
    private final AtomicLong feedbackUnlabeled = new AtomicLong();

    public void generated() { generated.incrementAndGet(); }
    public void suppressed() { suppressed.incrementAndGet(); }
    public void accepted() { accepted.incrementAndGet(); }
    public void dismissed() { dismissed.incrementAndGet(); }
    public void gatewayFailure() { gatewayFailures.incrementAndGet(); }
    public void presented() { presented.incrementAndGet(); }
    public void expired() { expired.incrementAndGet(); }
    public void superseded() { superseded.incrementAndGet(); }
    public void feedbackEvent(RecommendationFeedbackEventType type) {
        if (type == null) return;
        switch (type) {
            case PRESENTED -> feedbackPresented.incrementAndGet();
            case ACCEPTED -> feedbackAccepted.incrementAndGet();
            case DISMISSED -> feedbackDismissed.incrementAndGet();
            case EXPIRED -> { feedbackExpired.incrementAndGet(); feedbackUnlabeled.incrementAndGet(); }
            case SUPERSEDED -> { feedbackSuperseded.incrementAndGet(); feedbackUnlabeled.incrementAndGet(); }
            case IGNORED -> feedbackUnlabeled.incrementAndGet();
        }
    }

    public long generatedCount() { return generated.get(); }
    public long suppressedCount() { return suppressed.get(); }
    public long acceptedCount() { return accepted.get(); }
    public long dismissedCount() { return dismissed.get(); }
    public long gatewayFailureCount() { return gatewayFailures.get(); }
    public long presentedCount() { return presented.get(); }
    public long expiredCount() { return expired.get(); }
    public long supersededCount() { return superseded.get(); }
    public long feedbackPresentedCount() { return feedbackPresented.get(); }
    public long feedbackAcceptedCount() { return feedbackAccepted.get(); }
    public long feedbackDismissedCount() { return feedbackDismissed.get(); }
    public long feedbackExpiredCount() { return feedbackExpired.get(); }
    public long feedbackSupersededCount() { return feedbackSuperseded.get(); }
    public long feedbackUnlabeledCount() { return feedbackUnlabeled.get(); }
}
