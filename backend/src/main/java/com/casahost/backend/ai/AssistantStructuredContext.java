package com.casahost.backend.ai;

import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextDirective;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Bounded, typed conversational hints.  These values improve follow-ups but
 * are never authorization, existence, or freshness truth; Spring resolves
 * every resource again before a read or mutation.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record AssistantStructuredContext(
        String lastPropertyReference,
        String lastRoomReference,
        String lastDeviceReference,
        String lastIntent,
        String lastOperation,
        String lastCapability,
        String lastParameter,
        List<String> lastResultSet,
        String lastScheduleReference,
        String lastSceneReference,
        String pendingProposalId,
        String pendingKind,
        String pendingConfirmationState,
        Instant expiresAt,
        long contextVersion,
        String lastResponseLanguage) {

    /** Backwards-compatible constructor for persisted V7 contexts without a language hint. */
    public AssistantStructuredContext(String lastPropertyReference, String lastRoomReference,
                                      String lastDeviceReference, String lastIntent, String lastOperation,
                                      String lastCapability, String lastParameter, List<String> lastResultSet,
                                      String lastScheduleReference, String lastSceneReference, String pendingProposalId,
                                      String pendingKind, String pendingConfirmationState, Instant expiresAt,
                                      long contextVersion) {
        this(lastPropertyReference, lastRoomReference, lastDeviceReference, lastIntent, lastOperation,
                lastCapability, lastParameter, lastResultSet, lastScheduleReference, lastSceneReference,
                pendingProposalId, pendingKind, pendingConfirmationState, expiresAt, contextVersion, null);
    }

    public AssistantStructuredContext {
        lastRoomReference = bounded(lastRoomReference, 160);
        lastDeviceReference = bounded(lastDeviceReference, 160);
        lastIntent = bounded(lastIntent, 64);
        lastOperation = bounded(lastOperation, 64);
        lastCapability = bounded(lastCapability, 64);
        lastParameter = bounded(lastParameter, 80);
        lastScheduleReference = bounded(lastScheduleReference, 160);
        lastSceneReference = bounded(lastSceneReference, 160);
        lastPropertyReference = bounded(lastPropertyReference, 160);
        pendingProposalId = bounded(pendingProposalId, 64);
        pendingKind = bounded(pendingKind, 32);
        pendingConfirmationState = bounded(pendingConfirmationState, 32);
        lastResponseLanguage = bounded(lastResponseLanguage, 32);
        List<String> bounded = new ArrayList<>();
        if (lastResultSet != null) {
            for (String value : lastResultSet) {
                if (value != null && !value.isBlank() && bounded.size() < 20) bounded.add(value.trim().substring(0, Math.min(160, value.trim().length())));
            }
        }
        lastResultSet = List.copyOf(bounded);
        contextVersion = Math.max(1, contextVersion);
    }

    public static AssistantStructuredContext empty(Long propertyId) {
        return new AssistantStructuredContext(propertyId == null ? null : String.valueOf(propertyId), null, null, null, null, null, null, List.of(), null, null, null, null, null, null, 1);
    }

    public AssistantStructuredContext withIntent(AssistantIntent intent, Long propertyId) {
        if (intent == null) return this;
        String room = nonBlank(intent.roomReference()) ? intent.roomReference() : lastRoomReference;
        String device = nonBlank(intent.deviceReference()) ? intent.deviceReference() : lastDeviceReference;
        String action = nonBlank(intent.requestedAction()) ? intent.requestedAction() : lastOperation;
        String capability = action;
        String parameter = intent.parameterValue() == null ? null : String.valueOf(intent.parameterValue());
        return new AssistantStructuredContext(
                propertyId == null ? lastPropertyReference : String.valueOf(propertyId), room, device,
                intent.intent(), action, capability, parameter, lastResultSet, lastScheduleReference, lastSceneReference,
                pendingProposalId, pendingKind, pendingConfirmationState, expiresAt,
                contextVersion + 1, nonBlank(intent.responseLanguage()) ? intent.responseLanguage() : lastResponseLanguage);
    }

    /** Store the current Owner-visible language for later confirmation/cancellation responses. */
    public AssistantStructuredContext withResponseLanguage(String language) {
        return new AssistantStructuredContext(lastPropertyReference, lastRoomReference, lastDeviceReference,
                lastIntent, lastOperation, lastCapability, lastParameter, lastResultSet, lastScheduleReference,
                lastSceneReference, pendingProposalId, pendingKind, pendingConfirmationState, expiresAt,
                contextVersion, nonBlank(language) ? language : lastResponseLanguage);
    }

    /**
     * Apply only bounded conversational convenience hints to a new typed
     * interpretation.  The returned intent is still re-resolved and
     * re-authorized by Spring before any mutation; this method never grants
     * access or proves that a resource exists.
     */
    public AssistantIntent resolveFollowUp(AssistantIntent intent) {
        if (intent == null) return null;
        if (expiresAt != null && !expiresAt.isAfter(Instant.now())) {
            return new AssistantIntent(intent.intent(), intent.language(), intent.responseLanguage(),
                    intent.roomReference(), intent.deviceReference(), intent.recommendationReference(),
                    intent.requestedAction(), intent.parameterValue(), intent.temporalExpression(),
                    intent.workflowSteps(), true,
                    intent.clarificationQuestion(), intent.confirmationState(), false,
                    "CONTEXT_EXPIRED", intent.contextReference(), intent.contextDirective(), intent.automationSpec());
        }
        AssistantContextReference reference = intent.contextReference();
        String room = nonBlank(intent.roomReference()) ? intent.roomReference() : lastRoomReference;
        String device = resolveDeviceReference(intent.deviceReference());
        AssistantContextDirective directive = intent.contextDirective();
        if (reference != null) {
            String kind = reference.kind() == null ? "" : reference.kind().toUpperCase(java.util.Locale.ROOT);
            if ("EXPLICIT_RESOURCE".equals(kind)) {
                // A provider-selected explicit correction/reference outranks
                // the prior referent. It remains only a hint: the downstream
                // action service re-resolves it within this Owner/property.
                device = nonBlank(reference.reference()) ? reference.reference() : null;
            } else if ("LAST_ROOM".equals(kind)) {
                room = nonBlank(reference.reference()) ? reference.reference() : lastRoomReference;
            } else if ("LAST_RESOLVED_RESOURCE".equals(kind)) {
                boolean explicitReplacement = directive != null && directive.targetReplacement();
                boolean sameOperationWithNewTarget = directive != null && directive.reusePreviousOperation()
                        && nonBlank(intent.deviceReference())
                        && nonBlank(device)
                        && !sameReference(device, nonBlank(reference.reference()) ? reference.reference() : lastDeviceReference);
                if (!explicitReplacement && !sameOperationWithNewTarget) {
                    device = nonBlank(reference.reference()) ? reference.reference() : lastDeviceReference;
                }
            } else if ("LAST_RESULT_ITEM".equals(kind)) {
                int ordinal = reference.ordinal() == null ? -1 : reference.ordinal() - 1;
                device = ordinal >= 0 && ordinal < lastResultSet.size() ? lastResultSet.get(ordinal) : null;
            } else if ("PENDING_PLAN".equals(kind) && nonBlank(reference.reference())) {
                device = reference.reference();
            }
        }
        boolean mutatingIntent = java.util.Set.of("DEVICE_ACTION_REQUEST", "SCHEDULE_ACTION_REQUEST",
                "SCENE_ACTION_REQUEST", "AUTOMATION_ACTION_REQUEST", "WORKFLOW_REQUEST").contains(intent.intent());
        String action = nonBlank(intent.requestedAction()) ? intent.requestedAction()
                : (mutatingIntent && (directive == null || directive.reusePreviousOperation()) ? lastOperation : null);
        if (directive != null && "CANCEL_PENDING_PLAN".equals(directive.pendingPlanAction())) action = "CANCEL";
        Object parameter = directive != null && directive.parameterOverride() != null
                ? directive.parameterOverride()
                : intent.parameterValue() != null ? intent.parameterValue()
                : directive != null && directive.reusePreviousCapability()
                        && sameOperation(action, lastOperation) ? reusableParameter(action, lastParameter) : null;
        // A uniquely typed device reference (including LAST_RESULT_ITEM) is
        // sufficient to continue a device action without a room hint. The
        // canonical action path independently resolves the device's actual
        // room from the authorized property projection before proposing any
        // mutation; it clarifies if that lookup is not unique. Requiring a
        // conversational room here incorrectly rejects property-wide device
        // lists, whose ordered result set intentionally carries devices only.
        boolean deviceAction = "DEVICE_ACTION_REQUEST".equals(intent.intent());
        boolean persistedScheduleUpdate = "SCHEDULE_ACTION_REQUEST".equals(intent.intent())
                && "UPDATE".equalsIgnoreCase(action)
                && nonBlank(device);
        boolean existingSceneRun = "SCENE_ACTION_REQUEST".equals(intent.intent())
                && ("RUN".equalsIgnoreCase(action) || "EXECUTE".equalsIgnoreCase(action))
                && nonBlank(device);
        boolean automationAction = "AUTOMATION_ACTION_REQUEST".equals(intent.intent())
                && nonBlank(action)
                && ("CREATE".equalsIgnoreCase(action) ? intent.automationSpec() != null : nonBlank(device));
        // A workflow's targets and operations live in its typed steps, not
        // necessarily in the single-action fields of the enclosing intent.
        // Step validity is checked by the canonical workflow services; this
        // merge only decides whether a missing top-level hint must clarify.
        boolean typedWorkflow = "WORKFLOW_REQUEST".equals(intent.intent())
                && intent.workflowSteps() != null && !intent.workflowSteps().isEmpty();
        boolean resolved = mutatingIntent
                ? (typedWorkflow || persistedScheduleUpdate || existingSceneRun || automationAction || (deviceAction ? nonBlank(device) && nonBlank(action)
                          : nonBlank(room) && nonBlank(device) && nonBlank(action)))
                : (nonBlank(device) || nonBlank(room));
        boolean needsClarification = (mutatingIntent && !resolved) || (intent.needsClarification() && !resolved);
        return new AssistantIntent(intent.intent(), intent.language(), intent.responseLanguage(), room, device,
                intent.recommendationReference(), action, parameter, intent.temporalExpression(),
                intent.workflowSteps(), needsClarification, intent.clarificationQuestion(),
                intent.confirmationState(), false, intent.safetyReason(),
                intent.contextReference(), intent.contextDirective(), intent.automationSpec());
    }

    public boolean isExpired() {
        return expiresAt != null && !expiresAt.isAfter(Instant.now());
    }

    /** Drop stale or foreign-property convenience hints before reuse. */
    public AssistantStructuredContext scopedTo(Long propertyId) {
        String expected = propertyId == null ? null : String.valueOf(propertyId);
        if (expected == null || lastPropertyReference == null || expected.equals(lastPropertyReference)) return this;
        return empty(propertyId);
    }

    private String resolveDeviceReference(String candidate) {
        String value = candidate == null ? "" : candidate.trim().toLowerCase(java.util.Locale.ROOT);
        String compact = value.replaceAll("[^\\p{L}\\p{N}]", "");
        if (value.equals("it") || value.equals("that one") || value.equals("celui-ci") || value.equals("celui-là")
                || compact.equals("it") || compact.equals("thatone") || compact.equals("thatdevice")
                || compact.equals("celuici") || compact.equals("celuila") || compact.equals("cetappareil")
                || value.equals("هو") || value.equals("هي")) return lastDeviceReference;
        if (lastResultSet.isEmpty()) return nonBlank(candidate) ? candidate : lastDeviceReference;
        int index = switch (value) {
            case "first", "premier", "première", "premiere", "louwla", "الأولى", "اولى" -> 0;
            case "second", "deuxième", "deuxieme", "taniya", "الثانية", "الثاني" -> 1;
            case "third", "troisième", "troisieme", "talta", "الثالثة", "الثالث" -> 2;
            case "last", "dernier", "dernière", "lakhra", "الأخيرة", "الأخير" -> lastResultSet.size() - 1;
            case "other", "another", "autre", "l'autre", "akhor", "lokhra", "الآخر", "الأخرى" -> 1;
            default -> -1;
        };
        if (index < 0) {
            if (compact.contains("first") || compact.contains("premier") || compact.contains("premiere") || compact.contains("louwla") || compact.contains("الأولى")) index = 0;
            else if (compact.contains("second") || compact.contains("deuxieme") || compact.contains("deuxième") || compact.contains("taniya") || compact.contains("الثانية") || compact.contains("الثاني")) index = 1;
            else if (compact.contains("third") || compact.contains("troisieme") || compact.contains("troisième") || compact.contains("talta") || compact.contains("الثالثة") || compact.contains("الثالث")) index = 2;
            else if (compact.contains("last") || compact.contains("dernier") || compact.contains("derniere") || compact.contains("lakhra") || compact.contains("الأخيرة") || compact.contains("الأخير")) index = lastResultSet.size() - 1;
            else if (compact.contains("other") || compact.contains("another") || compact.contains("autre") || compact.contains("akhor") || compact.contains("lokhra") || compact.contains("الآخر") || compact.contains("الأخرى")) index = 1;
        }
        if (index >= 0 && index < lastResultSet.size()) return lastResultSet.get(index);
        return nonBlank(candidate) ? candidate : lastDeviceReference;
    }

    private static boolean sameReference(String left, String right) {
        return left != null && right != null && left.trim().equalsIgnoreCase(right.trim());
    }

    private static boolean sameOperation(String left, String right) {
        return left != null && right != null && left.trim().equalsIgnoreCase(right.trim());
    }

    private static Object reusableParameter(String action, String value) {
        if (!nonBlank(value)) return null;
        String normalizedAction = action.trim().toUpperCase(java.util.Locale.ROOT);
        if (java.util.Set.of("SET_POSITION", "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_FAN_SPEED").contains(normalizedAction)) {
            String normalizedValue = value.trim();
            if (!normalizedValue.matches("-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?")) return null;
            try {
                return new java.math.BigDecimal(normalizedValue);
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return value;
    }

    public AssistantStructuredContext withPending(String proposalId, String kind, Instant expiry, Long propertyId) {
        return new AssistantStructuredContext(propertyId == null ? lastPropertyReference : String.valueOf(propertyId),
                lastRoomReference, lastDeviceReference, lastIntent, lastOperation, lastCapability, lastParameter,
                lastResultSet, lastScheduleReference, lastSceneReference, proposalId, kind, "CONFIRMATION_REQUIRED", expiry, contextVersion + 1,
                lastResponseLanguage);
    }

    public AssistantStructuredContext clearPending() {
        return new AssistantStructuredContext(lastPropertyReference, lastRoomReference, lastDeviceReference,
                lastIntent, lastOperation, lastCapability, lastParameter, lastResultSet, lastScheduleReference, lastSceneReference,
                null, null, null, null, contextVersion + 1, lastResponseLanguage);
    }

    /** Replace the short-lived ordered result window with Spring-projected
     * opaque references.  Display prose is intentionally not persisted. */
    public AssistantStructuredContext withResultSet(List<String> references, Long propertyId) {
        List<String> bounded = references == null ? List.of() : references.stream()
                .filter(value -> value != null && !value.isBlank())
                .map(value -> value.trim().substring(0, Math.min(160, value.trim().length())))
                .distinct().limit(20).toList();
        return new AssistantStructuredContext(propertyId == null ? lastPropertyReference : String.valueOf(propertyId),
                lastRoomReference, lastDeviceReference, lastIntent, lastOperation, lastCapability, lastParameter,
                bounded, lastScheduleReference, lastSceneReference, pendingProposalId, pendingKind, pendingConfirmationState,
                expiresAt, contextVersion + 1, lastResponseLanguage);
    }

    /** Store an authoritative, owner-scoped read reference without persisting rendered prose. */
    public AssistantStructuredContext withReadReference(String roomReference, String deviceReference, Long propertyId) {
        return new AssistantStructuredContext(propertyId == null ? lastPropertyReference : String.valueOf(propertyId),
                nonBlank(roomReference) ? roomReference : lastRoomReference,
                nonBlank(deviceReference) ? deviceReference : lastDeviceReference,
                lastIntent, lastOperation, lastCapability, lastParameter, lastResultSet,
                deviceReference != null && deviceReference.startsWith("schedule:") ? deviceReference : lastScheduleReference,
                deviceReference != null && deviceReference.startsWith("scene:") ? deviceReference : lastSceneReference,
                pendingProposalId, pendingKind, pendingConfirmationState, expiresAt, contextVersion + 1, lastResponseLanguage);
    }

    /** Only bounded typed hints are sent to the provider. */
    public Map<String, String> providerHints() {
        return AssistantSemanticContextV1.from(this).toHints();
    }

    private static void put(Map<String, String> values, String key, String value) {
        if (nonBlank(value)) values.put(key, bounded(value, 240));
    }
    private static String bounded(String value, int max) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed.substring(0, Math.min(max, trimmed.length()));
    }
    private static boolean nonBlank(String value) { return value != null && !value.isBlank(); }
}
