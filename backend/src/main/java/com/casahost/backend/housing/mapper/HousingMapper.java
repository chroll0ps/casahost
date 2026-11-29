package com.casahost.backend.housing.mapper;

import com.casahost.backend.housing.dto.HousingResponse;
import com.casahost.backend.properties.entity.Property;
import org.springframework.stereotype.Component;

@Component
public class HousingMapper {

    public HousingResponse toResponse(Property property) {
        if (property == null) return null;
        return HousingResponse.builder()
                .id(property.getId())
                .name(property.getName())
                .type(property.getType() != null ? property.getType().name() : "VILLA")
                .address(property.getAddress())
                .city(property.getCity())
                .country(property.getCountry())
                .photoUrl(property.getPhotoUrl())
                .status(property.getStatus() != null ? property.getStatus().name() : "ACTIVE")
                .ownerId(property.getOwnerId())
                .createdAt(property.getCreatedAt())
                .updatedAt(property.getUpdatedAt())
                .build();
    }
}
