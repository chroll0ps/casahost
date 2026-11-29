package com.casahost.backend.scenes.dto;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class SceneActionRequest {
    @NotNull
    private Long deviceId;

    @NotNull
    private String capabilityCode;

    private JsonNode parameters;

    @NotNull
    @Positive
    private Integer executionOrder;

    private Boolean enabled = Boolean.TRUE;
}
