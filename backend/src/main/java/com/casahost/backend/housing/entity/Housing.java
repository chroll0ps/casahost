package com.casahost.backend.housing.entity;

import lombok.*;

import java.time.LocalDateTime;

/**
 * @deprecated Legacy non-persistence domain model. Replaced by com.casahost.backend.properties.entity.Property.
 */
@Deprecated
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Housing {
    private Long id;
    private String name;
    private String type;
    private String address;
    private String city;
    private String country;
    private String photoUrl;
    private String status;
    private Long ownerId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
