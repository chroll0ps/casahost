package com.casahost.backend.users.dto;

import com.casahost.backend.users.entity.Role;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Principal-scoped profile representation for Owner clients.
 *
 * This DTO deliberately contains only commercial profile information.  It is
 * not a session, trusted-device, property-membership, or credential DTO.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonInclude(JsonInclude.Include.NON_NULL)
public class OwnerProfileResponse {
    private Long id;
    private String firstName;
    private String lastName;
    private String displayName;
    private String email;
    private String phone;
    private String address;
    private String photoUrl;
    private Role role;
    private String language;
    private String theme;
    private Boolean notificationsEnabled;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
