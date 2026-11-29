package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.scenes.dto.SceneActionResponse;
import com.casahost.backend.scenes.dto.SceneDetailResponse;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.scenes.service.SceneService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/** A typed, Spring-authoritative bridge to the existing canonical scene executor. */
@Service
public class AssistantExistingSceneService {
    private final SceneService scenes;
    private final SceneExecutionService executions;
    private final AssistantRuntimeStateService runtime;

    public AssistantExistingSceneService(SceneService scenes, SceneExecutionService executions,
                                         AssistantRuntimeStateService runtime) {
        this.scenes = scenes;
        this.executions = executions;
        this.runtime = runtime;
    }

    @Transactional
    public Prepared prepare(AssistantToolContextService.ContextRecord context, UUID conversationId, Long sceneId) {
        if (context == null || conversationId == null || sceneId == null) throw invalid("SCENE_REFERENCE_INVALID");
        SceneDetailResponse scene = scopedScene(context, sceneId);
        AssistantConfirmationPolicyV3.Decision risk = risk(scene.getActions());
        if (risk == AssistantConfirmationPolicyV3.Decision.BLOCKED)
            return new Prepared("BLOCKED", null, null, sceneId, scene.getName(), risk.name(), null);
        UUID id = UUID.randomUUID();
        if (risk == AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED) {
            SceneExecutionResponse execution = executions.execute(context.ownerId(), sceneId, "assistant-scene:" + id);
            return new Prepared("SUBMITTED", null, execution.getExecutionId(), sceneId, scene.getName(),
                    risk.name(), null);
        }
        Proposal proposal = new Proposal(id, conversationId, context.propertyId(), sceneId,
                scene.getVersion(), Instant.now().plusSeconds(120));
        runtime.put("SCENE_RUN", id, context.ownerId(), context.propertyId(), context.contextId(), conversationId,
                "PROPOSED", proposal.expiresAt(), "assistant-scene:" + id, proposal);
        return new Prepared("PROPOSED", id, null, sceneId, scene.getName(), risk.name(), proposal.expiresAt());
    }

    @Transactional
    public Result confirm(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        if (!"SCENE_RUN".equals(state.getKind())) throw invalid("SCENE_RUN_NOT_FOUND");
        Result replay = runtime.readResult(state, Result.class);
        if (replay != null) return replay;
        Proposal proposal = runtime.readPayload(state, Proposal.class);
        if (state.getExpiresAt().isBefore(Instant.now())) {
            Result expired = new Result(proposalId, "EXPIRED", null);
            runtime.update(state, "EXPIRED", expired);
            return expired;
        }
        if (!"PROPOSED".equals(state.getStatus())) return new Result(proposalId, state.getStatus(), null);
        SceneDetailResponse scene = scopedScene(context, proposal.sceneId());
        if (!Objects.equals(scene.getVersion(), proposal.expectedVersion())) throw invalid("SCENE_VERSION_CONFLICT");
        if (risk(scene.getActions()) == AssistantConfirmationPolicyV3.Decision.BLOCKED)
            throw invalid("SCENE_RUN_BLOCKED");
        SceneExecutionResponse execution = executions.execute(context.ownerId(), proposal.sceneId(),
                "assistant-scene:" + proposalId);
        Result result = new Result(proposalId, "SUBMITTED", execution.getExecutionId());
        runtime.update(state, "COMPLETED", result);
        return result;
    }

    @Transactional
    public Result cancel(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        if (!"SCENE_RUN".equals(state.getKind())) throw invalid("SCENE_RUN_NOT_FOUND");
        Result replay = runtime.readResult(state, Result.class);
        if (replay != null) return replay;
        if (!"PROPOSED".equals(state.getStatus())) return new Result(proposalId, state.getStatus(), null);
        Result result = new Result(proposalId, "CANCELLED", null);
        runtime.update(state, "CANCELLED", result);
        return result;
    }

    private SceneDetailResponse scopedScene(AssistantToolContextService.ContextRecord context, Long sceneId) {
        SceneDetailResponse scene = scenes.get(context.ownerId(), sceneId);
        if (!Objects.equals(context.propertyId(), scene.getPropertyId()))
            throw new CustomException("Scene not found", HttpStatus.NOT_FOUND, "SCENE_NOT_FOUND");
        return scene;
    }

    static AssistantConfirmationPolicyV3.Decision risk(List<SceneActionResponse> actions) {
        if (actions == null) return AssistantConfirmationPolicyV3.Decision.BLOCKED;
        List<SceneActionResponse> enabled = actions.stream().filter(SceneActionResponse::isEnabled).toList();
        if (enabled.isEmpty()) return AssistantConfirmationPolicyV3.Decision.BLOCKED;
        boolean confirm = false;
        for (SceneActionResponse action : enabled) {
            if (action.getCapabilityCode() == null) return AssistantConfirmationPolicyV3.Decision.BLOCKED;
            var decision = AssistantConfirmationPolicyV3.classifyDevice(action.getCapabilityCode().name(), false, false);
            if (decision == AssistantConfirmationPolicyV3.Decision.BLOCKED) return decision;
            if (decision == AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED) confirm = true;
        }
        return confirm ? AssistantConfirmationPolicyV3.Decision.CONFIRMATION_REQUIRED
                : AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED;
    }

    public record Prepared(String status, UUID proposalId, Long executionId, Long sceneId,
                           String sceneName, String risk, Instant expiresAt) { }
    public record Proposal(UUID proposalId, UUID conversationId, Long propertyId, Long sceneId,
                           Long expectedVersion, Instant expiresAt) { }
    public record Result(UUID proposalId, String status, Long executionId) { }

    private CustomException invalid(String code) {
        return new CustomException("Scene execution cannot be completed", HttpStatus.CONFLICT, code);
    }
}
