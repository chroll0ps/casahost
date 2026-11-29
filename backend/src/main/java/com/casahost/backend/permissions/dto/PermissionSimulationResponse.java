package com.casahost.backend.permissions.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PermissionSimulationResponse {
    private String decision; // ALLOW / DENY
    private String source; // PROPERTY_MEMBERSHIP, ROOM_POLICY, DEVICE_POLICY, DEVICE_CAPABILITY, SYSTEM_SAFETY, USER_DEVICE_PERMISSION, ROLE_BASELINE
    private String reasonCode;
    private String reason;
    private Boolean canView;
    private Boolean canControl;
    private List<String> allowedCommands;
    private List<DiagnosticTraceStep> diagnosticTrace;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DiagnosticTraceStep {
        private String stepName;
        private Boolean passed;
        private String description;
        private String code;
    }
}
