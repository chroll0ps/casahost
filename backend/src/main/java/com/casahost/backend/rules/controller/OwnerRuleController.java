package com.casahost.backend.rules.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.rules.dto.CreateRuleRequest;
import com.casahost.backend.rules.dto.RuleDetailResponse;
import com.casahost.backend.rules.dto.RuleSummaryResponse;
import com.casahost.backend.rules.dto.UpdateRuleRequest;
import com.casahost.backend.rules.service.RuleService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.List;

@RestController
@RequestMapping("/api/owner/rules")
@RequiredArgsConstructor
@Tag(name = "Owner Rules API", description = "Authorized event-driven Rule configuration for the CASAHOST Owner Web")
@SecurityRequirement(name = "bearerAuth")
public class OwnerRuleController extends BaseController {

    private final RuleService ruleService;

    @GetMapping
    @Operation(summary = "List Rules visible to the current owner")
    public ResponseEntity<List<RuleSummaryResponse>> list(
            @RequestParam(required = false) Long propertyId,
            @RequestParam(required = false) Boolean enabled,
            @RequestParam(required = false) String triggerType,
            @RequestParam(required = false) Long sourceDeviceId) {
        return ResponseEntity.ok(ruleService.list(getCurrentUserId(), propertyId, enabled, triggerType, sourceDeviceId));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get an authorized Rule detail")
    public ResponseEntity<RuleDetailResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(ruleService.get(getCurrentUserId(), id));
    }

    @PostMapping
    @Operation(summary = "Create a Rule configuration")
    public ResponseEntity<RuleDetailResponse> create(@Valid @RequestBody CreateRuleRequest request) {
        RuleDetailResponse created = ruleService.create(getCurrentUserId(), request);
        return ResponseEntity.created(URI.create("/api/owner/rules/" + created.getId())).body(created);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Replace a Rule configuration with optimistic locking")
    public ResponseEntity<RuleDetailResponse> update(@PathVariable Long id,
                                                     @Valid @RequestBody UpdateRuleRequest request) {
        return ResponseEntity.ok(ruleService.update(getCurrentUserId(), id, request));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Archive a Rule configuration")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        ruleService.archive(getCurrentUserId(), id);
        return ResponseEntity.noContent().build();
    }
}
