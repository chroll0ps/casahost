package com.casahost.backend.rooms.dto;

import lombok.*;
import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RoomResponse {
    private Long id;
    private String name;
    private String type;
    private Long housingId;
    private String boxId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
