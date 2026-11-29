package com.casahost.backend.rooms.dto;

import com.casahost.backend.rooms.entity.RoomType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminRoomResponse {
    private Long id;
    private Long propertyId;
    private String name;
    private RoomType type;
    private String boxId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
