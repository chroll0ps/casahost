package com.casahost.backend.rooms.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.*;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RoomRequest {

    @NotBlank(message = "Room name is required")
    private String name;

    @NotBlank(message = "Room type is required")
    private String type; // LIVING_ROOM, BEDROOM, KITCHEN, BATHROOM, ENTRANCE, OTHER

    @NotNull(message = "Housing ID is required")
    private Long housingId;

    private String boxId;
}
