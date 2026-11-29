package com.casahost.backend.scenes.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class UpdateSceneRequest {
    @NotNull
    private Long propertyId;

    @NotBlank
    @Size(max = 120)
    private String name;

    @Size(max = 1000)
    private String description;

    @Size(max = 50)
    private String iconKey;

    private Boolean active = Boolean.TRUE;

    @NotNull
    @PositiveOrZero
    private Long version;

    @NotNull
    @Size(max = 100)
    @Valid
    private List<@Valid SceneActionRequest> actions = new ArrayList<>();
}
