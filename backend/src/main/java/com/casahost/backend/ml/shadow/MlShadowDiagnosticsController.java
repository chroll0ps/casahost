package com.casahost.backend.ml.shadow;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Dev/internal diagnostics only. Shadow rows are never exposed through Owner APIs. */
@Profile({"dev", "test", "local"})
@RestController
@RequestMapping("/api/internal/ml/shadow")
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
@RequiredArgsConstructor
public class MlShadowDiagnosticsController {
    private final MlShadowService shadowService;
    private final MlShadowAssignmentRepository assignmentRepository;
    private final MlShadowProperties properties;

    @PostMapping("/assignments")
    public ResponseEntity<MlShadowAssignment> create(@Valid @RequestBody CreateAssignmentRequest request) {
        return ResponseEntity.ok(shadowService.createAssignment(request.propertyId(), request.modelFamily(),
                request.modelComponent(), request.modelVersion(), request.featureVersion(),
                request.taxonomyVersion(), request.decisionPolicyVersion()));
    }

    @PostMapping("/assignments/{assignmentId}/start")
    public ResponseEntity<MlShadowAssignment> start(@PathVariable Long assignmentId) {
        return ResponseEntity.ok(shadowService.startAssignment(assignmentId));
    }

    @PostMapping("/assignments/{assignmentId}/pause")
    public ResponseEntity<MlShadowAssignment> pause(@PathVariable Long assignmentId) {
        return ResponseEntity.ok(shadowService.pauseAssignment(assignmentId));
    }

    @GetMapping("/properties/{propertyId}/assignments/{assignmentId}/report")
    public ResponseEntity<MlShadowReport> report(@PathVariable Long propertyId, @PathVariable Long assignmentId) {
        return ResponseEntity.ok(shadowService.report(propertyId, assignmentId));
    }

    @PostMapping("/properties/{propertyId}/assignments/{assignmentId}/evaluate")
    public ResponseEntity<MlShadowReport> evaluate(@PathVariable Long propertyId, @PathVariable Long assignmentId) {
        return ResponseEntity.ok(shadowService.evaluateAndPersistQualification(propertyId, assignmentId));
    }

    @GetMapping("/properties/{propertyId}/assignments")
    public ResponseEntity<List<MlShadowAssignment>> assignments(@PathVariable Long propertyId) {
        return ResponseEntity.ok(assignmentRepository.findByPropertyIdOrderByCreatedAtDesc(propertyId));
    }

    @PostMapping("/commands/{requestId}/observe")
    public ResponseEntity<String> observe(@PathVariable @NotBlank String requestId,
                                          @RequestHeader(value = "X-Correlation-ID", required = false) String correlationId) {
        if (!properties.isEnabled()) return ResponseEntity.accepted().body("SHADOW_DISABLED");
        shadowService.observeSuccessfulManualCommand(requestId, correlationId);
        return ResponseEntity.accepted().body("SHADOW_OBSERVATION_ACCEPTED");
    }

    public record CreateAssignmentRequest(Long propertyId, @NotBlank String modelFamily,
                                          @NotBlank String modelComponent, @NotBlank String modelVersion,
                                          String featureVersion, String taxonomyVersion,
                                          String decisionPolicyVersion) { }
}
