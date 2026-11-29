package com.casahost.backend.permissions.dto;

import com.casahost.backend.permissions.entity.PermissionEffect;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminOwnerDevicePermissionBatchRequest {
    @NotNull private Long expectedRevision;
    @NotNull @Valid private List<DeviceMutation> permissions;
    private String reason;

    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class DeviceMutation {
        @NotNull private Long deviceId;
        @NotNull private PermissionEffect viewEffect;
        @NotNull private PermissionEffect controlEffect;
        @Valid private List<CommandMutation> commandOverrides;
    }
    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class CommandMutation {
        @NotNull private String capabilityCode;
        @NotNull private PermissionEffect effect;
    }
}
