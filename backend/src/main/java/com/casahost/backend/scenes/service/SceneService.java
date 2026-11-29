package com.casahost.backend.scenes.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.DeviceCapabilityValidationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.scenes.dto.*;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneAction;
import com.casahost.backend.scenes.repository.SceneActionRepository;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class SceneService {

    private final SceneRepository sceneRepository;
    private final SceneActionRepository sceneActionRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final DeviceCapabilityRepository deviceCapabilityRepository;
    private final DeviceCapabilityValidationService capabilityValidationService;
    private final SceneActionParameterValidationService parameterValidationService;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public List<SceneSummaryResponse> list(Long userId, Long propertyId, String query, Boolean active) {
        List<Long> propertyIds = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId)
                .toList();
        if (propertyId != null) {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        }
        if (propertyIds.isEmpty()) {
            return List.of();
        }
        String normalizedQuery = query == null || query.isBlank() ? null : query.trim();
        List<Scene> scenes = normalizedQuery == null
                ? sceneRepository.findVisibleScenesWithoutSearch(propertyIds, propertyId, active)
                : sceneRepository.findVisibleScenesWithSearch(propertyIds, propertyId, normalizedQuery, active);
        return scenes
                .stream()
                .map(this::toSummary)
                .toList();
    }

    @Transactional(readOnly = true)
    public SceneDetailResponse get(Long userId, Long sceneId) {
        Scene scene = findVisibleScene(sceneId);
        try {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, scene.getProperty().getId());
        } catch (CustomException ex) {
            if (ex.getStatus() == HttpStatus.NOT_FOUND) {
                throw new CustomException("Scene not found", HttpStatus.NOT_FOUND, "SCENE_NOT_FOUND");
            }
            throw ex;
        }
        return toDetail(scene);
    }

    @Transactional
    public SceneDetailResponse create(Long userId, CreateSceneRequest request) {
        validateSceneName(request.getName());
        Property property = requireSceneManagerProperty(userId, request.getPropertyId());
        List<SceneAction> actions = buildActions(property, request.getActions());
        Scene scene = Scene.builder()
                .property(property)
                .name(request.getName().trim())
                .description(trimToNull(request.getDescription()))
                .iconKey(trimToNull(request.getIconKey()))
                .active(request.getActive() == null || request.getActive())
                .createdBy(userId)
                .build();
        scene.replaceActions(actions);
        Scene saved = sceneRepository.saveAndFlush(scene);
        return toDetail(saved);
    }

    @Transactional
    public SceneDetailResponse update(Long userId, Long sceneId, UpdateSceneRequest request) {
        validateSceneName(request.getName());
        Scene scene = findVisibleScene(sceneId);
        requireSceneManagerProperty(userId, scene.getProperty().getId());
        Property targetProperty = requireSceneManagerProperty(userId, request.getPropertyId());
        if (!Objects.equals(scene.getVersion(), request.getVersion())) {
            throw new CustomException("Scene was changed by another request", HttpStatus.CONFLICT, "SCENE_VERSION_CONFLICT");
        }

        // Validate the complete replacement before changing the managed entity.
        List<SceneAction> actions = buildActions(targetProperty, request.getActions());
        // Flush removal first because executionOrder is unique per scene; doing
        // delete-and-insert in one flush can make Hibernate insert the new row
        // before deleting the old row with the same order.
        List<SceneAction> existingActions = new ArrayList<>(scene.getActions());
        scene.getActions().clear();
        if (!existingActions.isEmpty()) {
            sceneActionRepository.deleteAll(existingActions);
            sceneActionRepository.flush();
        }
        scene.setProperty(targetProperty);
        scene.setName(request.getName().trim());
        scene.setDescription(trimToNull(request.getDescription()));
        scene.setIconKey(trimToNull(request.getIconKey()));
        scene.setActive(request.getActive() == null || request.getActive());
        scene.replaceActions(actions);
        try {
            sceneRepository.saveAndFlush(scene);
        } catch (OptimisticLockingFailureException ex) {
            throw new CustomException("Scene was changed by another request", HttpStatus.CONFLICT, "SCENE_VERSION_CONFLICT");
        }
        return toDetail(scene);
    }

    @Transactional
    public void delete(Long userId, Long sceneId) {
        Scene scene = findVisibleScene(sceneId);
        requireSceneManagerProperty(userId, scene.getProperty().getId());
        scene.setActive(false);
        scene.setDeletedAt(Instant.now());
        try {
            sceneRepository.saveAndFlush(scene);
        } catch (OptimisticLockingFailureException ex) {
            throw new CustomException("Scene was changed by another request", HttpStatus.CONFLICT, "SCENE_VERSION_CONFLICT");
        }
    }

    private Scene findVisibleScene(Long sceneId) {
        return sceneRepository.findActiveById(sceneId)
                .orElseThrow(() -> new CustomException("Scene not found", HttpStatus.NOT_FOUND, "SCENE_NOT_FOUND"));
    }

    private Property requireSceneManagerProperty(Long userId, Long propertyId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        PropertyMembership membership = propertyMembershipRepository
                .findByUserIdAndPropertyIdAndStatus(userId, String.valueOf(propertyId), MembershipStatus.ACTIVE)
                .orElseThrow(() -> new CustomException("Scene management is not permitted for this property", HttpStatus.FORBIDDEN, "SCENE_MANAGEMENT_FORBIDDEN"));
        // OWNER_PRIMARY is the project's explicit property-management role. The
        // legacy OWNER role remains view-eligible through OwnerPropertyAccessService,
        // while OWNER_FAMILY remains view-only; DeviceAuthorizationService is not
        // broadened as part of scene CRUD.
        if (membership.getRole() != PropertyRole.OWNER_PRIMARY) {
            throw new CustomException("Scene management is not permitted for this property", HttpStatus.FORBIDDEN, "SCENE_MANAGEMENT_FORBIDDEN");
        }
        return property;
    }

    private List<SceneAction> buildActions(Property property, List<SceneActionRequest> requests) {
        if (requests == null) {
            return List.of();
        }
        if (requests.size() > 100) {
            throw invalid("A scene may contain at most 100 actions", "SCENE_ACTION_LIMIT_EXCEEDED");
        }
        Set<Integer> orders = new HashSet<>();
        Set<String> duplicateActions = new HashSet<>();
        for (SceneActionRequest request : requests) {
            if (request == null || request.getDeviceId() == null || request.getExecutionOrder() == null
                    || request.getCapabilityCode() == null) {
                throw invalid("Scene action is incomplete", "INVALID_SCENE_ACTION");
            }
            if (request.getExecutionOrder() <= 0) {
                throw invalid("Scene action executionOrder must be positive", "INVALID_SCENE_ACTION_ORDER");
            }
        }
        Set<Long> requestedDeviceIds = requests.stream().map(SceneActionRequest::getDeviceId).collect(Collectors.toSet());
        Map<Long, ControllableDevice> devices = controllableDeviceRepository.findAllById(requestedDeviceIds).stream()
                .collect(Collectors.toMap(ControllableDevice::getId, Function.identity()));
        if (devices.size() != requestedDeviceIds.size()) {
            throw invalid("One or more scene devices do not exist", "SCENE_DEVICE_NOT_FOUND");
        }

        List<SceneAction> actions = new ArrayList<>();
        for (SceneActionRequest request : requests) {
            if (!orders.add(request.getExecutionOrder())) {
                throw invalid("Scene action executionOrder values must be unique", "DUPLICATE_SCENE_ACTION_ORDER");
            }
            ControllableDevice device = devices.get(request.getDeviceId());
            if (device.getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
                throw invalid("Scene actions can reference only active devices", "SCENE_DEVICE_INACTIVE");
            }
            if (!Objects.equals(device.getPropertyId(), property.getId())) {
                throw invalid("Scene action device belongs to another property", "SCENE_DEVICE_PROPERTY_MISMATCH");
            }
            CapabilityCode code = parseCapability(request.getCapabilityCode());
            capabilityValidationService.validateCapabilityForDeviceType(device.getDeviceType(), code);
            DeviceCapability capability = deviceCapabilityRepository
                    .findByControllableDeviceIdAndCapabilityCode(device.getId(), code)
                    .orElseThrow(() -> invalid("Device does not expose capability " + code, "DEVICE_CAPABILITY_NOT_FOUND"));
            capabilityValidationService.validateCapabilityMetadata(
                    code,
                    capability.getValueType(),
                    capability.getMinValue(),
                    capability.getMaxValue(),
                    capability.getAllowedValuesJson());
            JsonNode parameters = parameterValidationService.normalizeAndValidate(code, capability, request.getParameters());
            String parameterJson = writeParameters(parameters);
            String duplicateKey = device.getId() + "|" + code + "|" + parameterJson;
            if (!duplicateActions.add(duplicateKey)) {
                throw invalid("Duplicate scene actions are not allowed", "DUPLICATE_SCENE_ACTION");
            }
            actions.add(SceneAction.builder()
                    .controllableDevice(device)
                    .capabilityCode(code)
                    .parametersJson(parameterJson)
                    .executionOrder(request.getExecutionOrder())
                    .enabled(request.getEnabled() == null || request.getEnabled())
                    .build());
        }
        return actions;
    }

    private CapabilityCode parseCapability(String value) {
        if (value == null || value.isBlank()) {
            throw invalid("Unknown scene capability", "UNSUPPORTED_CAPABILITY");
        }
        String upper = value.trim().toUpperCase(Locale.ROOT);
        if ("SET_ON".equals(upper)) return CapabilityCode.TURN_ON;
        if ("SET_OFF".equals(upper)) return CapabilityCode.TURN_OFF;
        if ("COOL".equals(upper) || "HEAT".equals(upper) || "AUTO".equals(upper)) return CapabilityCode.SET_MODE;
        try {
            return CapabilityCode.valueOf(upper);
        } catch (RuntimeException ex) {
            throw invalid("Unknown scene capability: " + value, "UNSUPPORTED_CAPABILITY");
        }
    }

    private String writeParameters(JsonNode parameters) {
        try {
            return objectMapper.writeValueAsString(parameters);
        } catch (JsonProcessingException ex) {
            throw invalid("Scene action parameters could not be serialized", "INVALID_SCENE_PARAMETERS");
        }
    }

    private SceneSummaryResponse toSummary(Scene scene) {
        List<SceneAction> actions = scene.getActions();
        return SceneSummaryResponse.builder()
                .id(scene.getId())
                .propertyId(scene.getProperty().getId())
                .propertyName(scene.getProperty().getName())
                .name(scene.getName())
                .description(scene.getDescription())
                .iconKey(scene.getIconKey())
                .active(scene.isActive())
                .version(scene.getVersion())
                .actionCount(actions.size())
                .enabledActionCount((int) actions.stream().filter(SceneAction::isEnabled).count())
                .createdAt(scene.getCreatedAt())
                .updatedAt(scene.getUpdatedAt())
                .build();
    }

    private SceneDetailResponse toDetail(Scene scene) {
        List<SceneAction> actions = sceneActionRepository.findBySceneIdOrderByExecutionOrderAsc(scene.getId());
        return SceneDetailResponse.builder()
                .id(scene.getId())
                .propertyId(scene.getProperty().getId())
                .propertyName(scene.getProperty().getName())
                .name(scene.getName())
                .description(scene.getDescription())
                .iconKey(scene.getIconKey())
                .active(scene.isActive())
                .version(scene.getVersion())
                .actions(actions.stream().map(this::toAction).toList())
                .createdAt(scene.getCreatedAt())
                .updatedAt(scene.getUpdatedAt())
                .build();
    }

    private SceneActionResponse toAction(SceneAction action) {
        JsonNode parameters;
        try {
            parameters = objectMapper.readTree(action.getParametersJson());
        } catch (JsonProcessingException ex) {
            parameters = objectMapper.createObjectNode();
        }
        ControllableDevice device = action.getControllableDevice();
        return SceneActionResponse.builder()
                .id(action.getId())
                .deviceId(device.getId())
                .deviceKey(device.getDeviceKey())
                .deviceDisplayName(device.getDisplayName())
                .roomId(device.getRoomId())
                .deviceType(device.getDeviceType())
                .capabilityCode(action.getCapabilityCode())
                .parameters(parameters)
                .executionOrder(action.getExecutionOrder())
                .enabled(action.isEnabled())
                .build();
    }

    private CustomException invalid(String message, String error) {
        return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, error);
    }

    private void validateSceneName(String name) {
        if (name == null || name.isBlank() || name.trim().length() > 120) {
            throw invalid("Scene name is required and must be at most 120 characters", "INVALID_SCENE_NAME");
        }
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
