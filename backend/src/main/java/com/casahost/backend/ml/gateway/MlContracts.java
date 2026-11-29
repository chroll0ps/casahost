package com.casahost.backend.ml.gateway;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public final class MlContracts {
    private MlContracts() { }

    public record NextActionRequest(
            @JsonProperty("feature_context") Map<String, Object> featureContext,
            @JsonProperty("parameter_available") boolean parameterAvailable,
            @JsonProperty("deterministic_timing_valid") boolean deterministicTimingValid) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PredictedAction(
            @JsonProperty("device_id_pseudo") String deviceIdPseudo,
            @JsonProperty("device_type") String deviceType,
            String capability,
            @JsonProperty("normalized_action") String normalizedAction,
            @JsonProperty("normalized_value") String normalizedValue) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record NextActionPredictionResponse(
            @JsonProperty("property_id_pseudo") String propertyIdPseudo,
            @JsonProperty("prediction_id") String predictionId,
            @JsonProperty("observation_cutoff_utc") Instant observationCutoffUtc,
            @JsonProperty("predicted_action") PredictedAction predictedAction,
            @JsonProperty("prediction_decision") String predictionDecision,
            @JsonProperty("model_score") Double modelScore,
            @JsonProperty("expected_minutes_until_action") Double expectedMinutesUntilAction,
            @JsonProperty("timing_source") String timingSource,
            @JsonProperty("parameter_status") String parameterStatus,
            @JsonProperty("model_version") String modelVersion,
            @JsonProperty("feature_version") String featureVersion,
            @JsonProperty("abstention_reason") String abstentionReason) { }

    public record ScheduleCandidate(
            @JsonProperty("candidate_id") String candidateId,
            @JsonProperty("property_id_pseudo") String propertyIdPseudo,
            @JsonProperty("room_id_pseudo") String roomIdPseudo,
            @JsonProperty("device_id_pseudo") String deviceIdPseudo,
            String capability,
            @JsonProperty("normalized_action") String normalizedAction,
            @JsonProperty("normalized_value") String normalizedValue,
            @JsonProperty("property_timezone") String propertyTimezone,
            @JsonProperty("occurrence_count") int occurrenceCount,
            @JsonProperty("distinct_local_days") int distinctLocalDays,
            @JsonProperty("representative_local_time") String representativeLocalTime,
            @JsonProperty("circular_time_dispersion_minutes") double circularTimeDispersionMinutes,
            @JsonProperty("occurrence_ratio") double occurrenceRatio,
            @JsonProperty("days_since_last_occurrence") int daysSinceLastOccurrence,
            @JsonProperty("recent_occurrence_count") int recentOccurrenceCount,
            @JsonProperty("weekday_consistency") double weekdayConsistency,
            @JsonProperty("weekend_consistency") double weekendConsistency,
            @JsonProperty("recent_vs_historical_frequency") double recentVsHistoricalFrequency,
            @JsonProperty("routine_strength") double routineStrength,
            @JsonProperty("observation_window_days") int observationWindowDays,
            @JsonProperty("eligibility_state") String eligibilityState,
            @JsonProperty("observation_window_start") LocalDate observationWindowStart,
            @JsonProperty("observation_window_end") LocalDate observationWindowEnd) { }

    public record ScheduleOpportunityRequest(
            ScheduleCandidate candidate,
            @JsonProperty("equivalent_schedule_exists") boolean equivalentScheduleExists,
            @JsonProperty("equivalent_recommendation_exists") boolean equivalentRecommendationExists,
            @JsonProperty("cooldown_active") boolean cooldownActive) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ScheduleOpportunityPrediction(
            @JsonProperty("property_id_pseudo") String propertyIdPseudo,
            @JsonProperty("candidate_id") String candidateId,
            @JsonProperty("device_id_pseudo") String deviceIdPseudo,
            @JsonProperty("room_id_pseudo") String roomIdPseudo,
            String capability,
            @JsonProperty("normalized_action") String normalizedAction,
            @JsonProperty("normalized_value") String normalizedValue,
            @JsonProperty("representative_local_time") String representativeLocalTime,
            @JsonProperty("routine_strength") Double routineStrength,
            @JsonProperty("prediction_decision") String predictionDecision,
            @JsonProperty("model_score") Double modelScore,
            @JsonProperty("observation_window_start") LocalDate observationWindowStart,
            @JsonProperty("observation_window_end") LocalDate observationWindowEnd,
            @JsonProperty("explanation_factors") Map<String, Object> explanationFactors,
            @JsonProperty("model_version") String modelVersion,
            @JsonProperty("feature_version") String featureVersion,
            @JsonProperty("abstention_reason") String abstentionReason) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ScheduleOpportunityResponse(
            @JsonProperty("property_id_pseudo") String propertyIdPseudo,
            String status,
            List<ScheduleOpportunityPrediction> recommendations,
            String reason) { }

    public record PersonalizedDecisionRequest(
            @JsonProperty("decision_type") String decisionType,
            Map<String, Object> intelligence,
            @JsonProperty("source_type") String sourceType,
            @JsonProperty("source_model_family") String sourceModelFamily,
            @JsonProperty("source_model_version") String sourceModelVersion,
            @JsonProperty("source_component_status") String sourceComponentStatus,
            @JsonProperty("source_feature_version") String sourceFeatureVersion,
            @JsonProperty("evidence_quality") String evidenceQuality,
            boolean deterministic,
            @JsonProperty("equivalent_schedule_exists") boolean equivalentScheduleExists,
            @JsonProperty("equivalent_recommendation_exists") boolean equivalentRecommendationExists,
            @JsonProperty("cooldown_active") boolean cooldownActive,
            @JsonProperty("feedback_status") String feedbackStatus,
            @JsonProperty("capability_policies") Map<String, String> capabilityPolicies,
            @JsonProperty("timing_component_status") String timingComponentStatus,
            @JsonProperty("deterministic_timing_valid") boolean deterministicTimingValid,
            @JsonProperty("parameter_available") boolean parameterAvailable) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersonalizedDecisionResponse(DecisionResult result) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record DecisionResult(
            String decision,
            @JsonProperty("source_model_family") String sourceModelFamily,
            @JsonProperty("source_model_version") String sourceModelVersion,
            @JsonProperty("source_component_status") String sourceComponentStatus,
            @JsonProperty("device_id_pseudo") String deviceIdPseudo,
            @JsonProperty("room_id_pseudo") String roomIdPseudo,
            String capability,
            @JsonProperty("normalized_action") String normalizedAction,
            @JsonProperty("normalized_value") String normalizedValue,
            @JsonProperty("suggested_local_time") String suggestedLocalTime,
            @JsonProperty("model_score") Double modelScore,
            @JsonProperty("explanation_factors") Map<String, Object> explanationFactors,
            @JsonProperty("policy_version") String policyVersion,
            @JsonProperty("abstention_reason") String abstentionReason,
            @JsonProperty("suppression_reason") String suppressionReason) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ModelStatusResponse(
            @JsonProperty("property_id_pseudo") String propertyIdPseudo,
            List<ModelComponentStatus> components) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ModelComponentStatus(
            String component,
            String status,
            @JsonProperty("model_version") String modelVersion,
            @JsonProperty("feature_version") String featureVersion,
            @JsonProperty("taxonomy_version") String taxonomyVersion) { }

    public record SemanticPlanRequest(
            String text,
            @JsonProperty("conversation_id") String conversationId,
            String language,
            Map<String, String> context,
            List<String> referents) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SemanticPlanResponse(
            @JsonProperty("schema_version") String schemaVersion,
            @JsonProperty("property_reference") String propertyReference,
            String status,
            AssistantIntent intent,
            String provider,
            String model,
            @JsonProperty("safe_error_code") String safeErrorCode,
            @JsonProperty("context_resolution") String contextResolution,
            @JsonProperty("safe_validation_diagnostics") List<SafeValidationDiagnostic> safeValidationDiagnostics,
            @JsonProperty("safe_provider_diagnostics") Map<String, Object> safeProviderDiagnostics) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SafeValidationDiagnostic(
            String category,
            @JsonProperty("json_path") String jsonPath,
            @JsonProperty("schema_path") String schemaPath,
            @JsonProperty("expected_contract") String expectedContract,
            @JsonProperty("actual_type") String actualType,
            @JsonProperty("missing_required_field") String missingRequiredField,
            @JsonProperty("invalid_enum_field") String invalidEnumField,
            @JsonProperty("additional_property") String additionalProperty,
            @JsonProperty("provider_outcome") String providerOutcome) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record AssistantContextReference(
            String kind,
            String reference,
            Integer ordinal) {
        public AssistantContextReference {
            if (kind == null) throw new IllegalArgumentException("context_reference.kind is required");
            switch (kind) {
                case "EXPLICIT_RESOURCE", "LAST_ROOM", "PENDING_PLAN" -> {
                    if (reference == null || reference.isBlank() || ordinal != null)
                        throw new IllegalArgumentException("context_reference shape is invalid");
                }
                case "LAST_RESOLVED_RESOURCE" -> {
                    if (ordinal != null)
                        throw new IllegalArgumentException("context_reference shape is invalid");
                }
                case "LAST_RESULT_ITEM" -> {
                    if (ordinal == null || ordinal < 1 || ordinal > 20 || reference != null)
                        throw new IllegalArgumentException("context_reference shape is invalid");
                }
                default -> throw new IllegalArgumentException("context_reference.kind is unsupported");
            }
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AssistantContextDirective(
            @JsonProperty("reuse_previous_operation") boolean reusePreviousOperation,
            @JsonProperty("reuse_previous_capability") boolean reusePreviousCapability,
            @JsonProperty("parameter_override") Object parameterOverride,
            @JsonProperty("target_replacement") boolean targetReplacement,
            @JsonProperty("pending_plan_action") String pendingPlanAction) { }

    /** Bounded provider proposal; canonical RuleService remains the validator and writer. */
    @JsonIgnoreProperties(ignoreUnknown = false)
    public record AutomationSpec(
            String name,
            @JsonProperty("scene_reference") String sceneReference,
            @JsonProperty("source_device_reference") String sourceDeviceReference,
            @JsonProperty("trigger_type") String triggerType,
            @JsonProperty("source_field") String sourceField,
            @JsonProperty("comparison_operator") String comparisonOperator,
            @JsonProperty("comparison_value") Object comparisonValue,
            @JsonProperty("reset_value") Object resetValue,
            @JsonProperty("cooldown_seconds") Integer cooldownSeconds,
            Boolean enabled) {
        public AutomationSpec {
            if ((name != null && name.length() > 120)
                    || (sceneReference != null && sceneReference.length() > 160)
                    || (sourceDeviceReference != null && sourceDeviceReference.length() > 160)
                    || (sourceField != null && sourceField.length() > 50)
                    || (cooldownSeconds != null && (cooldownSeconds < 0 || cooldownSeconds > 604800)))
                throw new IllegalArgumentException("automation_spec exceeds its bounded contract");
            for (Object value : new Object[]{comparisonValue, resetValue}) {
                if (value != null && !(value instanceof String || value instanceof Number || value instanceof Boolean))
                    throw new IllegalArgumentException("automation_spec values must be scalar");
            }
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AssistantIntent(
            String intent,
            String language,
            @JsonProperty("response_language") String responseLanguage,
            @JsonProperty("room_reference") String roomReference,
            @JsonProperty("device_reference") String deviceReference,
            @JsonProperty("recommendation_reference") String recommendationReference,
            @JsonProperty("requested_action") String requestedAction,
            @JsonProperty("parameter_value") Object parameterValue,
            @JsonProperty("temporal_expression") String temporalExpression,
            @JsonProperty("workflow_steps") List<SemanticWorkflowStep> workflowSteps,
            @JsonProperty("needs_clarification") boolean needsClarification,
            @JsonProperty("clarification_question") String clarificationQuestion,
            @JsonProperty("confirmation_state") String confirmationState,
            @JsonProperty("execution_allowed") boolean executionAllowed,
            @JsonProperty("safety_reason") String safetyReason,
            @JsonProperty("context_reference") AssistantContextReference contextReference,
            @JsonProperty("context_directive") AssistantContextDirective contextDirective,
            @JsonProperty("automation_spec") AutomationSpec automationSpec) {
        public AssistantIntent(String intent, String language, String responseLanguage, String roomReference,
                               String deviceReference, String recommendationReference, String requestedAction,
                               Object parameterValue, String temporalExpression, List<SemanticWorkflowStep> workflowSteps,
                               boolean needsClarification, String clarificationQuestion, String confirmationState,
                               boolean executionAllowed, String safetyReason, AssistantContextReference contextReference,
                               AssistantContextDirective contextDirective) {
            this(intent, language, responseLanguage, roomReference, deviceReference, recommendationReference,
                    requestedAction, parameterValue, temporalExpression, workflowSteps, needsClarification,
                    clarificationQuestion, confirmationState, executionAllowed, safetyReason,
                    contextReference, contextDirective, null);
        }
        public AssistantIntent(
                String intent,
                String language,
                String responseLanguage,
                String roomReference,
                String deviceReference,
                String recommendationReference,
                String requestedAction,
                Object parameterValue,
                String temporalExpression,
                List<SemanticWorkflowStep> workflowSteps,
                boolean needsClarification,
                String clarificationQuestion,
                String confirmationState,
                boolean executionAllowed,
                String safetyReason) {
            this(intent, language, responseLanguage, roomReference, deviceReference, recommendationReference,
                    requestedAction, parameterValue, temporalExpression, workflowSteps, needsClarification,
                    clarificationQuestion, confirmationState, executionAllowed, safetyReason, null, null);
        }

        /** Preserve the typed interpretation while applying Spring's safe presentation style. */
        public AssistantIntent withResponseLanguage(String language) {
            return new AssistantIntent(intent, this.language, language, roomReference, deviceReference,
                    recommendationReference, requestedAction, parameterValue, temporalExpression,
                    workflowSteps, needsClarification, clarificationQuestion, confirmationState,
                    executionAllowed, safetyReason, contextReference, contextDirective, automationSpec);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SemanticWorkflowStep(
            @JsonProperty("step_id") String stepId,
            @JsonProperty("step_type") String stepType,
            @JsonProperty("dependency_step_ids") List<String> dependencyStepIds,
            @JsonProperty("property_context_reference") String propertyContextReference,
            @JsonProperty("room_reference") String roomReference,
            @JsonProperty("device_reference") String deviceReference,
            Map<String, Object> arguments,
            Map<String, Object> condition) { }

    public record ErrorResponse(Error error) {
        public record Error(String code, String message) { }
    }
}
