package com.casahost.backend.ai;

import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.SemanticPlanRequest;
import com.casahost.backend.ml.gateway.MlContracts.SemanticPlanResponse;
import com.casahost.backend.ml.gateway.MlGateway;
import com.casahost.backend.ml.gateway.MlGatewayException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Spring-owned boundary for provider-neutral language interpretation.
 *
 * The returned intent is advisory only.  Owner authorization, resource
 * resolution, risk classification and execution remain in Spring services.
 */
@Service
public class AssistantSemanticPlanningGateway {
    private final MlGateway gateway;
    private final boolean enabled;

    public AssistantSemanticPlanningGateway(
            MlGateway gateway,
            @Value("${casahost.ai.semantic.enabled:false}") boolean enabled) {
        this.gateway = gateway;
        this.enabled = enabled;
    }

    public PlanResult plan(
            AssistantToolContextService.ContextRecord context,
            UUID conversationId,
            String text,
            String language,
            List<String> referents) {
        return plan(context, conversationId, text, language, Map.of(), referents);
    }

    public PlanResult plan(
            AssistantToolContextService.ContextRecord context,
            UUID conversationId,
            String text,
            String language,
            Map<String, String> structuredContext,
            List<String> referents) {
        if (!enabled) return PlanResult.disabled();
        try {
            Map<String, String> boundedContext = new java.util.LinkedHashMap<>();
            boundedContext.put("property_scope", String.valueOf(context.propertyId()));
            if (structuredContext != null) {
                structuredContext.entrySet().stream().limit(20).forEach(entry -> {
                    if (entry.getKey() != null && entry.getValue() != null) {
                        boundedContext.put(entry.getKey().substring(0, Math.min(80, entry.getKey().length())), entry.getValue().substring(0, Math.min(240, entry.getValue().length())));
                    }
                });
            }
            SemanticPlanResponse response = gateway.planAssistant(
                    String.valueOf(context.propertyId()),
                    new SemanticPlanRequest(
                            text,
                            conversationId == null ? null : conversationId.toString(),
                            language == null ? "UNKNOWN" : language,
                            Map.copyOf(boundedContext),
                            referents == null ? List.of() : referents.stream().limit(20).toList()),
                    context.contextId().toString());
            return PlanResult.available(response);
        } catch (MlGatewayException exception) {
            return PlanResult.unavailable(exception.getKind().name());
        }
    }

    public record PlanResult(boolean enabled, boolean available, SemanticPlanResponse response, String errorCode) {
        static PlanResult disabled() { return new PlanResult(false, false, null, "DISABLED"); }
        static PlanResult available(SemanticPlanResponse response) { return new PlanResult(true, response != null && response.intent() != null, response, response == null ? "INVALID_RESPONSE" : response.safeErrorCode()); }
        static PlanResult unavailable(String code) { return new PlanResult(true, false, null, code); }

        public AssistantIntent intent() { return response == null ? null : response.intent(); }
    }
}
