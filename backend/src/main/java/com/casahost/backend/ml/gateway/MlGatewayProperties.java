package com.casahost.backend.ml.gateway;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@Getter
@Setter
@ConfigurationProperties(prefix = "casahost.ml.gateway")
public class MlGatewayProperties {
    private boolean enabled = false;
    private String baseUrl = "";
    private String serviceToken = "";
    private Duration connectTimeout = Duration.ofSeconds(2);
    private Duration readTimeout = Duration.ofSeconds(5);
    private int maxRetries = 1;
    private int circuitFailureThreshold = 3;
    private Duration circuitOpenDuration = Duration.ofSeconds(30);
}
