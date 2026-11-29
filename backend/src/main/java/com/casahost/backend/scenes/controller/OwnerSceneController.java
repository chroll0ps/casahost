package com.casahost.backend.scenes.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.scenes.dto.CreateSceneRequest;
import com.casahost.backend.scenes.dto.SceneDetailResponse;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.dto.SceneSummaryResponse;
import com.casahost.backend.scenes.dto.UpdateSceneRequest;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.scenes.service.SceneService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.List;

@RestController
@RequestMapping("/api/owner/scenes")
@RequiredArgsConstructor
@Tag(name = "Owner Scenes API", description = "Authorized scene definitions for the CASAHOST Owner Web")
@SecurityRequirement(name = "bearerAuth")
public class OwnerSceneController extends BaseController {

    private final SceneService sceneService;
    private final SceneExecutionService sceneExecutionService;

    @GetMapping
    @Operation(summary = "List scenes visible to the current owner")
    public ResponseEntity<List<SceneSummaryResponse>> list(
            @RequestParam(required = false) Long propertyId,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Boolean active) {
        return ResponseEntity.ok(sceneService.list(getCurrentUserId(), propertyId, q, active));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get an authorized scene detail")
    public ResponseEntity<SceneDetailResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(sceneService.get(getCurrentUserId(), id));
    }

    @PostMapping
    @Operation(summary = "Create a scene definition")
    public ResponseEntity<SceneDetailResponse> create(@Valid @RequestBody CreateSceneRequest request) {
        SceneDetailResponse created = sceneService.create(getCurrentUserId(), request);
        return ResponseEntity.created(URI.create("/api/owner/scenes/" + created.getId())).body(created);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Replace a scene definition with optimistic locking")
    public ResponseEntity<SceneDetailResponse> update(@PathVariable Long id,
                                                       @Valid @RequestBody UpdateSceneRequest request) {
        return ResponseEntity.ok(sceneService.update(getCurrentUserId(), id, request));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Archive a scene definition")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        sceneService.delete(getCurrentUserId(), id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/execute")
    @Operation(summary = "Queue an authorized scene execution")
    public ResponseEntity<SceneExecutionResponse> execute(
            @PathVariable Long id,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey) {
        return ResponseEntity.accepted()
                .body(sceneExecutionService.execute(getCurrentUserId(), id, idempotencyKey));
    }
}
