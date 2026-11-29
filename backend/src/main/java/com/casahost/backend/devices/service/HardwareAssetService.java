package com.casahost.backend.devices.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.HardwareAssetPageResponse;
import com.casahost.backend.devices.dto.HardwareAssetRequest;
import com.casahost.backend.devices.dto.HardwareAssetResponse;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.HardwareAsset;
import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.devices.entity.HardwareAssetType;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.HardwareAssetRepository;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.repository.TenantRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.HashMap;
import java.util.Collection;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.time.ZoneId;
import java.time.LocalDateTime;
import java.time.Duration;
import java.time.Instant;

@Service
@RequiredArgsConstructor
public class HardwareAssetService {
    private static final String MAC_PATTERN = "(?i)^([0-9a-f]{2}:){5}[0-9a-f]{2}$";

    private final HardwareAssetRepository repository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final PropertyRepository propertyRepository;
    private final TenantRepository tenantRepository;
    private final SecurityAuditService securityAuditService;

    @Transactional(readOnly = true)
    public HardwareAssetPageResponse search(String search, HardwareAssetType type, HardwareAssetStatus status, Long propertyId, Pageable pageable) {
        // Property filtering is applied after the join-aware page only when requested. The default inventory
        // path remains a true database page; property-scoped controller lists use the dedicated endpoint.
        Page<HardwareAsset> page = repository.search(normalize(search), type, status, propertyId, pageable);
        List<HardwareAssetResponse> content = toResponses(page.getContent());
        return HardwareAssetPageResponse.builder()
                .content(content)
                .page(page.getNumber())
                .size(page.getSize())
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .first(page.isFirst())
                .last(page.isLast())
                .counts(counts())
                .build();
    }

    @Transactional(readOnly = true)
    public HardwareAssetResponse get(Long id) {
        return toResponse(repository.findById(id).orElseThrow(() -> notFound(id)));
    }

    @Transactional(readOnly = true)
    public List<HardwareAssetResponse> available(HardwareAssetType type) {
        if (type == null || !type.isControllerCapable()) return List.of();
        return toResponses(repository.findAvailableForController(type, HardwareAssetStatus.IN_STOCK));
    }

    @Transactional
    public HardwareAssetResponse create(HardwareAssetRequest request, String correlationId) {
        validate(request);
        String uid = normalizeRequired(request.getHardwareUid());
        repository.findByHardwareUidIgnoreCase(uid).ifPresent(existing -> {
            throw conflict("A hardware asset with UID '" + uid + "' already exists.", "DUPLICATE_HARDWARE_UID");
        });
        validateMacUniqueness(request.getMacAddress(), null);
        HardwareAsset asset = apply(new HardwareAsset(), request);
        asset.setHardwareUid(uid);
        asset.setStatus(HardwareAssetStatus.IN_STOCK);
        HardwareAsset saved = repository.save(asset);
        audit("HARDWARE_ASSET_CREATED", saved, correlationId, "Created physical hardware asset " + saved.getHardwareUid());
        return toResponse(saved);
    }

    @Transactional
    public HardwareAssetResponse update(Long id, HardwareAssetRequest request, String correlationId) {
        validate(request);
        HardwareAsset asset = repository.findById(id).orElseThrow(() -> notFound(id));
        String uid = normalizeRequired(request.getHardwareUid());
        repository.findByHardwareUidIgnoreCase(uid).filter(existing -> !existing.getId().equals(id)).ifPresent(existing -> {
            throw conflict("A hardware asset with UID '" + uid + "' already exists.", "DUPLICATE_HARDWARE_UID");
        });
        validateMacUniqueness(request.getMacAddress(), id);
        HardwareAssetStatus oldStatus = asset.getStatus();
        apply(asset, request);
        asset.setHardwareUid(uid);
        if (request.getStatus() != null && request.getStatus() != oldStatus) {
            validateTransition(asset, request.getStatus());
            asset.setStatus(request.getStatus());
        } else {
            asset.setStatus(oldStatus);
        }
        HardwareAsset saved = repository.save(asset);
        audit("HARDWARE_ASSET_UPDATED", saved, correlationId, "Updated physical hardware asset " + saved.getHardwareUid());
        return toResponse(saved);
    }

    @Transactional
    public HardwareAssetResponse transition(Long id, HardwareAssetStatus target, String correlationId) {
        if (target == null) throw new CustomException("Lifecycle status is required", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_STATUS");
        HardwareAsset asset = repository.findById(id).orElseThrow(() -> notFound(id));
        validateTransition(asset, target);
        asset.setStatus(target);
        HardwareAsset saved = repository.save(asset);
        audit("HARDWARE_ASSET_" + target.name(), saved, correlationId, "Moved physical hardware asset to " + target);
        return toResponse(saved);
    }

    @Transactional
    public void delete(Long id, String correlationId) {
        HardwareAsset asset = repository.findById(id).orElseThrow(() -> notFound(id));
        if (controllerNodeRepository.findByHardwareAssetId(id).isPresent() || asset.getStatus() == HardwareAssetStatus.INSTALLED) {
            throw conflict("Installed hardware cannot be deleted. Retire or unassign it first.", "HARDWARE_ASSET_DEPLOYED");
        }
        repository.delete(asset);
        audit("HARDWARE_ASSET_DELETED", asset, correlationId, "Deleted physical hardware asset " + asset.getHardwareUid());
    }

    public HardwareAsset requireAvailableCompatible(Long id, com.casahost.backend.devices.entity.ControllerNodeType controllerType) {
        HardwareAsset asset = repository.findById(id).orElseThrow(() -> new CustomException("Hardware asset not found", HttpStatus.NOT_FOUND, "HARDWARE_ASSET_NOT_FOUND"));
        if (asset.getStatus() != HardwareAssetStatus.IN_STOCK) throw conflict("Hardware asset is not available for assignment.", "HARDWARE_ASSET_NOT_AVAILABLE");
        if (!asset.getHardwareType().isCompatibleWith(controllerType)) throw new CustomException("Hardware asset is not compatible with this controller type.", HttpStatus.UNPROCESSABLE_ENTITY, "HARDWARE_ASSET_INCOMPATIBLE");
        if (controllerNodeRepository.findByHardwareAssetId(id).isPresent()) throw conflict("Hardware asset is already assigned to a controller.", "HARDWARE_ASSET_ALREADY_ASSIGNED");
        return asset;
    }

    public void assign(HardwareAsset asset, ControllerNode node, String correlationId) {
        asset.setStatus(HardwareAssetStatus.INSTALLED);
        node.setHardwareAsset(asset);
        node.setHardwareAssignedAt(java.time.LocalDateTime.now());
        audit("HARDWARE_ASSET_ASSIGNED", asset, correlationId, "Assigned physical asset to controller " + node.getId());
    }

    public void unassign(ControllerNode node, HardwareAssetStatus nextStatus, String correlationId) {
        HardwareAsset asset = node.getHardwareAsset();
        if (asset == null) return;
        asset.setStatus(nextStatus);
        node.setHardwareAsset(null);
        node.setHardwareAssignedAt(null);
        audit("HARDWARE_ASSET_UNASSIGNED", asset, correlationId, "Unassigned physical asset from controller " + node.getId());
    }

    private HardwareAssetResponse toResponse(HardwareAsset asset) {
        ControllerNode node = controllerNodeRepository.findByHardwareAssetId(asset.getId()).orElse(null);
        Property property = node == null ? null : propertyRepository.findById(node.getPropertyId()).orElse(null);
        String clientAccountName = property == null ? null : tenantRepository.findById(property.getTenantId()).map(Tenant::getName).orElse(null);
        List<HardwareAssetResponse.AssociatedDeviceResponse> associatedDevices = node == null
                ? List.of()
                : controllableDeviceRepository.findByControllerNodeIdIn(List.of(node.getId())).stream()
                .map(device -> HardwareAssetResponse.AssociatedDeviceResponse.builder()
                        .id(device.getId())
                        .displayName(device.getDisplayName())
                        .deviceType(device.getDeviceType().name())
                        .build())
                .toList();
        return toResponse(asset, node, property,
                node == null ? 0L : controllableDeviceRepository.countByControllerNodeId(node.getId()),
                associatedDevices,
                node == null ? null : controllerOperationalStateRepository.findByControllerNodeId(node.getId()).orElse(null),
                clientAccountName);
    }

    private List<HardwareAssetResponse> toResponses(Collection<HardwareAsset> assets) {
        if (assets.isEmpty()) return List.of();
        List<Long> assetIds = assets.stream().map(HardwareAsset::getId).toList();
        List<ControllerNode> nodes = controllerNodeRepository.findByHardwareAssetIdIn(assetIds);
        Map<Long, ControllerNode> nodesByAsset = nodes.stream().filter(node -> node.getHardwareAsset() != null).collect(Collectors.toMap(node -> node.getHardwareAsset().getId(), Function.identity(), (left, right) -> left));
        Map<Long, Property> propertiesById = propertyRepository.findAllById(nodes.stream().map(ControllerNode::getPropertyId).toList()).stream().collect(Collectors.toMap(Property::getId, Function.identity(), (left, right) -> left));
        Map<String, Tenant> tenantsById = tenantRepository.findAllById(propertiesById.values().stream().map(Property::getTenantId).distinct().toList()).stream().collect(Collectors.toMap(Tenant::getId, Function.identity(), (left, right) -> left));
        Map<Long, Long> deviceCounts = new HashMap<>();
        Map<Long, List<HardwareAssetResponse.AssociatedDeviceResponse>> associatedDevices = new HashMap<>();
        if (!nodes.isEmpty()) {
            List<Long> nodeIds = nodes.stream().map(ControllerNode::getId).toList();
            controllableDeviceRepository.countByControllerNodeIds(nodeIds).forEach(row -> deviceCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue()));
            controllableDeviceRepository.findByControllerNodeIdIn(nodeIds).forEach(device -> associatedDevices.computeIfAbsent(device.getControllerNodeId(), ignored -> new java.util.ArrayList<>()).add(HardwareAssetResponse.AssociatedDeviceResponse.builder().id(device.getId()).displayName(device.getDisplayName()).deviceType(device.getDeviceType().name()).build()));
        }
        Map<Long, ControllerOperationalState> operationalStates = nodes.isEmpty()
                ? Map.of()
                : controllerOperationalStateRepository.findByControllerNodeIdIn(nodes.stream().map(ControllerNode::getId).toList()).stream()
                .collect(Collectors.toMap(ControllerOperationalState::getControllerNodeId, Function.identity(), (left, right) -> left));
        return assets.stream().map(asset -> {
            ControllerNode node = nodesByAsset.get(asset.getId());
            Property property = node == null ? null : propertiesById.get(node.getPropertyId());
            return toResponse(asset, node, property, node == null ? 0L : deviceCounts.getOrDefault(node.getId(), 0L), node == null ? List.of() : associatedDevices.getOrDefault(node.getId(), List.of()), node == null ? null : operationalStates.get(node.getId()), tenantName(property, tenantsById));
        }).toList();
    }

    private HardwareAssetResponse toResponse(HardwareAsset asset, ControllerNode node, Property property, long associatedDeviceCount, List<HardwareAssetResponse.AssociatedDeviceResponse> associatedDevices, ControllerOperationalState operationalState, String clientAccountName) {
        return HardwareAssetResponse.builder()
                .id(asset.getId()).assetName(asset.getAssetName()).hardwareType(asset.getHardwareType())
                .model(asset.getModel()).manufacturer(asset.getManufacturer()).hardwareUid(asset.getHardwareUid())
                .serialNumber(asset.getHardwareUid()).macAddress(asset.getMacAddress()).firmwareVersion(asset.getFirmwareVersion())
                .hardwareRevision(asset.getHardwareRevision()).status(asset.getStatus()).notes(asset.getNotes())
                .purchaseDate(asset.getPurchaseDate()).vendor(asset.getVendor()).purchaseReference(asset.getPurchaseReference())
                .cost(asset.getCost()).createdAt(asset.getCreatedAt()).updatedAt(asset.getUpdatedAt())
                .controllerNodeId(node == null ? null : node.getId()).controllerName(node == null ? null : node.getName())
                .propertyId(node == null ? null : node.getPropertyId()).propertyName(property == null ? null : property.getName())
                .tenantId(property == null ? null : property.getTenantId()).clientAccountName(clientAccountName).assignedAt(node == null ? null : node.getHardwareAssignedAt())
                .controllerAvailability(operationalState == null ? null : operationalState.getAvailabilityStatus().name())
                .lastSeenAt(operationalState == null || operationalState.getLastSeenAt() == null ? null : LocalDateTime.ofInstant(operationalState.getLastSeenAt(), ZoneId.systemDefault()))
                .uptimeSeconds(uptimeSeconds(operationalState))
                .associatedDeviceCount(associatedDeviceCount)
                .desiredConfigurationVersion(node == null ? null : node.getConfigurationVersion())
                .appliedConfigurationVersion(operationalState == null ? null : operationalState.getAppliedConfigurationVersion())
                .associatedDevices(associatedDevices)
                .build();
    }

    private Long uptimeSeconds(ControllerOperationalState operationalState) {
        if (operationalState == null || operationalState.getCreatedAt() == null || operationalState.getAvailabilityStatus() != com.casahost.backend.execution.entity.ControllerAvailability.ONLINE) return null;
        return Math.max(0L, Duration.between(operationalState.getCreatedAt(), Instant.now()).getSeconds());
    }

    private String tenantName(Property property, Map<String, Tenant> tenantsById) {
        if (property == null) return null;
        Tenant tenant = tenantsById.get(property.getTenantId());
        return tenant == null ? null : tenant.getName();
    }

    private HardwareAssetPageResponse.HardwareAssetCounts counts() {
        return HardwareAssetPageResponse.HardwareAssetCounts.builder()
                .total(repository.count()).inStock(repository.countByStatus(HardwareAssetStatus.IN_STOCK))
                .installed(repository.countByStatus(HardwareAssetStatus.INSTALLED))
                .maintenance(repository.countByStatus(HardwareAssetStatus.MAINTENANCE))
                .retired(repository.countByStatus(HardwareAssetStatus.RETIRED)).build();
    }

    private HardwareAsset apply(HardwareAsset asset, HardwareAssetRequest request) {
        asset.setAssetName(request.getAssetName().trim()); asset.setHardwareType(request.getHardwareType());
        asset.setModel(trim(request.getModel())); asset.setManufacturer(trim(request.getManufacturer()));
        asset.setMacAddress(normalizeMac(request.getMacAddress())); asset.setFirmwareVersion(trim(request.getFirmwareVersion()));
        asset.setHardwareRevision(trim(request.getHardwareRevision())); asset.setNotes(trim(request.getNotes()));
        asset.setPurchaseDate(request.getPurchaseDate()); asset.setVendor(trim(request.getVendor()));
        asset.setPurchaseReference(trim(request.getPurchaseReference())); asset.setCost(request.getCost());
        return asset;
    }

    private void validate(HardwareAssetRequest request) {
        if (request.getHardwareType() == null) throw new CustomException("Hardware type is required", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_HARDWARE_TYPE");
        if (request.getHardwareUid() == null || request.getHardwareUid().isBlank()) throw new CustomException("Serial / Hardware UID is required", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_HARDWARE_UID");
        if (request.getMacAddress() != null && !request.getMacAddress().isBlank() && !request.getMacAddress().trim().matches(MAC_PATTERN)) throw new CustomException("MAC address must use AA:BB:CC:DD:EE:FF format.", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_MAC_ADDRESS");
    }

    private void validateMacUniqueness(String mac, Long id) {
        String normalized = normalizeMac(mac); if (normalized == null) return;
        repository.findByMacAddressIgnoreCase(normalized).filter(existing -> id == null || !existing.getId().equals(id)).ifPresent(existing -> { throw conflict("A hardware asset with this MAC address already exists.", "DUPLICATE_MAC_ADDRESS"); });
    }

    private void validateTransition(HardwareAsset asset, HardwareAssetStatus target) {
        boolean assigned = controllerNodeRepository.findByHardwareAssetId(asset.getId()).isPresent();
        if (target == HardwareAssetStatus.INSTALLED && !assigned) throw new CustomException("Only deployed hardware can be marked INSTALLED.", HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_HARDWARE_LIFECYCLE");
        if (target == HardwareAssetStatus.IN_STOCK && assigned) throw conflict("Unassign the hardware before returning it to stock.", "HARDWARE_ASSET_DEPLOYED");
        if (asset.getStatus() == HardwareAssetStatus.RETIRED && target != HardwareAssetStatus.RETIRED) throw new CustomException("Retired hardware cannot return to service.", HttpStatus.UNPROCESSABLE_ENTITY, "RETIRED_HARDWARE_IMMUTABLE");
        if (target == HardwareAssetStatus.RETIRED && assigned) throw conflict("Unassign the hardware before retiring it.", "HARDWARE_ASSET_DEPLOYED");
    }

    private void audit(String event, HardwareAsset asset, String correlationId, String message) {
        securityAuditService.recordEvent(event, asset.getId(), null, null, null, null, correlationId, "SUCCESS", message);
    }

    private CustomException notFound(Long id) { return new CustomException("Hardware asset " + id + " not found", HttpStatus.NOT_FOUND, "HARDWARE_ASSET_NOT_FOUND"); }
    private CustomException conflict(String message, String code) { return new CustomException(message, HttpStatus.CONFLICT, code); }
    private String normalizeRequired(String value) { return value.trim(); }
    private String normalize(String value) { return value == null || value.isBlank() ? "" : value.trim(); }
    private String trim(String value) { return value == null || value.isBlank() ? null : value.trim(); }
    private String normalizeMac(String value) { return value == null || value.isBlank() ? null : value.trim().toUpperCase(Locale.ROOT); }
}
