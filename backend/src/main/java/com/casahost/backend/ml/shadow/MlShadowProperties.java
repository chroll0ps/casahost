package com.casahost.backend.ml.shadow;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@Getter
@Setter
@ConfigurationProperties(prefix = "casahost.ml.shadow")
public class MlShadowProperties {
    private boolean enabled = false;
    private double confidenceThreshold = 0.85d;
    private Duration reconciliationWindow = Duration.ofHours(24);
    private String qualificationPolicyVersion = "next_action_shadow_qualification_policy_v1";
    private int minimumResolvedObservations = 50;
    private int minimumPredictionCount = 20;
    private int minimumSupportedOutcomes = 20;
    private double minimumSelectivePrecision = 0.75d;
    private double maximumFalseConfidentRate = 0.10d;
}
