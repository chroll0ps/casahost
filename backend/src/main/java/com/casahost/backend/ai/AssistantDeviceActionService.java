package com.casahost.backend.ai;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.service.ControllableDeviceService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * Spring-authoritative proposal/confirmation boundary for natural-language
 * device actions.  It resolves only authorized owner devices and delegates
 * execution to the canonical DeviceExecutionService.
 */
@Service
public class AssistantDeviceActionService {
    private static final String API_VERSION = "r15.5";
    private static final int MAX_ACTION_ATTEMPTS_PER_MINUTE = 30;
    private static final Set<String> ACTIONS = Set.of("TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "LOCK", "UNLOCK", "SET_POSITION", "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED");
    private static final Set<String> BLOCKED = Set.of("UNLOCK");
    private final DeviceAuthorizationService authorization;
    private final DeviceExecutionService execution;
    private final AssistantActionMetrics metrics;
    private final AssistantDeviceActionAuditService audit;
    private final AssistantRuntimeStateService runtime;
    private final ConcurrentHashMap<Long, ArrayDeque<Instant>> rateWindows = new ConcurrentHashMap<>();

    public AssistantDeviceActionService(DeviceAuthorizationService authorization,
                                        DeviceExecutionService execution,
                                        AssistantActionMetrics metrics,
                                        AssistantDeviceActionAuditService audit,
                                        AssistantRuntimeStateService runtime) {
        this.authorization = authorization; this.execution = execution; this.metrics = metrics; this.audit = audit; this.runtime = runtime;
    }

    /**
     * Proposal validation is intentionally non-rollback for handled domain
     * errors so the Owner facade can return a typed safe response.  This
     * method performs no canonical device mutation: every CustomException
     * path is before the durable proposal save or is raised by bounded
     * serialization before that save.  Confirmation remains a separate
     * rollback-on-failure transaction.
     */
    @Transactional(noRollbackFor = CustomException.class)
    public AssistantToolDtos.DeviceActionProposalEnvelope propose(AssistantToolContextService.ContextRecord context, AssistantToolDtos.DeviceActionProposalInput input) {
        requireContext(context); requireInput(input);
        enforceRateLimit(context.ownerId());
        String action = input.normalizedAction().trim().toUpperCase(Locale.ROOT);
        String capability = input.capability().trim().toUpperCase(Locale.ROOT);
        if (!ACTIONS.contains(action) || !action.equals(capability)) return blocked("UNSUPPORTED_ACTION");
        if (BLOCKED.contains(action)) return blocked("UNLOCK_REQUIRES_CONTROLLED_ACCESS_FLOW");
        validateValue(action, input.normalizedValue());
        Instant now = Instant.now();
        Instant expires = input.expiresAt() == null ? now.plus(60, ChronoUnit.SECONDS) : input.expiresAt();
        if (expires.isBefore(now.plusSeconds(5)) || expires.isAfter(now.plusSeconds(600))) throw invalid("ACTION_PROPOSAL_EXPIRY_INVALID", "Proposal expiry must be bounded");
        UUID id = input.proposalId() == null ? UUID.randomUUID() : input.proposalId();
        AssistantMutationState existing = runtime.scoped(id, context.ownerId(), context.propertyId(), context.contextId()).orElse(null);
        if (existing != null) {
            DurableProposal stored = runtime.readPayload(existing, DurableProposal.class);
            if (!stored.matches(context, input, action)) throw invalid("PROPOSAL_REUSE_MISMATCH", "Proposal identity cannot be reused");
            return envelope(existing.getStatus(), stored.view(), List.of(), null);
        }

        List<OwnerDeviceResponse> devices = authorization.resolveOwnerPropertyDevices(context.ownerId(), context.propertyId()).stream()
                .filter(item -> Boolean.TRUE.equals(item.getCanView()) && Boolean.TRUE.equals(item.getCanControl()))
                .collect(Collectors.toList());
        List<OwnerDeviceResponse> roomMatches = devices.stream().filter(item -> matchesRoom(item, input.roomReference())).toList();
        if (roomMatches.isEmpty()) return envelope("NOT_FOUND", null, List.of(), "Device room not found");
        // A typed semantic reference (including an ordinal already resolved
        // from Spring's ordered result set) may carry the exact authorized
        // display name. Prefer exact normalized identity before the bounded
        // natural-language fallback, whose token-superset matching could
        // otherwise broaden "Light A" to "Office Light A".
        String exactReference = normalize(input.deviceReference());
        List<OwnerDeviceResponse> exactMatches = roomMatches.stream()
                .filter(item -> exactReference.equals(normalize(item.getDisplayName())))
                .toList();
        List<OwnerDeviceResponse> matches = exactMatches.isEmpty()
                ? roomMatches.stream().filter(item -> matchesDevice(item, input.deviceReference())).toList()
                : exactMatches;
        if (matches.isEmpty()) return envelope("NOT_FOUND", null, List.of(), "Device not found");
        if (matches.size() > 1) return envelope("AMBIGUOUS", null, matches.stream().map(OwnerDeviceResponse::getDisplayName).limit(10).toList(), "More than one device matches");
        OwnerDeviceResponse target = matches.get(0);
        if (target.getTechnicalCapabilities() == null || !target.getTechnicalCapabilities().stream().map(value -> value.toUpperCase(Locale.ROOT)).toList().contains(action)) return blocked("CAPABILITY_NOT_SUPPORTED");
        if (target.getAllowedCommands() == null || !target.getAllowedCommands().contains(action)) return blocked("CAPABILITY_NOT_AUTHORIZED");
        AssistantToolDtos.DeviceActionProposalView view = new AssistantToolDtos.DeviceActionProposalView(id, input.conversationId(), target.getRoomName(), target.getDisplayName(), action, action, input.normalizedValue(), "CONFIRMATION_REQUIRED", expires, AssistantConfirmationPolicyV3.VERSION);
        runtime.put("DEVICE", id, context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(), "PROPOSED", expires,
                "device:" + id, new DurableProposal(context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(), id,
                        target.getId(), target.getRoomName(), target.getDisplayName(), action, input.normalizedValue(), expires, input.correlationId(), view));
        metrics.proposal(action, "PROPOSED"); audit.record(id, context.ownerId(), context.propertyId(), target.getDisplayName(), action, "CONFIRMATION_REQUIRED", "PROPOSED", input.correlationId());
        return envelope("PROPOSED", view, List.of(), null);
    }

    @Transactional
    public AssistantToolDtos.DeviceActionResult confirm(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        requireContext(context);
        enforceRateLimit(context.ownerId());
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        DurableProposal item = runtime.readPayload(state, DurableProposal.class);
            AssistantToolDtos.DeviceActionResult replay = runtime.readResult(state, AssistantToolDtos.DeviceActionResult.class);
            if (replay != null) { metrics.replay(); metrics.confirmation("ALREADY_EXECUTED"); return replay; }
            if (state.getExpiresAt().isBefore(Instant.now())) { var expired = result(item, "EXPIRED", null, null); runtime.update(state, "EXPIRED", expired); metrics.failure("EXPIRED"); audit.record(item.id, item.ownerId, item.propertyId, item.deviceReference, item.action, "EXPIRED", "EXPIRED", item.correlationId); return expired; }
            if ("CANCELLED".equals(state.getStatus())) return result(item, "CANCELLED", null, null);
            Map<String, Object> command;
            try {
                validateValue(item.action, item.value);
                reauthorize(item, context);
                command = execution.executeAssistantCommand(item.ownerId, item.deviceId, item.action, parameters(item.action, item.value), "cmd_ai_" + item.id.toString().replace("-", ""));
            } catch (SecurityException ex) { metrics.failure("FORBIDDEN"); var blocked = result(item, "BLOCKED", null, null); runtime.update(state, "FAILED", blocked); return blocked; }
            catch (IllegalStateException | IllegalArgumentException ex) { String code = safeCode(ex.getMessage()); metrics.failure(code); var failed = result(item, code, null, null); runtime.update(state, "FAILED", failed); return failed; }
            String commandStatus = String.valueOf(command.getOrDefault("status", "UNKNOWN"));
            String outcome = switch (commandStatus) {
                case "SUCCESS" -> "DEVICE_CONFIRMED";
                case "PENDING", "SENT" -> "COMMAND_PENDING";
                case "FAILED", "REJECTED", "TIMEOUT" -> "COMMAND_FAILED";
                default -> "COMMAND_STATUS_UNAVAILABLE";
            };
            var finalResult = result(item, outcome, String.valueOf(command.get("requestId")), commandStatus);
            runtime.update(state, "DEVICE_CONFIRMED".equals(outcome) ? "EXECUTED"
                    : "COMMAND_PENDING".equals(outcome) ? "AWAITING_DEVICE_CONFIRMATION" : "FAILED", finalResult);
            metrics.confirmation(outcome); metrics.execution(outcome); audit.record(item.id, item.ownerId, item.propertyId, item.deviceReference, item.action, "EXECUTED", outcome, item.correlationId);
            return finalResult;
    }

    public Map<String, String> cancel(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        requireContext(context); AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        DurableProposal item = runtime.readPayload(state, DurableProposal.class);
        if (state.getResultJson() != null) return Map.of("status", "ALREADY_EXECUTED");
        runtime.update(state, "CANCELLED", null); metrics.cancellation(); audit.record(item.id, item.ownerId, item.propertyId, item.deviceReference, item.action, "CANCELLED", "CANCELLED", item.correlationId); return Map.of("status", "CANCELLED");
    }

    /** Revalidate a persisted child proposal without executing it. Used by a
     * mixed plan to preflight every constituent before its first mutation. */
    @Transactional
    public void revalidatePendingForPlan(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        requireContext(context);
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        if (!"PROPOSED".equals(state.getStatus()) || state.getExpiresAt().isBefore(Instant.now())
                || state.getResultJson() != null) {
            throw invalid("MIXED_DEVICE_STEP_NOT_PENDING", "A device step is no longer pending");
        }
        DurableProposal item = runtime.readPayload(state, DurableProposal.class);
        if (!Objects.equals(item.ownerId, context.ownerId()) || !Objects.equals(item.propertyId, context.propertyId())
                || !Objects.equals(item.contextId, context.contextId()) || !Objects.equals(item.id, proposalId)) {
            throw invalid("MIXED_DEVICE_STEP_SCOPE_MISMATCH", "A device step is outside the active plan scope");
        }
        if (!ACTIONS.contains(item.action) || BLOCKED.contains(item.action)) {
            throw invalid("MIXED_DEVICE_STEP_BLOCKED", "A device step is no longer permitted");
        }
        validateValue(item.action, item.value);
        reauthorize(item, context);
    }

    /** Validate a current target/capability without creating a proposal. */
    public void validateActionTarget(AssistantToolContextService.ContextRecord context, String roomReference,
                                    String deviceReference, String capability, String action, Object value) {
        requireContext(context);
        String normalizedAction = action == null ? "" : action.trim().toUpperCase(Locale.ROOT);
        String normalizedCapability = capability == null ? "" : capability.trim().toUpperCase(Locale.ROOT);
        if (!ACTIONS.contains(normalizedAction) || BLOCKED.contains(normalizedAction)
                || !normalizedAction.equals(normalizedCapability)) {
            throw invalid("MIXED_DEVICE_STEP_UNSUPPORTED", "A device step is no longer supported");
        }
        validateValue(normalizedAction, value);
        List<OwnerDeviceResponse> roomMatches = authorization.resolveOwnerPropertyDevices(context.ownerId(), context.propertyId())
                .stream().filter(item -> Boolean.TRUE.equals(item.getCanView()) && Boolean.TRUE.equals(item.getCanControl()))
                .filter(item -> matchesRoom(item, roomReference)).toList();
        String exactReference = normalize(deviceReference);
        List<OwnerDeviceResponse> exact = roomMatches.stream()
                .filter(item -> exactReference.equals(normalize(item.getDisplayName()))).toList();
        List<OwnerDeviceResponse> candidates = exact.isEmpty()
                ? roomMatches.stream().filter(item -> matchesDevice(item, deviceReference)).toList() : exact;
        if (candidates.size() != 1) throw invalid("MIXED_DEVICE_STEP_TARGET_INVALID", "A device step no longer resolves uniquely");
        OwnerDeviceResponse target = candidates.get(0);
        if (target.getAllowedCommands() == null || !target.getAllowedCommands().contains(normalizedAction)
                || target.getTechnicalCapabilities() == null
                || target.getTechnicalCapabilities().stream().map(valueItem -> valueItem.toUpperCase(Locale.ROOT)).noneMatch(normalizedAction::equals)) {
            throw invalid("MIXED_DEVICE_STEP_CAPABILITY_INVALID", "A device step capability is no longer available");
        }
        if (AssistantConfirmationPolicyV3.classifyDevice(normalizedAction, false, false)
                == AssistantConfirmationPolicyV3.Decision.BLOCKED) {
            throw invalid("MIXED_DEVICE_STEP_BLOCKED", "A device step is blocked by policy");
        }
    }

    private void requireContext(AssistantToolContextService.ContextRecord context) { if (context == null || context.ownerId() == null || context.propertyId() == null) throw new CustomException("Assistant context required", HttpStatus.UNAUTHORIZED, "ASSISTANT_CONTEXT_REQUIRED"); }
    private void enforceRateLimit(Long ownerId) {
        Instant now = Instant.now();
        ArrayDeque<Instant> window = rateWindows.computeIfAbsent(ownerId, ignored -> new ArrayDeque<>());
        synchronized (window) {
            while (!window.isEmpty() && window.peekFirst().isBefore(now.minusSeconds(60))) window.removeFirst();
            if (window.size() >= MAX_ACTION_ATTEMPTS_PER_MINUTE) {
                metrics.blocked("ACTION_RATE_LIMITED");
                throw new CustomException("Too many assistant action attempts", HttpStatus.TOO_MANY_REQUESTS, "ACTION_RATE_LIMITED");
            }
            window.addLast(now);
        }
    }
    private void requireInput(AssistantToolDtos.DeviceActionProposalInput input) { if (input == null || input.conversationId() == null || input.roomReference() == null || input.deviceReference() == null || input.capability() == null || input.normalizedAction() == null) throw invalid("ACTION_INPUT_INVALID", "Action input is invalid"); }
    private AssistantToolDtos.DeviceActionProposalEnvelope blocked(String reason) { metrics.blocked(reason); return envelope("BLOCKED", null, List.of(), reason); }
    private AssistantToolDtos.DeviceActionProposalEnvelope envelope(String outcome, AssistantToolDtos.DeviceActionProposalView view, List<String> candidates, String message) { return new AssistantToolDtos.DeviceActionProposalEnvelope(API_VERSION, outcome, view, candidates, message); }
    private CustomException invalid(String code, String message) { return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code); }
    private CustomException notFound() { return new CustomException("Action proposal not found", HttpStatus.NOT_FOUND, "ACTION_PROPOSAL_NOT_FOUND"); }
    private String safeCode(String value) { return value == null ? "EXECUTION_FAILED" : value.replaceAll("[^A-Z0-9_]", "_").substring(0, Math.min(48, value.length())).toUpperCase(Locale.ROOT); }
    private boolean matchesRoom(OwnerDeviceResponse item, String reference) { String needle = normalize(reference); String room = normalize(item.getRoomName()); if (needle.isBlank() || room.isBlank()) return false; if (room.contains(needle) || needle.contains(room)) return true; if ((needle.contains("bitn3as") || needle.contains("bitn3ass") || needle.contains("bitneass") || needle.contains("bitne3as") || needle.equals("bedroom") || needle.equals("chambre") || needle.contains("بيتالنعاس") || needle.contains("غرفةالنوم")) && room.contains("bedroom")) return true; return (needle.equals("salon") || needle.equals("livingroom") || needle.contains("صالون")) && (room.contains("salon") || room.contains("living")); }
    private boolean matchesDevice(OwnerDeviceResponse item, String reference) {
        String needle = normalize(reference);
        if (needle.isBlank()) return false;
        String name = normalize(item.getDisplayName());
        String type = item.getDeviceType() == null ? "" : normalize(item.getDeviceType().name());
        if (name.contains(needle) || referenceTokensMatch(reference, item.getDisplayName())) return true;
        // A device-family fallback is appropriate only when the Owner gave a
        // generic family reference.  A specific name such as "E2E Light B"
        // must not be broadened back to every light in the room, which would
        // turn a valid typed correction into an ambiguous result.
        if (type.equals(needle)) return true;
        return isGenericDeviceTypeReference(reference, item.getDeviceType());
    }

    private boolean isGenericDeviceTypeReference(String reference, com.casahost.backend.devices.entity.DeviceType deviceType) {
        if (deviceType == null) return false;
        Set<String> tokens = tokens(reference).stream()
                .filter(token -> !Set.of("the", "a", "an", "single", "one", "named", "device", "la", "le", "les", "un", "une", "de", "du", "des", "wahed", "ال", "واحد", "my", "mon", "ma", "mes", "dyal", "dyali", "ديال", "ديالي").contains(token))
                .collect(Collectors.toSet());
        if (tokens.size() != 1) return false;
        String token = tokens.iterator().next();
        return switch (deviceType) {
            case LIGHT -> Set.of("light", "lights", "daw", "do", "dou", "lumiere", "ضو").contains(token);
            case CURTAIN -> Set.of("curtain", "curtains", "rideau", "rideaux", "ريدو").contains(token);
            case AIR_CONDITIONER -> Set.of("ac", "clim", "climatiseur", "airconditioner", "مكيف").contains(token);
            default -> false;
        };
    }

    /**
     * Provider references may contain harmless natural-language qualifiers
     * (for example, "the single E2E Office Light A").  Compare the bounded
     * content tokens after removing only generic determiners/qualifiers; a
     * generic "the light" still remains ambiguous and is handled by the
     * normal candidate-count gate.
     */
    private boolean referenceTokensMatch(String reference, String displayName) {
        Set<String> ignored = Set.of("the", "a", "an", "single", "one", "named", "device", "la", "le", "les", "un", "une", "de", "du", "des", "wahed", "ال", "واحد");
        List<String> ordered = Arrays.stream(reference.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+"))
                .map(this::normalize).filter(token -> !token.isBlank()).toList();
        Set<String> referenceTokens = new HashSet<>();
        for (int index = 0; index < ordered.size(); index++) {
            String token = ordered.get(index);
            // “A” is a common identifier suffix (Light A) as well as an
            // English article. Preserve it at the end of a typed resource
            // name; only discard it in determiner position.
            boolean identifierSuffix = "a".equals(token) && index == ordered.size() - 1 && index > 0;
            if (!ignored.contains(token) || identifierSuffix) referenceTokens.add(token);
        }
        Set<String> displayTokens = tokens(displayName).stream().collect(Collectors.toSet());
        return !referenceTokens.isEmpty() && displayTokens.containsAll(referenceTokens);
    }

    private Set<String> tokens(String value) {
        if (value == null) return Set.of();
        return Arrays.stream(value.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+"))
                .map(this::normalize).filter(token -> !token.isBlank()).collect(Collectors.toSet());
    }
    private String normalize(String value) { return value == null ? "" : java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", ""); }
    private void validateValue(String action, Object value) { if (Set.of("TURN_ON", "TURN_OFF").contains(action) && value != null) throw invalid("ACTION_PARAMETER_NOT_ALLOWED", "Power action does not accept a value"); if (Set.of("SET_POSITION", "SET_BRIGHTNESS", "SET_TEMPERATURE").contains(action)) { if (!(value instanceof Number)) throw invalid("ACTION_PARAMETER_REQUIRED", "Numeric action value required"); double numeric = ((Number) value).doubleValue(); if ((action.equals("SET_POSITION") || action.equals("SET_BRIGHTNESS")) && (numeric < 0 || numeric > 100)) throw invalid("ACTION_PARAMETER_OUT_OF_RANGE", "Action value is outside the supported range"); if (action.equals("SET_TEMPERATURE") && (numeric < -30 || numeric > 50)) throw invalid("ACTION_PARAMETER_OUT_OF_RANGE", "Temperature is outside the supported range"); } }
    private String parameters(String action, Object value) { if (value == null) return "{}"; String key = action.equals("SET_POSITION") ? "position" : action.equals("SET_BRIGHTNESS") ? "brightness" : action.equals("SET_TEMPERATURE") ? "temperature" : action.equals("SET_FAN_SPEED") ? "fanSpeed" : "mode"; return "{\"" + key + "\":" + (value instanceof Number ? value : "\"" + String.valueOf(value).replace("\"", "") + "\"") + "}"; }
    private AssistantToolDtos.DeviceActionResult result(MutableProposal item, String status, String executionId, String commandStatus) { return new AssistantToolDtos.DeviceActionResult(item.id, executionId, status, item.deviceReference, item.action, item.value, commandStatus, status, Instant.now(), item.correlationId); }

    private AssistantToolDtos.DeviceActionResult result(DurableProposal item, String status, String executionId, String commandStatus) { return new AssistantToolDtos.DeviceActionResult(item.id, executionId, status, item.deviceReference, item.action, item.value, commandStatus, status, Instant.now(), item.correlationId); }

    private void reauthorize(DurableProposal item, AssistantToolContextService.ContextRecord context) {
        boolean allowed = authorization.resolveOwnerPropertyDevices(context.ownerId(), context.propertyId()).stream()
                .anyMatch(device -> Objects.equals(device.getId(), item.deviceId)
                        && Boolean.TRUE.equals(device.getCanControl())
                        && device.getAllowedCommands() != null
                        && device.getAllowedCommands().contains(item.action)
                        && device.getTechnicalCapabilities() != null
                        && device.getTechnicalCapabilities().stream().map(value -> value.toUpperCase(Locale.ROOT)).toList().contains(item.action));
        if (!allowed) throw new SecurityException("Assistant device authorization changed");
    }

    private record DurableProposal(Long ownerId, Long propertyId, UUID contextId, UUID conversationId, UUID id,
                                   Long deviceId, String roomReference, String deviceReference, String action,
                                   Object value, Instant expiresAt, String correlationId,
                                   AssistantToolDtos.DeviceActionProposalView view) {
        boolean matches(AssistantToolContextService.ContextRecord context, AssistantToolDtos.DeviceActionProposalInput input, String normalizedAction) {
            return Objects.equals(ownerId, context.ownerId()) && Objects.equals(propertyId, context.propertyId())
                    && Objects.equals(contextId, context.contextId()) && Objects.equals(conversationId, input.conversationId())
                    && Objects.equals(roomReference, input.roomReference()) && Objects.equals(deviceReference, input.deviceReference())
                    && Objects.equals(action, normalizedAction) && Objects.equals(value, input.normalizedValue())
                    && Objects.equals(view.capability(), input.capability());
        }
    }

    /* Kept only for source compatibility with older serialized fixtures. */
    private static final class MutableProposal {
        final Long ownerId; final Long propertyId; final UUID contextId; final UUID conversationId; final UUID id; final Long deviceId; final String roomReference; final String deviceReference; final String action; final Object value; final Instant expiresAt; final String correlationId; final AssistantToolDtos.DeviceActionProposalView view; volatile String state = "PROPOSED"; volatile AssistantToolDtos.DeviceActionResult result;
        MutableProposal(Long ownerId, Long propertyId, UUID contextId, UUID conversationId, UUID id, Long deviceId, String roomReference, String deviceReference, String action, Object value, Instant expiresAt, String correlationId, AssistantToolDtos.DeviceActionProposalView view) { this.ownerId=ownerId; this.propertyId=propertyId; this.contextId=contextId; this.conversationId=conversationId; this.id=id; this.deviceId=deviceId; this.roomReference=roomReference; this.deviceReference=deviceReference; this.action=action; this.value=value; this.expiresAt=expiresAt; this.correlationId=correlationId; this.view=view; }
        boolean belongsTo(AssistantToolContextService.ContextRecord context) { return Objects.equals(ownerId, context.ownerId()) && Objects.equals(propertyId, context.propertyId()) && Objects.equals(contextId, context.contextId()); }
        boolean matches(AssistantToolContextService.ContextRecord context, AssistantToolDtos.DeviceActionProposalInput input, String action) { return Objects.equals(ownerId, context.ownerId()) && Objects.equals(propertyId, context.propertyId()) && Objects.equals(contextId, context.contextId()) && Objects.equals(conversationId, input.conversationId()) && Objects.equals(roomReference, input.roomReference()) && Objects.equals(deviceReference, input.deviceReference()) && Objects.equals(this.action, action) && Objects.equals(value, input.normalizedValue()) && Objects.equals(view.capability(), input.capability()); }
        AssistantToolDtos.DeviceActionProposalView view() { return view; }
    }
}
