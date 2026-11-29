package com.casahost.backend.scenes.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.dto.SceneExecutionSummaryResponse;
import com.casahost.backend.scenes.service.SceneExecutionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.data.domain.Page;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RequestParam;

@RestController
@RequestMapping("/api/owner/scene-executions")
@RequiredArgsConstructor
@Tag(name = "Owner Scene Executions API", description = "Authorized scene execution status")
@SecurityRequirement(name = "bearerAuth")
public class OwnerSceneExecutionController extends BaseController {

    private final SceneExecutionService sceneExecutionService;

    @GetMapping
    @Operation(summary = "List authorized Owner scene execution history")
    public ResponseEntity<Page<SceneExecutionSummaryResponse>> list(
            @RequestParam(required = false) Long propertyId,
            @RequestParam(required = false) Long sceneId,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(sceneExecutionService.list(getCurrentUserId(), propertyId, sceneId, status, page, limit));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get an authorized scene execution")
    public ResponseEntity<SceneExecutionResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(sceneExecutionService.get(getCurrentUserId(), id));
    }
}
