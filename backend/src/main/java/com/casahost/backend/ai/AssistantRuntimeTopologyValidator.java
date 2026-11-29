package com.casahost.backend.ai;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;

/** Makes the supported limiter topology explicit instead of silently claiming distributed quotas. */
@Component
public class AssistantRuntimeTopologyValidator {
    @Value("${casahost.assistant.deployment-topology:SINGLE_ACTIVE_INSTANCE}")
    private String topology;

    @PostConstruct
    void validate() {
        if (!"SINGLE_ACTIVE_INSTANCE".equalsIgnoreCase(topology) && !"MULTI_INSTANCE".equalsIgnoreCase(topology)) {
            throw new IllegalStateException("Unsupported assistant deployment topology");
        }
        if ("MULTI_INSTANCE".equalsIgnoreCase(topology)) {
            throw new IllegalStateException("MULTI_INSTANCE requires a shared assistant rate limiter; keep SINGLE_ACTIVE_INSTANCE until configured");
        }
    }
}
