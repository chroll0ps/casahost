package com.casahost.backend.rules.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rules.dto.CreateRuleRequest;
import com.casahost.backend.rules.dto.RuleDetailResponse;
import com.casahost.backend.rules.dto.RuleSummaryResponse;
import com.casahost.backend.rules.dto.UpdateRuleRequest;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleConditionState;
import com.casahost.backend.rules.entity.RuleRuntimeState;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.casahost.backend.rules.repository.RuleRepository;
import com.casahost.backend.rules.repository.RuleRuntimeStateRepository;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class RuleService {

    private static final int MAX_COOLDOWN_SECONDS = 604_800;

    private final RuleRepository ruleRepository;
    private final RuleRuntimeStateRepository ruleRuntimeStateRepository;
    private final SceneRepository sceneRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final UserRepository userRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final ObjectMapper objectMapper;
    private RuleRealtimeEventService ruleRealtimeEventService;
    private RuleConditionTreeValidator conditionTreeValidator;

    /** Optional setter keeps focused C1 unit tests independent of realtime fanout. */
    @Autowired(required = false)
    public void setRuleRealtimeEventService(RuleRealtimeEventService service) {
        this.ruleRealtimeEventService = service;
    }

    @Autowired(required = false)
    public void setConditionTreeValidator(RuleConditionTreeValidator validator) {
        this.conditionTreeValidator = validator;
    }

    @Transactional(readOnly = true)
    public List<RuleSummaryResponse> list(Long userId, Long propertyId, Boolean enabled,
                                          String triggerType, Long sourceDeviceId) {
        List<Long> propertyIds = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId)
                .toList();
        if (propertyId != null) {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        }
        if (propertyIds.isEmpty()) return List.of();

        RuleTriggerType parsedTrigger = parseTriggerType(triggerType);
        return ruleRepository.findVisible(propertyIds, propertyId, enabled, parsedTrigger, sourceDeviceId)
                .stream()
                .map(this::toSummary)
                .toList();
    }

    @Transactional(readOnly = true)
    public RuleDetailResponse get(Long userId, Long ruleId) {
        Rule rule = findVisible(ruleId);
        ensureViewable(userId, rule);
        return toDetail(rule);
    }

    /** Read-only preflight for confirmation-bound clients; create/update still validate again in their transaction. */
    @Transactional(readOnly = true)
    public void validateDraft(Long userId, Long ruleId, CreateRuleRequest request) {
        if (request == null) throw invalid("Rule request is required", "INVALID_RULE_REQUEST");
        validateName(request);
        if (ruleId != null) {
            Rule existing = findVisible(ruleId);
            requireManagerProperty(userId, existing.getProperty().getId());
            if (!Objects.equals(existing.getProperty().getId(), request.getPropertyId()))
                throw notFound("Rule not found", "RULE_NOT_FOUND");
        }
        Property property = requireManagerProperty(userId, request.getPropertyId());
        resolveSceneForProperty(request.getSceneId(), property);
        ControllableDevice sourceDevice = resolveSourceDevice(request.getSourceDeviceId(), property);
        validateConditionTree(request.getConditionTree(), property);
        validateTrigger(request.getTriggerType(), request.getSourceField(), request.getComparisonOperator(),
                request.getComparisonValue(), request.getResetValue(), sourceDevice, request.getCooldownSeconds());
    }

    @Transactional(readOnly = true)
    public void requireManager(Long userId, Long propertyId) {
        requireManagerProperty(userId, propertyId);
    }

    @Transactional
    public RuleDetailResponse create(Long userId, CreateRuleRequest request) {
        if (request == null) {
            throw invalid("Rule request is required", "INVALID_RULE_REQUEST");
        }
        validateName(request);
        Property property = requireManagerProperty(userId, request.getPropertyId());
        Scene scene = resolveSceneForProperty(request.getSceneId(), property);
        ControllableDevice sourceDevice = resolveSourceDevice(request.getSourceDeviceId(), property);
        String conditionTree = validateConditionTree(request.getConditionTree(), property);
        ValidatedTrigger trigger = validateTrigger(request.getTriggerType(), request.getSourceField(),
                request.getComparisonOperator(), request.getComparisonValue(), request.getResetValue(), sourceDevice,
                request.getCooldownSeconds());
        User actor = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("Authenticated owner was not found", HttpStatus.UNAUTHORIZED,
                        "USER_NOT_FOUND"));

        Rule rule = Rule.builder()
                .property(property)
                .scene(scene)
                .sourceDevice(sourceDevice)
                .name(request.getName().trim())
                .description(trimToNull(request.getDescription()))
                .iconKey(trimToNull(request.getIconKey()))
                .enabled(!Boolean.FALSE.equals(request.getEnabled()))
                .triggerType(request.getTriggerType())
                .sourceField(trigger.definition().canonicalField())
                .comparisonOperator(request.getComparisonOperator())
                .comparisonValue(trigger.comparisonValue())
                .resetValue(trigger.resetValue())
                .conditionTree(conditionTree)
                .valueType(trigger.definition().valueType())
                .cooldownSeconds(trigger.cooldownSeconds())
                .createdByUser(actor)
                .build();
        Rule saved = ruleRepository.saveAndFlush(rule);

        // C1 reserves a durable baseline row but deliberately creates no
        // RuleExecution and starts no listeners or workers.
        ruleRuntimeStateRepository.saveAndFlush(RuleRuntimeState.builder()
                .rule(saved)
                .conditionState(RuleConditionState.UNKNOWN)
                .triggerSequence(0L)
                .lastProcessedStateRevision(0L)
                .configurationVersion(saved.getVersion())
                .build());
        if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleAfterCommit(saved);
        return toDetail(saved);
    }

    @Transactional
    public RuleDetailResponse update(Long userId, Long ruleId, UpdateRuleRequest request) {
        if (request == null) {
            throw invalid("Rule request is required", "INVALID_RULE_REQUEST");
        }
        validateName(request);
        Rule rule = findVisible(ruleId);
        requireManagerProperty(userId, rule.getProperty().getId());
        if (!Objects.equals(rule.getVersion(), request.getVersion())) {
            throw conflict("Rule was changed by another request", "RULE_VERSION_CONFLICT");
        }

        // Runtime condition memory is tied to the trigger configuration, not
        // to the Owner-facing optimistic-lock version.  Capture the values
        // before applying the edit so a later evaluator never mixes an old
        // state with a new predicate.
        Long previousPropertyId = rule.getProperty() == null ? null : rule.getProperty().getId();
        Long previousSceneId = rule.getScene() == null ? null : rule.getScene().getId();
        Long previousSourceDeviceId = rule.getSourceDevice() == null ? null : rule.getSourceDevice().getId();
        RuleTriggerType previousTriggerType = rule.getTriggerType();
        String previousSourceField = rule.getSourceField();
        RuleComparisonOperator previousOperator = rule.getComparisonOperator();
        String previousComparisonValue = rule.getComparisonValue();
        String previousResetValue = rule.getResetValue();
        String previousConditionTree = rule.getConditionTree();
        boolean previousEnabled = rule.isEnabled();

        Property property = requireManagerProperty(userId, request.getPropertyId());
        Scene scene = resolveSceneForProperty(request.getSceneId(), property);
        ControllableDevice sourceDevice = resolveSourceDevice(request.getSourceDeviceId(), property);
        String conditionTree = validateConditionTree(request.getConditionTree(), property);
        ValidatedTrigger trigger = validateTrigger(request.getTriggerType(), request.getSourceField(),
                request.getComparisonOperator(), request.getComparisonValue(), request.getResetValue(), sourceDevice,
                request.getCooldownSeconds());

        rule.setProperty(property);
        rule.setScene(scene);
        rule.setSourceDevice(sourceDevice);
        rule.setName(request.getName().trim());
        rule.setDescription(trimToNull(request.getDescription()));
        rule.setIconKey(trimToNull(request.getIconKey()));
        rule.setEnabled(!Boolean.FALSE.equals(request.getEnabled()));
        rule.setTriggerType(request.getTriggerType());
        rule.setSourceField(trigger.definition().canonicalField());
        rule.setComparisonOperator(request.getComparisonOperator());
        rule.setComparisonValue(trigger.comparisonValue());
        rule.setResetValue(trigger.resetValue());
        rule.setConditionTree(conditionTree);
        rule.setValueType(trigger.definition().valueType());
        rule.setCooldownSeconds(trigger.cooldownSeconds());
        try {
            Rule saved = ruleRepository.saveAndFlush(rule);
            if (runtimeBaselineMustReset(previousPropertyId, previousSceneId, previousSourceDeviceId, previousTriggerType,
                    previousSourceField, previousOperator, previousComparisonValue, previousResetValue,
                    previousEnabled, previousConditionTree, saved)) {
                resetRuntimeBaseline(saved);
            }
            if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleAfterCommit(saved);
            return toDetail(saved);
        } catch (OptimisticLockingFailureException ex) {
            throw conflict("Rule was changed by another request", "RULE_VERSION_CONFLICT");
        }
    }

    @Transactional
    public void archive(Long userId, Long ruleId) {
        Rule rule = findVisible(ruleId);
        requireManagerProperty(userId, rule.getProperty().getId());
        rule.setEnabled(false);
        rule.setDeletedAt(Instant.now());
        try {
            ruleRepository.saveAndFlush(rule);
            resetRuntimeBaseline(rule);
            if (ruleRealtimeEventService != null) ruleRealtimeEventService.emitRuleAfterCommit(rule);
        } catch (OptimisticLockingFailureException ex) {
            throw conflict("Rule was changed by another request", "RULE_VERSION_CONFLICT");
        }
    }

    private boolean runtimeBaselineMustReset(Long previousPropertyId, Long previousSceneId, Long previousSourceDeviceId,
                                             RuleTriggerType previousTriggerType, String previousSourceField,
                                             RuleComparisonOperator previousOperator, String previousComparisonValue,
                                             String previousResetValue, boolean previousEnabled,
                                             String previousConditionTree, Rule saved) {
        return previousEnabled != saved.isEnabled()
                || !Objects.equals(previousPropertyId, saved.getProperty() == null ? null : saved.getProperty().getId())
                || !Objects.equals(previousSceneId, saved.getScene() == null ? null : saved.getScene().getId())
                || !Objects.equals(previousSourceDeviceId,
                saved.getSourceDevice() == null ? null : saved.getSourceDevice().getId())
                || previousTriggerType != saved.getTriggerType()
                || !Objects.equals(previousSourceField, saved.getSourceField())
                || previousOperator != saved.getComparisonOperator()
                || !Objects.equals(previousComparisonValue, saved.getComparisonValue())
                || !Objects.equals(previousResetValue, saved.getResetValue())
                || !Objects.equals(previousConditionTree, saved.getConditionTree());
    }

    /** Reset the durable evaluator baseline without touching Rule.version. */
    private void resetRuntimeBaseline(Rule rule) {
        ruleRuntimeStateRepository.findByRuleId(rule.getId()).ifPresent(runtime -> {
            runtime.setConditionState(RuleConditionState.UNKNOWN);
            runtime.setLastObservedValue(null);
            runtime.setLastEvaluatedAt(null);
            runtime.setLastTriggeredAt(null);
            runtime.setLastProcessedStateRevision(0L);
            runtime.setConfigurationVersion(rule.getVersion());
            ruleRuntimeStateRepository.saveAndFlush(runtime);
        });
    }

    private Rule findVisible(Long ruleId) {
        return ruleRepository.findVisibleById(ruleId)
                .orElseThrow(() -> notFound("Rule not found", "RULE_NOT_FOUND"));
    }

    private void ensureViewable(Long userId, Rule rule) {
        try {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, rule.getProperty().getId());
        } catch (CustomException ex) {
            if (ex.getStatus() == HttpStatus.NOT_FOUND) {
                throw notFound("Rule not found", "RULE_NOT_FOUND");
            }
            throw ex;
        }
    }

    private Property requireManagerProperty(Long userId, Long propertyId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        PropertyMembership membership = propertyMembershipRepository
                .findByUserIdAndPropertyIdAndStatus(userId, String.valueOf(propertyId), MembershipStatus.ACTIVE)
                .orElseThrow(() -> new CustomException("Rule management is not permitted for this property",
                        HttpStatus.FORBIDDEN, "RULE_MANAGEMENT_FORBIDDEN"));
        if (membership.getRole() != PropertyRole.OWNER_PRIMARY) {
            throw new CustomException("Rule management is not permitted for this property", HttpStatus.FORBIDDEN,
                    "RULE_MANAGEMENT_FORBIDDEN");
        }
        return property;
    }

    private Scene resolveSceneForProperty(Long sceneId, Property property) {
        Scene scene = sceneRepository.findActiveById(sceneId)
                .orElseThrow(() -> notFound("Scene not found", "SCENE_NOT_FOUND"));
        if (!scene.isActive() || scene.getDeletedAt() != null || scene.getProperty() == null
                || !Objects.equals(scene.getProperty().getId(), property.getId())) {
            throw notFound("Scene not found", "SCENE_NOT_FOUND");
        }
        return scene;
    }

    private ControllableDevice resolveSourceDevice(Long deviceId, Property property) {
        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> notFound("Device not found", "DEVICE_NOT_FOUND"));
        if (!Objects.equals(device.getPropertyId(), property.getId())) {
            throw notFound("Device not found", "DEVICE_NOT_FOUND");
        }
        if (device.getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
            throw invalid("Rule source device must be active", "RULE_SOURCE_DEVICE_INACTIVE");
        }
        return device;
    }

    private ValidatedTrigger validateTrigger(RuleTriggerType triggerType, String sourceField,
                                             RuleComparisonOperator operator, JsonNode comparisonValue,
                                             JsonNode resetValue, ControllableDevice sourceDevice,
                                             Integer cooldownSeconds) {
        if (triggerType == null) throw invalid("Rule trigger type is required", "INVALID_RULE_TRIGGER_TYPE");
        if (sourceField == null || sourceField.isBlank()) {
            throw invalid("Rule source field is required", "INVALID_RULE_SOURCE_FIELD");
        }
        if (operator == null) throw invalid("Rule comparison operator is required", "INVALID_RULE_OPERATOR");
        if (comparisonValue == null || comparisonValue.isNull()) {
            throw invalid("Rule comparison value is required", "INVALID_RULE_VALUE");
        }
        int cooldown = cooldownSeconds == null ? 0 : cooldownSeconds;
        if (cooldown < 0 || cooldown > MAX_COOLDOWN_SECONDS) {
            throw invalid("Rule cooldown must be between 0 and 604800 seconds", "INVALID_RULE_COOLDOWN");
        }

        RuleTriggerFieldRegistry.Definition definition = RuleTriggerFieldRegistry.find(triggerType, sourceField)
                .orElseThrow(() -> invalid("Rule source field is not supported", "UNSUPPORTED_RULE_SOURCE_FIELD"));

        if (triggerType == RuleTriggerType.TELEMETRY_THRESHOLD) {
            if (!definition.supportsDeviceType(sourceDevice.getDeviceType())
                    || definition.requiredCapability() == null || sourceDevice.getCapabilities() == null || sourceDevice.getCapabilities().stream()
                    .map(DeviceCapability::getCapabilityCode)
                    .noneMatch(definition.requiredCapability()::equals)) {
                throw invalid("Source device does not expose the selected telemetry field",
                        "RULE_SOURCE_FIELD_NOT_SUPPORTED");
            }
            if (!isNumericOperator(operator)) {
                throw invalid("Telemetry thresholds require a numeric comparison operator",
                        "INVALID_RULE_OPERATOR");
            }
        } else if (!definition.supportsDeviceType(sourceDevice.getDeviceType())) {
            throw invalid("Source device does not provide the selected state field",
                    "RULE_SOURCE_FIELD_NOT_SUPPORTED");
        } else if (definition.valueType() == RuleValueType.ENUM && !isEqualityOperator(operator)) {
            throw invalid("Enum device state fields require EQ or NEQ", "INVALID_RULE_OPERATOR");
        }

        String normalizedComparison = canonicalizeValue(definition, comparisonValue);
        String normalizedReset = null;
        if (resetValue != null && !resetValue.isNull()) {
            if (definition.valueType() != RuleValueType.NUMBER) {
                throw invalid("Reset threshold is supported only for numeric Rule fields",
                        "INVALID_RULE_RESET_VALUE");
            }
            normalizedReset = canonicalizeValue(definition, resetValue);
            validateResetDirection(operator, new BigDecimal(normalizedComparison), new BigDecimal(normalizedReset));
        }
        return new ValidatedTrigger(definition, normalizedComparison, normalizedReset, cooldown);
    }

    private String canonicalizeValue(RuleTriggerFieldRegistry.Definition definition, JsonNode value) {
        return switch (definition.valueType()) {
            case NUMBER -> {
                if (!value.isNumber()) throw invalid("Rule value must be numeric", "INVALID_RULE_VALUE");
                BigDecimal decimal = value.decimalValue();
                if (decimal.scale() > 12 || decimal.precision() > 24) {
                    throw invalid("Rule numeric value is out of range", "INVALID_RULE_VALUE");
                }
                yield decimal.stripTrailingZeros().toPlainString();
            }
            case BOOLEAN -> {
                if (!value.isBoolean()) throw invalid("Rule value must be boolean", "INVALID_RULE_VALUE");
                yield Boolean.toString(value.booleanValue());
            }
            case ENUM -> {
                String normalized;
                if (value.isBoolean()) {
                    normalized = value.booleanValue() ? "ON" : "OFF";
                } else if (value.isTextual()) {
                    normalized = value.textValue().trim().toUpperCase(Locale.ROOT);
                } else {
                    throw invalid("Rule value must be one of the supported values",
                            "INVALID_RULE_VALUE");
                }
                if (!definition.supportsEnumValue(normalized)) {
                    throw invalid("Rule value is not supported for this field", "INVALID_RULE_VALUE");
                }
                yield normalized;
            }
        };
    }

    private void validateResetDirection(RuleComparisonOperator operator, BigDecimal trigger, BigDecimal reset) {
        boolean valid = switch (operator) {
            case GT, GTE -> reset.compareTo(trigger) < 0;
            case LT, LTE -> reset.compareTo(trigger) > 0;
            case EQ, NEQ -> false;
        };
        if (!valid) {
            throw invalid("Reset threshold must move away from the trigger threshold",
                    "INVALID_RULE_RESET_DIRECTION");
        }
    }

    private boolean isNumericOperator(RuleComparisonOperator operator) {
        return operator == RuleComparisonOperator.GT || operator == RuleComparisonOperator.GTE
                || operator == RuleComparisonOperator.LT || operator == RuleComparisonOperator.LTE;
    }

    private boolean isEqualityOperator(RuleComparisonOperator operator) {
        return operator == RuleComparisonOperator.EQ || operator == RuleComparisonOperator.NEQ;
    }

    private RuleTriggerType parseTriggerType(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return RuleTriggerType.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw invalid("Unsupported Rule trigger type", "INVALID_RULE_TRIGGER_TYPE");
        }
    }

    private void validateName(CreateRuleRequest request) {
        if (request == null || request.getName() == null || request.getName().isBlank()) {
            throw invalid("Rule name is required", "INVALID_RULE_NAME");
        }
    }

    private RuleSummaryResponse toSummary(Rule rule) {
        return RuleSummaryResponse.builder()
                .id(rule.getId())
                .propertyId(rule.getProperty().getId())
                .propertyName(rule.getProperty().getName())
                .sceneId(rule.getScene().getId())
                .sceneName(rule.getScene().getName())
                .sceneIconKey(rule.getScene().getIconKey())
                .sourceDeviceId(rule.getSourceDevice().getId())
                .sourceDeviceKey(rule.getSourceDevice().getDeviceKey())
                .sourceDeviceName(rule.getSourceDevice().getDisplayName())
                .name(rule.getName())
                .description(rule.getDescription())
                .iconKey(rule.getIconKey())
                .enabled(rule.isEnabled())
                .triggerType(rule.getTriggerType())
                .sourceField(rule.getSourceField())
                .comparisonOperator(rule.getComparisonOperator())
                .comparisonValue(readValue(rule.getComparisonValue()))
                .resetValue(readNullableValue(rule.getResetValue()))
                .valueType(rule.getValueType())
                .cooldownSeconds(rule.getCooldownSeconds())
                .version(rule.getVersion())
                .createdAt(rule.getCreatedAt())
                .updatedAt(rule.getUpdatedAt())
                .build();
    }

    private RuleDetailResponse toDetail(Rule rule) {
        return RuleDetailResponse.builder()
                .id(rule.getId())
                .propertyId(rule.getProperty().getId())
                .propertyName(rule.getProperty().getName())
                .sceneId(rule.getScene().getId())
                .sceneName(rule.getScene().getName())
                .sceneIconKey(rule.getScene().getIconKey())
                .sourceDeviceId(rule.getSourceDevice().getId())
                .sourceDeviceKey(rule.getSourceDevice().getDeviceKey())
                .sourceDeviceName(rule.getSourceDevice().getDisplayName())
                .name(rule.getName())
                .description(rule.getDescription())
                .iconKey(rule.getIconKey())
                .enabled(rule.isEnabled())
                .triggerType(rule.getTriggerType())
                .sourceField(rule.getSourceField())
                .comparisonOperator(rule.getComparisonOperator())
                .comparisonValue(readValue(rule.getComparisonValue()))
                .resetValue(readNullableValue(rule.getResetValue()))
                .conditionTree(readNullableTree(rule.getConditionTree()))
                .valueType(rule.getValueType())
                .cooldownSeconds(rule.getCooldownSeconds())
                .version(rule.getVersion())
                .createdAt(rule.getCreatedAt())
                .updatedAt(rule.getUpdatedAt())
                .build();
    }

    private JsonNode readValue(String value) {
        try {
            return objectMapper.readTree(value);
        } catch (JsonProcessingException ex) {
            return objectMapper.getNodeFactory().textNode(value);
        }
    }

    private JsonNode readNullableValue(String value) {
        return value == null ? null : readValue(value);
    }

    private JsonNode readNullableTree(String value) {
        return value == null ? null : readValue(value);
    }

    /** Validate and canonicalize the optional C2C tree with one source batch. */
    private String validateConditionTree(JsonNode input, Property property) {
        RuleConditionTreeValidator validator = conditionTreeValidator == null
                ? new RuleConditionTreeValidator(objectMapper) : conditionTreeValidator;
        RuleConditionTreeValidator.ValidationResult result = validator.validate(input);
        if (!result.present()) return null;

        List<Long> sourceIds = result.leaves().stream().map(RuleConditionTreeValidator.Leaf::sourceDeviceId)
                .distinct().toList();
        Collection<ControllableDevice> devices = controllableDeviceRepository.findAllById(sourceIds);
        java.util.Map<Long, ControllableDevice> deviceMap = devices.stream()
                .collect(java.util.stream.Collectors.toMap(ControllableDevice::getId, d -> d, (left, right) -> left));
        for (RuleConditionTreeValidator.Leaf leaf : result.leaves()) {
            ControllableDevice device = deviceMap.get(leaf.sourceDeviceId());
            if (device == null || !Objects.equals(device.getPropertyId(), property.getId())
                    || device.getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
                throw invalid("Condition source device is not active in this property",
                        "RULE_CONDITION_SOURCE_INVALID");
            }
            RuleTriggerFieldRegistry.Definition definition = leaf.definition();
            if (!definition.supportsDeviceType(device.getDeviceType())) {
                throw invalid("Condition field is not supported by the source device",
                        "RULE_CONDITION_FIELD_NOT_SUPPORTED");
            }
            if (leaf.sourceType() == com.casahost.backend.rules.entity.RuleConditionSourceType.TELEMETRY
                    && (definition.requiredCapability() == null || device.getCapabilities() == null
                    || device.getCapabilities().stream().filter(Objects::nonNull).map(DeviceCapability::getCapabilityCode)
                    .noneMatch(definition.requiredCapability()::equals))) {
                throw invalid("Condition telemetry field is not exposed by the source device",
                        "RULE_CONDITION_FIELD_NOT_SUPPORTED");
            }
        }
        return result.canonicalJson();
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code);
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }

    private CustomException conflict(String message, String code) {
        return new CustomException(message, HttpStatus.CONFLICT, code);
    }

    private record ValidatedTrigger(RuleTriggerFieldRegistry.Definition definition,
                                    String comparisonValue,
                                    String resetValue,
                                    int cooldownSeconds) {
    }
}
