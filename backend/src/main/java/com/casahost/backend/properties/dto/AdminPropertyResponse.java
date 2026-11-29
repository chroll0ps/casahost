package com.casahost.backend.properties.dto;

import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminPropertyResponse {
    private Long id;
    private String tenantId;
    private String name;
    private PropertyType type;
    private String address;
    private String city;
    private String country;
    private String photoUrl;
    private String timezone;
    private PropertyStatus status;
    private Long ownerId;
    private String ownerName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
