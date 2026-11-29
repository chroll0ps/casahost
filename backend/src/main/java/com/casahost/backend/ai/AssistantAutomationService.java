package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.ml.gateway.MlContracts.AutomationSpec;
import com.casahost.backend.rules.dto.CreateRuleRequest;
import com.casahost.backend.rules.dto.RuleDetailResponse;
import com.casahost.backend.rules.dto.UpdateRuleRequest;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.service.RuleService;
import com.casahost.backend.scenes.service.SceneService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/** Typed, confirmation-bound adapter; RuleService owns all canonical validation and persistence. */
@Service
public class AssistantAutomationService {
    private final RuleService rules;
    private final SceneService scenes;
    private final ControllableDeviceRepository devices;
    private final AssistantRuntimeStateService runtime;
    private final ObjectMapper mapper;

    public AssistantAutomationService(RuleService rules, SceneService scenes,
                                      ControllableDeviceRepository devices,
                                      AssistantRuntimeStateService runtime, ObjectMapper mapper) {
        this.rules = rules; this.scenes = scenes; this.devices = devices;
        this.runtime = runtime; this.mapper = mapper;
    }

    @Transactional
    public Proposal propose(AssistantToolContextService.ContextRecord context, UUID conversationId,
                            String action, Long ruleId, AutomationSpec spec) {
        if (context == null || conversationId == null || action == null
                || !List.of("CREATE", "UPDATE", "ENABLE", "DISABLE", "DELETE").contains(action)) throw invalid();
        rules.requireManager(context.ownerId(), context.propertyId());
        RuleDetailResponse current = null;
        if (!"CREATE".equals(action)) {
            if (ruleId == null) throw invalid();
            current = rules.get(context.ownerId(), ruleId);
            if (!Objects.equals(current.getPropertyId(), context.propertyId())) throw notFound();
        } else if (ruleId != null) throw invalid();

        CreateRuleRequest draft = null;
        if ("CREATE".equals(action) || "UPDATE".equals(action) || "ENABLE".equals(action) || "DISABLE".equals(action)) {
            if ("CREATE".equals(action) && spec == null) throw invalid();
            if ("UPDATE".equals(action) && (spec == null || !hasChange(spec))) throw invalid();
            draft = draft(context, current, action, spec);
            if (draft.getSceneId() == null || draft.getSourceDeviceId() == null
                    || draft.getName() == null || draft.getName().isBlank()
                    || draft.getTriggerType() == null || draft.getSourceField() == null
                    || draft.getComparisonOperator() == null || draft.getComparisonValue() == null) throw invalid();
            if (current != null && !materiallyDifferent(current, draft)) throw invalid();
            if (!"DISABLE".equals(action)) validateTargetScene(context, draft.getSceneId());
            // This is read-only; confirmation repeats the same canonical validation in RuleService.
            rules.validateDraft(context.ownerId(), ruleId, draft);
        }
        UUID id = UUID.randomUUID();
        Proposal proposal = new Proposal(id, conversationId, context.propertyId(), action, ruleId,
                current == null ? null : current.getVersion(), draft, Instant.now().plusSeconds(120));
        runtime.put("AUTOMATION", id, context.ownerId(), context.propertyId(), context.contextId(), conversationId,
                "PROPOSED", proposal.expiresAt(), "automation:" + id, proposal);
        return proposal;
    }

    @Transactional
    public Result confirm(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        AssistantMutationState state = scoped(context, proposalId);
        Result replay = runtime.readResult(state, Result.class);
        if (replay != null) return replay;
        Proposal proposal = runtime.readPayload(state, Proposal.class);
        if (state.getExpiresAt().isBefore(Instant.now())) {
            Result expired = new Result(proposalId, "EXPIRED", null, null);
            runtime.update(state, "EXPIRED", expired);
            return expired;
        }
        if (!"PROPOSED".equals(state.getStatus())) return new Result(proposalId, state.getStatus(), null, null);
        rules.requireManager(context.ownerId(), context.propertyId());
        RuleDetailResponse current = null;
        if (proposal.ruleId() != null) {
            current = rules.get(context.ownerId(), proposal.ruleId());
            if (!Objects.equals(current.getPropertyId(), context.propertyId())) throw notFound();
            if (!Objects.equals(current.getVersion(), proposal.expectedVersion())) throw conflict();
        }
        RuleDetailResponse saved = null;
        if ("CREATE".equals(proposal.action())) {
            validateTargetScene(context, proposal.draft().getSceneId());
            rules.validateDraft(context.ownerId(), null, proposal.draft());
            saved = rules.create(context.ownerId(), proposal.draft());
        } else if ("DELETE".equals(proposal.action())) {
            rules.archive(context.ownerId(), proposal.ruleId());
        } else {
            if (!"DISABLE".equals(proposal.action())) validateTargetScene(context, proposal.draft().getSceneId());
            rules.validateDraft(context.ownerId(), proposal.ruleId(), proposal.draft());
            UpdateRuleRequest update = updateRequest(proposal.draft(), current.getVersion());
            saved = rules.update(context.ownerId(), proposal.ruleId(), update);
        }
        Result result = new Result(proposalId, "COMPLETED", "automation:" +
                (saved == null ? proposal.ruleId() : saved.getId()), saved == null ? null : saved.getVersion());
        runtime.update(state, "COMPLETED", result);
        return result;
    }

    @Transactional
    public Result cancel(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        AssistantMutationState state = scoped(context, proposalId);
        Result replay = runtime.readResult(state, Result.class);
        if (replay != null) return replay;
        if (!"PROPOSED".equals(state.getStatus())) return new Result(proposalId, state.getStatus(), null, null);
        Result cancelled = new Result(proposalId, "CANCELLED", null, null);
        runtime.update(state, "CANCELLED", cancelled);
        return cancelled;
    }

    private AssistantMutationState scoped(AssistantToolContextService.ContextRecord context, UUID id) {
        AssistantMutationState state = runtime.requireForUpdate(id, context.ownerId(), context.propertyId(), context.contextId());
        if (!"AUTOMATION".equals(state.getKind())) throw notFound();
        return state;
    }

    private CreateRuleRequest draft(AssistantToolContextService.ContextRecord context, RuleDetailResponse current,
                                    String action, AutomationSpec spec) {
        CreateRuleRequest request = new CreateRuleRequest();
        request.setPropertyId(context.propertyId());
        request.setSceneId(spec != null && spec.sceneReference() != null
                ? sceneId(context, spec.sceneReference()) : current == null ? null : current.getSceneId());
        request.setSourceDeviceId(spec != null && spec.sourceDeviceReference() != null
                ? deviceId(context, spec.sourceDeviceReference()) : current == null ? null : current.getSourceDeviceId());
        request.setName(spec != null && spec.name() != null ? spec.name() : current == null ? null : current.getName());
        request.setDescription(current == null ? null : current.getDescription());
        request.setIconKey(current == null ? null : current.getIconKey());
        request.setEnabled("ENABLE".equals(action) ? true : "DISABLE".equals(action) ? false
                : spec != null && spec.enabled() != null ? spec.enabled() : current == null || current.isEnabled());
        request.setTriggerType(spec != null && spec.triggerType() != null
                ? enumValue(RuleTriggerType.class, spec.triggerType()) : current == null ? null : current.getTriggerType());
        request.setSourceField(spec != null && spec.sourceField() != null ? spec.sourceField()
                : current == null ? null : current.getSourceField());
        request.setComparisonOperator(spec != null && spec.comparisonOperator() != null
                ? enumValue(RuleComparisonOperator.class, spec.comparisonOperator())
                : current == null ? null : current.getComparisonOperator());
        request.setComparisonValue(spec != null && spec.comparisonValue() != null
                ? scalar(spec.comparisonValue()) : current == null ? null : current.getComparisonValue());
        request.setResetValue(spec != null && spec.resetValue() != null
                ? scalar(spec.resetValue()) : current == null ? null : current.getResetValue());
        request.setCooldownSeconds(spec != null && spec.cooldownSeconds() != null ? spec.cooldownSeconds()
                : current == null ? 0 : current.getCooldownSeconds());
        // Provider has no arbitrary condition-tree field. Existing canonical tree survives updates unchanged.
        request.setConditionTree(current == null ? null : current.getConditionTree());
        return request;
    }

    private UpdateRuleRequest updateRequest(CreateRuleRequest draft, Long version) {
        UpdateRuleRequest update = new UpdateRuleRequest();
        update.setVersion(version);
        update.setPropertyId(draft.getPropertyId());
        update.setSceneId(draft.getSceneId());
        update.setSourceDeviceId(draft.getSourceDeviceId());
        update.setName(draft.getName());
        update.setDescription(draft.getDescription());
        update.setIconKey(draft.getIconKey());
        update.setEnabled(draft.getEnabled());
        update.setTriggerType(draft.getTriggerType());
        update.setSourceField(draft.getSourceField());
        update.setComparisonOperator(draft.getComparisonOperator());
        update.setComparisonValue(draft.getComparisonValue());
        update.setResetValue(draft.getResetValue());
        update.setConditionTree(draft.getConditionTree());
        update.setCooldownSeconds(draft.getCooldownSeconds());
        return update;
    }

    private Long sceneId(AssistantToolContextService.ContextRecord context, String reference) {
        Long id = typedId(reference, "scene");
        if (id != null) return id; // RuleService validates property, activity and existence.
        var matches = scenes.list(context.ownerId(), context.propertyId(), null, true).stream()
                .filter(scene -> scene.getName().equalsIgnoreCase(reference.trim())).toList();
        if (matches.size() != 1) throw invalid();
        return matches.get(0).getId();
    }

    private void validateTargetScene(AssistantToolContextService.ContextRecord context, Long sceneId) {
        var scene = scenes.get(context.ownerId(), sceneId);
        if (!Objects.equals(scene.getPropertyId(), context.propertyId()) || !scene.isActive()
                || AssistantExistingSceneService.risk(scene.getActions()) == AssistantConfirmationPolicyV3.Decision.BLOCKED)
            throw invalid();
    }

    private Long deviceId(AssistantToolContextService.ContextRecord context, String reference) {
        Long id = typedId(reference, "device");
        if (id != null) return id; // RuleService validates property and capability.
        var matches = devices.findByPropertyId(context.propertyId()).stream()
                .filter(device -> device.getDisplayName().equalsIgnoreCase(reference.trim())).toList();
        if (matches.size() != 1) throw invalid();
        return matches.get(0).getId();
    }

    private Long typedId(String value, String kind) {
        if (value == null || !value.matches(kind + ":[1-9][0-9]*")) return null;
        try { return Long.valueOf(value.substring(kind.length() + 1)); }
        catch (NumberFormatException ex) { throw invalid(); }
    }

    private JsonNode scalar(Object value) {
        if (!(value instanceof String || value instanceof Number || value instanceof Boolean)) throw invalid();
        return mapper.valueToTree(value);
    }

    private <E extends Enum<E>> E enumValue(Class<E> type, String value) {
        try { return Enum.valueOf(type, value); }
        catch (RuntimeException ex) { throw invalid(); }
    }

    private boolean hasChange(AutomationSpec value) {
        return value.name() != null || value.sceneReference() != null || value.sourceDeviceReference() != null
                || value.triggerType() != null || value.sourceField() != null || value.comparisonOperator() != null
                || value.comparisonValue() != null || value.resetValue() != null
                || value.cooldownSeconds() != null || value.enabled() != null;
    }

    private boolean materiallyDifferent(RuleDetailResponse current, CreateRuleRequest draft) {
        return !Objects.equals(current.getSceneId(), draft.getSceneId())
                || !Objects.equals(current.getSourceDeviceId(), draft.getSourceDeviceId())
                || !Objects.equals(current.getName(), draft.getName())
                || current.isEnabled() != Boolean.TRUE.equals(draft.getEnabled())
                || current.getTriggerType() != draft.getTriggerType()
                || !Objects.equals(current.getSourceField(), draft.getSourceField())
                || current.getComparisonOperator() != draft.getComparisonOperator()
                || !Objects.equals(current.getComparisonValue(), draft.getComparisonValue())
                || !Objects.equals(current.getResetValue(), draft.getResetValue())
                || current.getCooldownSeconds() != draft.getCooldownSeconds();
    }

    public record Proposal(UUID proposalId, UUID conversationId, Long propertyId, String action, Long ruleId,
                           Long expectedVersion, CreateRuleRequest draft, Instant expiresAt) { }
    public record Result(UUID proposalId, String status, String automationReference, Long version) { }

    private CustomException invalid() { return new CustomException("Automation request needs a supported, unique target", HttpStatus.UNPROCESSABLE_ENTITY, "ASSISTANT_AUTOMATION_INVALID"); }
    private CustomException notFound() { return new CustomException("Automation not found", HttpStatus.NOT_FOUND, "AUTOMATION_NOT_FOUND"); }
    private CustomException conflict() { return new CustomException("Automation changed since the proposal", HttpStatus.CONFLICT, "AUTOMATION_VERSION_CONFLICT"); }
}
