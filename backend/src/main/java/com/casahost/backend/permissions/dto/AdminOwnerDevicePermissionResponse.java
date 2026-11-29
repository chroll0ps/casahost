package com.casahost.backend.permissions.dto;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
import com.casahost.backend.rooms.entity.RoomType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

/** Property-scoped, server-authorized read model for the admin owner permissions matrix. */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminOwnerDevicePermissionResponse {
    private Long revision;
    private String storageSemantics;
    private OwnerSummary user;
    private PropertySummary property;
    private List<MembershipSummary> memberships;
    private List<RoomSummary> rooms;
    private List<DeviceSummary> devices;
    private List<ExplicitPermission> permissions;
    private List<AuditSummary> audits;
    private String planDefault;
    private String roleDefault;

    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class OwnerSummary { private Long id; private String name; private String email; private String avatarAssetId; }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class PropertySummary { private Long id; private String name; private String address; private String city; private String status; private String tenantId; }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class MembershipSummary { private Long houseId; private String houseName; private String city; private String role; private boolean active; }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class RoomSummary { private Long id; private Long propertyId; private String name; private RoomType type; }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class DeviceSummary {
        private Long id; private String displayName; private DeviceType deviceType; private String deviceKey;
        private ConfigurationStatus configurationStatus; private Long propertyId; private Long roomId; private String roomName;
        private List<CapabilitySummary> capabilities;
    }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class CapabilitySummary {
        private Long id; private String capabilityCode; private boolean immutable; private boolean systemLocked;
        private PermissionEffect explicitEffect; private PermissionEffect effectiveEffect;
    }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class ExplicitPermission {
        private Long id; private Long userId; private Long controllableDeviceId; private PermissionEffect viewEffect;
        private PermissionEffect controlEffect; private PermissionStatus status; private List<CommandOverride> commandOverrides;
    }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class CommandOverride { private Long id; private String capabilityCode; private PermissionEffect effect; }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class AuditSummary { private String id; private String target; private String timestamp; private String oldDecision; private String newDecision; }
}
