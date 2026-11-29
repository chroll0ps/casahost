package com.casahost.backend.rules.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.rules.dto.RuleExecutionResponse;
import com.casahost.backend.rules.service.OwnerRuleExecutionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

@RestController
@RequestMapping("/api/owner/rule-executions")
@RequiredArgsConstructor
@Tag(name = "Owner Rule Execution History API", description = "Authorized durable Rule execution history")
@SecurityRequirement(name = "bearerAuth")
public class OwnerRuleExecutionController extends BaseController {

    private final OwnerRuleExecutionService ownerRuleExecutionService;

    @GetMapping
    @Operation(summary = "List authorized Rule execution history")
    public ResponseEntity<Page<RuleExecutionResponse>> list(
            @RequestParam(required = false) Long propertyId,
            @RequestParam(required = false) Long ruleId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(ownerRuleExecutionService.list(getCurrentUserId(), propertyId, ruleId, status,
                from, to, page, limit));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get an authorized Rule execution")
    public ResponseEntity<RuleExecutionResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(ownerRuleExecutionService.get(getCurrentUserId(), id));
    }
}
