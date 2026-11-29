package com.casahost.backend.devices.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceResponse {
    private Long id;
    private String name;
    private String type;
    private String status;
    private LocalDateTime lastSignal;
    private Long housingId;
    private Long roomId;
    private String boxId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
