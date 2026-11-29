package com.casahost.backend.ml.shadow;

import org.springframework.stereotype.Component;
import java.util.concurrent.atomic.AtomicLong;

@Component
public final class MlShadowMetrics {
    private final AtomicLong predictions = new AtomicLong();
    private final AtomicLong abstentions = new AtomicLong();
    private final AtomicLong reconciliations = new AtomicLong();
    private final AtomicLong matches = new AtomicLong();
    private final AtomicLong mismatches = new AtomicLong();
    private final AtomicLong falseConfident = new AtomicLong();
    private final AtomicLong unresolved = new AtomicLong();
    private final AtomicLong inferenceErrors = new AtomicLong();
    private final AtomicLong resolvedObservations = new AtomicLong();
    private volatile String qualificationStatus = "COLLECTING";
    private volatile String evidenceStatus = "INSUFFICIENT_DATA";

    public void prediction() { predictions.incrementAndGet(); }
    public void abstention() { abstentions.incrementAndGet(); }
    public void reconciliation() { reconciliations.incrementAndGet(); }
    public void match() { matches.incrementAndGet(); }
    public void mismatch(boolean confident) { mismatches.incrementAndGet(); if (confident) falseConfident.incrementAndGet(); }
    public void markUnresolved() { unresolved.incrementAndGet(); }
    public void inferenceError() { inferenceErrors.incrementAndGet(); }
    public void recordReport(MlShadowReport report, long minimumResolvedObservations) {
        if (report == null) return;
        resolvedObservations.set(report.resolvedCount());
        qualificationStatus = safeStatus(report.qualificationStatus());
        evidenceStatus = report.resolvedCount() >= Math.max(1L, minimumResolvedObservations)
                ? "SUFFICIENT_DATA" : "INSUFFICIENT_DATA";
    }

    public long predictions() { return predictions.get(); }
    public long abstentions() { return abstentions.get(); }
    public long reconciliations() { return reconciliations.get(); }
    public long matches() { return matches.get(); }
    public long mismatches() { return mismatches.get(); }
    public long falseConfident() { return falseConfident.get(); }
    public long unresolved() { return unresolved.get(); }
    public long inferenceErrors() { return inferenceErrors.get(); }
    public long resolvedObservations() { return resolvedObservations.get(); }
    public String qualificationStatus() { return qualificationStatus; }
    public String evidenceStatus() { return evidenceStatus; }

    private String safeStatus(String status) {
        return switch (status == null ? "COLLECTING" : status) {
            case "COLLECTING", "QUALIFIED", "FAILED_QUALIFICATION" -> status;
            default -> "COLLECTING";
        };
    }
}
