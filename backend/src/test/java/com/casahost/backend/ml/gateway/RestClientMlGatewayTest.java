package com.casahost.backend.ml.gateway;

import com.casahost.backend.ai.AssistantStructuredContext;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class RestClientMlGatewayTest {
    @Test
    void sendsInternalBearerCredentialAndCorrelationWithoutExposingItInTheContract() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        RestClientMlGateway gateway = new RestClientMlGateway(
                builder.baseUrl("http://ml.internal").build(), configured("secret-token"), new MlGatewayMetrics());
        server.expect(requestTo("http://ml.internal/internal/v1/properties/pro_scope/models/status"))
                .andExpect(header("Authorization", "Bearer secret-token"))
                .andExpect(header("X-Correlation-ID", "corr-1"))
                .andRespond(withSuccess("{\"property_id_pseudo\":\"pro_scope\",\"components\":[]}", MediaType.APPLICATION_JSON));

        MlContracts.ModelStatusResponse response = gateway.getModelStatus("pro_scope", "corr-1");

        assertEquals("pro_scope", response.propertyIdPseudo());
        server.verify();
    }

    @Test
    void failsClosedWhenInternalCredentialIsMissing() {
        MlGatewayProperties properties = configured("");
        RestClientMlGateway gateway = new RestClientMlGateway(RestClient.builder().build(), properties, new MlGatewayMetrics());
        MlGatewayException error = assertThrows(MlGatewayException.class,
                () -> gateway.getModelStatus("pro_scope", "corr-1"));
        assertEquals(MlGatewayException.Kind.NOT_CONFIGURED, error.getKind());
    }

    @Test
    void preservesTypedContextReferenceAndOperationAcrossSemanticPlanContract() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        RestClientMlGateway gateway = new RestClientMlGateway(
                builder.baseUrl("http://ml.internal").build(), configured("secret-token"), new MlGatewayMetrics());
        server.expect(requestTo("http://ml.internal/internal/v1/properties/5/assistant/semantic-plan"))
                .andExpect(header("Authorization", "Bearer secret-token"))
                .andRespond(withSuccess("""
                        {
                          "schema_version":"assistant-semantic-plan-v1",
                          "property_reference":"5",
                          "status":"LLM_AVAILABLE",
                          "context_resolution":"FIRST_PASS_RESOLVED",
                          "intent":{
                            "intent":"DEVICE_ACTION_REQUEST",
                            "language":"ENGLISH",
                            "response_language":"ENGLISH",
                            "device_reference":"E2E AC A",
                            "requested_action":"TURN_ON",
                            "needs_clarification":false,
                            "confirmation_state":"CONFIRMATION_REQUIRED",
                            "execution_allowed":false,
                            "context_reference":{"kind":"LAST_RESOLVED_RESOURCE","reference":"E2E AC A"},
                            "context_directive":{"reuse_previous_operation":true,"reuse_previous_capability":true,"target_replacement":false}
                          },
                          "provider":"hosted_openai_compatible",
                          "model":"qwen/qwen3.8-27b"
                        }
                        """, MediaType.APPLICATION_JSON));

        MlContracts.SemanticPlanResponse response = gateway.planAssistant("5",
                new MlContracts.SemanticPlanRequest("Turn it on", "conversation-1", "ENGLISH",
                        Map.of("last_device_reference", "E2E AC A"), List.of("device:E2E AC A")), "corr-1");

        assertEquals("FIRST_PASS_RESOLVED", response.contextResolution());
        assertEquals("LAST_RESOLVED_RESOURCE", response.intent().contextReference().kind());
        assertEquals("E2E AC A", response.intent().contextReference().reference());
        assertEquals("TURN_ON", response.intent().requestedAction());
        assertTrue(response.intent().contextDirective().reusePreviousOperation());
        server.verify();
    }

    @Test
    void preservesSanitizedProviderSchemaDiagnosticsForE2eEvidenceOnly() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        RestClientMlGateway gateway = new RestClientMlGateway(
                builder.baseUrl("http://ml.internal").build(), configured("secret-token"), new MlGatewayMetrics());
        server.expect(requestTo("http://ml.internal/internal/v1/properties/5/assistant/semantic-plan"))
                .andRespond(withSuccess("""
                        {
                          "schema_version":"assistant-semantic-plan-v1",
                          "property_reference":"5",
                          "status":"LLM_INVALID_RESPONSE",
                          "safe_error_code":"SCHEMA_VALIDATION_FAILED",
                          "safe_validation_diagnostics":[{
                            "category":"INVALID_ENUM",
                            "json_path":"#/intent",
                            "schema_path":"#/properties/intent",
                            "expected_contract":"enum",
                            "actual_type":"string",
                            "invalid_enum_field":"intent",
                            "provider_outcome":"PROVIDER_SCHEMA_FAILURE"
                          }],
                          "provider":"hosted_openai_compatible",
                          "model":"qwen/qwen3.8-27b"
                        }
                        """, MediaType.APPLICATION_JSON));

        MlContracts.SemanticPlanResponse response = gateway.planAssistant("5",
                new MlContracts.SemanticPlanRequest("read-only fixture", "conversation-1", "ENGLISH", Map.of(), List.of()), "corr-1");

        assertEquals("SCHEMA_VALIDATION_FAILED", response.safeErrorCode());
        assertEquals(1, response.safeValidationDiagnostics().size());
        assertEquals("INVALID_ENUM", response.safeValidationDiagnostics().get(0).category());
        assertEquals("#/intent", response.safeValidationDiagnostics().get(0).jsonPath());
        server.verify();
    }

    @Test
    void preservesOrdinalSemanticPlanAndBoundaryDiagnosticsAcrossJsonDeserialization() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        RestClientMlGateway gateway = new RestClientMlGateway(
                builder.baseUrl("http://ml.internal").build(), configured("secret-token"), new MlGatewayMetrics());
        server.expect(requestTo("http://ml.internal/internal/v1/properties/5/assistant/semantic-plan"))
                .andRespond(withSuccess("""
                        {
                          "schema_version":"assistant_semantic_plan_v1",
                          "property_reference":"5",
                          "status":"LLM_AVAILABLE",
                          "context_resolution":"FIRST_PASS_RESOLVED",
                          "intent":{
                            "intent":"DEVICE_ACTION_REQUEST",
                            "language":"FRENCH",
                            "response_language":"FRENCH",
                            "requested_action":"TURN_OFF",
                            "needs_clarification":false,
                            "confirmation_state":"CONFIRMATION_REQUIRED",
                            "execution_allowed":false,
                            "context_reference":{"kind":"LAST_RESULT_ITEM","ordinal":3}
                          },
                          "safe_provider_diagnostics":{
                            "provider_attempt_count":1,
                            "rate_limit_retry_count":0,
                            "final_http_classification":"HTTP_2XX",
                            "prompt_version":"casahost-classifier-v9",
                            "prompt_template_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                            "provider_intent":"DEVICE_ACTION_REQUEST",
                            "provider_operation":"TURN_OFF",
                            "provider_context_reference_kind":"LAST_RESULT_ITEM",
                            "provider_context_reference_ordinal":3,
                            "ml_plan_intent":"DEVICE_ACTION_REQUEST",
                            "ml_plan_operation":"TURN_OFF",
                            "ml_plan_context_reference_kind":"LAST_RESULT_ITEM",
                            "ml_plan_context_reference_ordinal":3,
                            "request_current_turn_present":true,
                            "request_result_set_present":true,
                            "request_result_set_count":5,
                            "request_ordinal_context_available":true,
                            "request_device_action_capability_present":true
                          },
                          "provider":"hosted_openai_compatible",
                          "model":"qwen/qwen3.8-27b"
                        }
                        """, MediaType.APPLICATION_JSON));

        MlContracts.SemanticPlanResponse response = gateway.planAssistant("5",
                new MlContracts.SemanticPlanRequest("synthetic ordinal action", "conversation-1", "FRENCH",
                        Map.of("last_result_set", "E2E AC A | E2E Curtain A | E2E Light A | E2E Light B | E2E Office Light A"), List.of()), "corr-ordinal");

        assertEquals("DEVICE_ACTION_REQUEST", response.intent().intent());
        assertEquals("TURN_OFF", response.intent().requestedAction());
        assertEquals("LAST_RESULT_ITEM", response.intent().contextReference().kind());
        assertEquals(3, response.intent().contextReference().ordinal());
        assertEquals("DEVICE_ACTION_REQUEST", response.safeProviderDiagnostics().get("provider_intent"));
        assertEquals("DEVICE_ACTION_REQUEST", response.safeProviderDiagnostics().get("ml_plan_intent"));
        assertEquals("casahost-classifier-v9", response.safeProviderDiagnostics().get("prompt_version"));
        assertEquals(5, ((Number) response.safeProviderDiagnostics().get("request_result_set_count")).intValue());
        assertTrue(!response.safeProviderDiagnostics().containsKey("Authorization"));

        AssistantStructuredContext context = AssistantStructuredContext.empty(5L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A", "E2E Light B",
                        "E2E Office Light A"), 5L);
        var merged = context.resolveFollowUp(response.intent());
        assertEquals("DEVICE_ACTION_REQUEST", merged.intent());
        assertEquals("TURN_OFF", merged.requestedAction());
        assertEquals("E2E Light A", merged.deviceReference());
        assertNull(merged.roomReference());
        assertFalse(merged.needsClarification());
        server.verify();
    }

    private MlGatewayProperties configured(String token) {
        MlGatewayProperties properties = new MlGatewayProperties();
        properties.setEnabled(true);
        properties.setBaseUrl("http://ml.internal");
        properties.setServiceToken(token);
        return properties;
    }
}
