package com.casahost.backend.ml.shadow;

import java.util.Map;

public record MlShadowReport(
        Long propertyId,
        Long assignmentId,
        String modelVersion,
        String qualificationPolicyVersion,
        String qualificationStatus,
        long observationCount,
        long resolvedCount,
        long unresolvedCount,
        long predictionCount,
        long abstentionCount,
        long supportedGroundTruthCount,
        long unsupportedGroundTruthCount,
        long top1Correct,
        double predictionCoverage,
        double abstentionRate,
        Double selectivePrecision,
        long falseConfidentPredictions,
        Double falseConfidentRate,
        Double timingMaeMinutes,
        Double timingMedianAbsoluteErrorMinutes,
        Double timingP90AbsoluteErrorMinutes,
        MlShadowDriftStatus driftStatus,
        Map<String, MlShadowConfidenceBand> confidenceBands) {
}
