package com.casahost.backend.execution.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ControllerConfigRepublishResponse {
    private Long controllerNodeId;
    private String controllerKey;
    private Long configurationVersion;
    private boolean published;
}
