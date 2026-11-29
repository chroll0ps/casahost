package com.casahost.backend.rules.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rules.dto.RuleExecutionResponse;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Property-authorized access to durable RuleExecution history. */
@Service
@RequiredArgsConstructor
public class OwnerRuleExecutionService {

    private static final int MAX_PAGE_SIZE = 100;

    private final RuleExecutionRepository ruleExecutionRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public Page<RuleExecutionResponse> list(Long userId, Long propertyId, Long ruleId, String status,
                                            Instant from, Instant to, int page, int limit) {
        List<Long> authorizedPropertyIds = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId)
                .stream().map(Property::getId).toList();
        int safePage = Math.max(0, page);
        int safeLimit = Math.min(Math.max(1, limit), MAX_PAGE_SIZE);
        Pageable pageable = PageRequest.of(safePage, safeLimit,
                Sort.by(Sort.Direction.DESC, "triggeredAt").and(Sort.by(Sort.Direction.DESC, "id")));

        if (authorizedPropertyIds.isEmpty()
                || (propertyId != null && !authorizedPropertyIds.contains(propertyId))) {
            return Page.empty(pageable);
        }
        if (from != null && to != null && from.isAfter(to)) {
            throw invalid("The date range is invalid", "INVALID_RULE_EXECUTION_DATE_RANGE");
        }

        RuleExecutionStatus parsedStatus = parseStatus(status);
        Specification<RuleExecution> specification = (root, query, criteriaBuilder) -> {
            List<jakarta.persistence.criteria.Predicate> predicates = new ArrayList<>();
            predicates.add(root.get("property").get("id").in(authorizedPropertyIds));
            if (propertyId != null) predicates.add(criteriaBuilder.equal(root.get("property").get("id"), propertyId));
            if (ruleId != null) predicates.add(criteriaBuilder.equal(root.get("rule").get("id"), ruleId));
            if (parsedStatus != null) predicates.add(criteriaBuilder.equal(root.get("status"), parsedStatus));
            if (from != null) predicates.add(criteriaBuilder.greaterThanOrEqualTo(root.get("triggeredAt"), from));
            if (to != null) predicates.add(criteriaBuilder.lessThanOrEqualTo(root.get("triggeredAt"), to));
            return criteriaBuilder.and(predicates.toArray(jakarta.persistence.criteria.Predicate[]::new));
        };
        return ruleExecutionRepository.findAll(specification, pageable).map(this::toResponse);
    }

    @Transactional(readOnly = true)
    public RuleExecutionResponse get(Long userId, Long id) {
        RuleExecution execution = ruleExecutionRepository.findWithRelationsById(id)
                .orElseThrow(() -> notFound("Rule execution not found", "RULE_EXECUTION_NOT_FOUND"));
        boolean authorized = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId)
                .anyMatch(execution.getProperty().getId()::equals);
        if (!authorized) throw notFound("Rule execution not found", "RULE_EXECUTION_NOT_FOUND");
        return toResponse(execution);
    }

    private RuleExecutionStatus parseStatus(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return RuleExecutionStatus.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw invalid("Unsupported Rule execution status", "INVALID_RULE_EXECUTION_STATUS");
        }
    }

    private RuleExecutionResponse toResponse(RuleExecution execution) {
        var rule = execution.getRule();
        var property = execution.getProperty();
        return RuleExecutionResponse.builder()
                .id(execution.getId())
                .ruleId(rule == null ? null : rule.getId())
                .ruleName(rule == null ? null : rule.getName())
                .ruleIconKey(rule == null ? null : rule.getIconKey())
                .propertyId(property == null ? null : property.getId())
                .propertyName(property == null ? null : property.getName())
                .triggerType(rule == null ? null : rule.getTriggerType())
                .triggeredAt(execution.getTriggeredAt())
                .triggerSnapshot(safeSnapshot(execution.getSafeTriggerSnapshot()))
                .status(execution.getStatus())
                .sceneExecutionId(execution.getSceneExecution() == null ? null : execution.getSceneExecution().getId())
                .failureCode(execution.getFailureCode())
                .failureMessage(safeFailureMessage(execution.getFailureCode(), execution.getFailureMessage()))
                .startedAt(execution.getStartedAt())
                .completedAt(execution.getCompletedAt())
                .createdAt(execution.getCreatedAt())
                .updatedAt(execution.getUpdatedAt())
                .triggerSequence(execution.getTriggerSequence())
                .build();
    }

    /** Keep only the bounded, documented trigger facts; never leak raw event data. */
    private JsonNode safeSnapshot(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            JsonNode parsed = objectMapper.readTree(raw);
            if (parsed == null || !parsed.isObject()) return null;
            ObjectNode safe = objectMapper.createObjectNode();
            for (String field : List.of("field", "value", "previousValue", "newValue", "expectedValue",
                    "operator", "threshold", "resetThreshold", "deviceId", "deviceKey", "stateRevision",
                    "stateReason", "originType", "conditionResult", "configurationInvalid")) {
                JsonNode value = parsed.get(field);
                if (value != null && (value.isTextual() || value.isNumber() || value.isBoolean())) {
                    safe.set(field, value);
                }
            }
            JsonNode leaves = parsed.get("evaluatedLeaves");
            if (leaves != null && leaves.isArray()) {
                var safeLeaves = objectMapper.createArrayNode();
                int count = 0;
                for (JsonNode leaf : leaves) {
                    if (count++ >= 32 || leaf == null || !leaf.isObject()) break;
                    ObjectNode safeLeaf = objectMapper.createObjectNode();
                    for (String field : List.of("sourceType", "sourceDeviceId", "field", "operator",
                            "expectedValue", "actualValue", "result")) {
                        JsonNode value = leaf.get(field);
                        if (value != null && (value.isTextual() || value.isNumber() || value.isBoolean())) {
                            safeLeaf.set(field, value);
                        }
                    }
                    safeLeaves.add(safeLeaf);
                }
                safe.set("evaluatedLeaves", safeLeaves);
            }
            return safe;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String safeFailureMessage(String code, String ignoredMessage) {
        if (code == null && ignoredMessage == null) return null;
        if ("COOLDOWN_ACTIVE".equals(code)) return "The Rule cooldown suppressed this trigger.";
        if ("CONDITIONS_NOT_MET".equals(code)) return "The Rule conditions were not met.";
        if ("CONDITION_VALUE_UNAVAILABLE".equals(code)) return "A Rule condition value was unavailable.";
        if ("CONDITION_CONFIGURATION_INVALID".equals(code)) return "The Rule condition configuration is invalid.";
        if ("CONTROLLER_NOT_READY".equals(code)) return "The controller was not ready.";
        if (code != null && code.startsWith("RULE_NO_LONGER")) return "The Rule changed before it could run.";
        if (code != null && code.startsWith("SCENE_EXECUTION")) return "The linked scene could not be completed.";
        return "The Rule action could not be completed.";
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message, HttpStatus.BAD_REQUEST, code);
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }
}
