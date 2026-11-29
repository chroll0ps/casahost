package com.casahost.backend.ai;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Configuration for the private Python-to-Spring assistant boundary. */
@Component
public class AssistantToolSecurityProperties {
    @Value("${casahost.ai.service-token:}")
    private String serviceToken;

    @Value("${casahost.ai.context-ttl-seconds:300}")
    private long contextTtlSeconds;

    public String serviceToken() { return serviceToken; }
    public long contextTtlSeconds() { return Math.max(30, Math.min(contextTtlSeconds, 3600)); }
}
