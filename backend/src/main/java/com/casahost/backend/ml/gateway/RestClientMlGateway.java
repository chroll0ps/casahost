package com.casahost.backend.ml.gateway;

import com.casahost.backend.ml.gateway.MlContracts.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

@Service
public class RestClientMlGateway implements MlGateway {
    private final RestClient restClient;
    private final MlGatewayProperties properties;
    private final MlGatewayMetrics metrics;
    private final AtomicInteger consecutiveFailures = new AtomicInteger();
    private volatile Instant circuitOpenUntil;

    public RestClientMlGateway(RestClient mlRestClient, MlGatewayProperties properties, MlGatewayMetrics metrics) {
        this.restClient = mlRestClient;
        this.properties = properties;
        this.metrics = metrics;
    }

    @Override
    public NextActionPredictionResponse predictNextAction(String propertyIdPseudo, NextActionRequest request, String correlationId) {
        return execute("predict", () -> post("/internal/v1/properties/" + safePath(propertyIdPseudo) + "/predictions/next-action", request, correlationId, NextActionPredictionResponse.class));
    }

    @Override
    public ScheduleOpportunityResponse getScheduleOpportunity(String propertyIdPseudo, ScheduleOpportunityRequest request, String correlationId) {
        return execute("recommendation", () -> post("/internal/v1/properties/" + safePath(propertyIdPseudo) + "/recommendations/schedule-opportunity", request, correlationId, ScheduleOpportunityResponse.class));
    }

    @Override
    public PersonalizedDecisionResponse evaluatePersonalizedDecision(String propertyIdPseudo, PersonalizedDecisionRequest request, String correlationId) {
        return execute("decision", () -> post("/internal/v1/properties/" + safePath(propertyIdPseudo) + "/decisions/personalized", request, correlationId, PersonalizedDecisionResponse.class));
    }

    @Override
    public ModelStatusResponse getModelStatus(String propertyIdPseudo, String correlationId) {
        return execute("status", () -> get("/internal/v1/properties/" + safePath(propertyIdPseudo) + "/models/status", correlationId, ModelStatusResponse.class));
    }

    @Override
    public SemanticPlanResponse planAssistant(String propertyIdPseudo, SemanticPlanRequest request, String correlationId) {
        return execute("assistant_semantic_plan", () -> post(
                "/internal/v1/properties/" + safePath(propertyIdPseudo) + "/assistant/semantic-plan",
                request, correlationId, SemanticPlanResponse.class));
    }

    private <T> T execute(String operation, Supplier<T> call) {
        ensureConfigured();
        if (isCircuitOpen()) {
            metrics.circuitOpen();
            metrics.outcome(MlGatewayMetrics.Outcome.CIRCUIT_OPEN);
            throw new MlGatewayException(MlGatewayException.Kind.UNAVAILABLE, "ML service circuit is open");
        }
        int attempts = Math.max(0, Math.min(properties.getMaxRetries(), 2)) + 1;
        MlGatewayException last = null;
        for (int attempt = 1; attempt <= attempts; attempt++) {
            long started = System.nanoTime();
            metrics.getRequests().incrementAndGet();
            try {
                T result = call.get();
                metrics.outcome(classifyOutcome(result));
                recordSuccess(System.nanoTime() - started);
                return result;
            } catch (MlGatewayException ex) {
                last = ex;
                metrics.getErrors().incrementAndGet();
                if (ex.getKind() == MlGatewayException.Kind.TIMEOUT) {
                    metrics.timeout();
                    metrics.outcome(MlGatewayMetrics.Outcome.TIMEOUT);
                } else if (ex.getKind() == MlGatewayException.Kind.REMOTE_FAILURE) {
                    metrics.outcome(MlGatewayMetrics.Outcome.FIVE_XX);
                }
                if (isRetryable(ex)) recordFailure();
                if (!isRetryable(ex) || attempt == attempts) throw ex;
                metrics.retry();
                backoff(attempt);
            }
        }
        throw last == null ? new MlGatewayException(MlGatewayException.Kind.UNAVAILABLE, "ML service unavailable") : last;
    }

    private MlGatewayMetrics.Outcome classifyOutcome(Object result) {
        if (result instanceof MlContracts.NextActionPredictionResponse response) {
            return classifyStatus(response.predictionDecision());
        }
        if (result instanceof MlContracts.ScheduleOpportunityResponse response) {
            return classifyStatus(response.status());
        }
        if (result instanceof MlContracts.PersonalizedDecisionResponse response
                && response.result() != null) {
            return classifyStatus(response.result().decision());
        }
        return MlGatewayMetrics.Outcome.SUCCESS;
    }

    private MlGatewayMetrics.Outcome classifyStatus(String status) {
        if (status == null || status.isBlank()) return MlGatewayMetrics.Outcome.SUCCESS;
        String normalized = status.trim().toUpperCase(java.util.Locale.ROOT);
        if (normalized.contains("DATA_NOT_READY")) return MlGatewayMetrics.Outcome.DATA_NOT_READY;
        if (normalized.contains("ABSTAIN")) return MlGatewayMetrics.Outcome.ABSTAIN;
        return MlGatewayMetrics.Outcome.SUCCESS;
    }

    private <T> T post(String path, Object body, String correlationId, Class<T> type) {
        try {
            return restClient.post().uri(path).headers(headers -> applyHeaders(headers, correlationId))
                    .body(body).retrieve().body(type);
        } catch (RestClientResponseException ex) {
            throw classify(ex);
        } catch (ResourceAccessException ex) {
            MlGatewayException.Kind kind = ex.getCause() instanceof java.net.SocketTimeoutException
                    ? MlGatewayException.Kind.TIMEOUT : MlGatewayException.Kind.UNAVAILABLE;
            throw new MlGatewayException(kind, kind == MlGatewayException.Kind.TIMEOUT
                    ? "ML service request timed out" : "ML service is unavailable", null, ex);
        } catch (RuntimeException ex) {
            throw new MlGatewayException(MlGatewayException.Kind.INVALID_RESPONSE, "ML service response was invalid", null, ex);
        }
    }

    private <T> T get(String path, String correlationId, Class<T> type) {
        try {
            return restClient.get().uri(path).headers(headers -> applyHeaders(headers, correlationId))
                    .retrieve().body(type);
        } catch (RestClientResponseException ex) {
            throw classify(ex);
        } catch (ResourceAccessException ex) {
            MlGatewayException.Kind kind = ex.getCause() instanceof java.net.SocketTimeoutException
                    ? MlGatewayException.Kind.TIMEOUT : MlGatewayException.Kind.UNAVAILABLE;
            throw new MlGatewayException(kind, kind == MlGatewayException.Kind.TIMEOUT
                    ? "ML service request timed out" : "ML service is unavailable", null, ex);
        } catch (RuntimeException ex) {
            throw new MlGatewayException(MlGatewayException.Kind.INVALID_RESPONSE, "ML service response was invalid", null, ex);
        }
    }

    private void applyHeaders(org.springframework.http.HttpHeaders headers, String correlationId) {
        if (properties.getServiceToken() != null && !properties.getServiceToken().isBlank()) {
            headers.setBearerAuth(properties.getServiceToken());
        }
        if (correlationId != null && !correlationId.isBlank()) headers.set("X-Correlation-ID", correlationId);
        ServletRequestAttributes attributes = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attributes != null) {
            String traceparent = attributes.getRequest().getHeader("traceparent");
            if (traceparent != null && traceparent.matches("^00-[0-9a-fA-F]{32}-[0-9a-fA-F]{16}-[01]$")) {
                headers.set("traceparent", traceparent);
            }
        }
        headers.set("Accept", "application/json");
        headers.set("Content-Type", "application/json");
    }

    private MlGatewayException classify(RestClientResponseException ex) {
        int status = ex.getStatusCode().value();
        if (status == 401 || status == 403) return new MlGatewayException(MlGatewayException.Kind.AUTHENTICATION, "ML service authentication failed", safeRemoteCode(ex), ex);
        if (status >= 500) return new MlGatewayException(MlGatewayException.Kind.REMOTE_FAILURE, "ML service failed", safeRemoteCode(ex), ex);
        return new MlGatewayException(MlGatewayException.Kind.INVALID_RESPONSE, "ML service rejected the contract", safeRemoteCode(ex), ex);
    }

    private String safeRemoteCode(RestClientResponseException ex) {
        String text = ex.getResponseBodyAsString();
        if (text == null || text.isBlank()) return "HTTP_" + ex.getStatusCode().value();
        int index = text.indexOf("\"code\"");
        return index >= 0 ? "REMOTE_ERROR" : "HTTP_" + ex.getStatusCode().value();
    }

    private boolean isRetryable(MlGatewayException ex) {
        return ex.getKind() == MlGatewayException.Kind.TIMEOUT || ex.getKind() == MlGatewayException.Kind.UNAVAILABLE
                || ex.getKind() == MlGatewayException.Kind.REMOTE_FAILURE;
    }

    private void backoff(int attempt) {
        try { Thread.sleep(Math.min(100L * attempt, 250L)); }
        catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
    }

    private void ensureConfigured() {
        if (!properties.isEnabled() || properties.getBaseUrl() == null || properties.getBaseUrl().isBlank()
                || properties.getServiceToken() == null || properties.getServiceToken().isBlank()) {
            throw new MlGatewayException(MlGatewayException.Kind.NOT_CONFIGURED, "ML gateway is not configured");
        }
    }

    private boolean isCircuitOpen() {
        Instant until = circuitOpenUntil;
        return until != null && Instant.now().isBefore(until);
    }

    private void recordSuccess(long nanos) {
        consecutiveFailures.set(0);
        circuitOpenUntil = null;
        metrics.getLatencyNanos().addAndGet(nanos);
        metrics.getNormalStates().incrementAndGet();
    }

    private void recordFailure() {
        int failures = consecutiveFailures.incrementAndGet();
        if (failures >= Math.max(1, properties.getCircuitFailureThreshold())) {
            circuitOpenUntil = Instant.now().plus(properties.getCircuitOpenDuration());
        }
    }

    private String safePath(String propertyIdPseudo) {
        if (propertyIdPseudo == null || !propertyIdPseudo.matches("[A-Za-z0-9_.:-]{1,160}")) {
            throw new MlGatewayException(MlGatewayException.Kind.INVALID_RESPONSE, "ML property scope is invalid");
        }
        return propertyIdPseudo;
    }
}
