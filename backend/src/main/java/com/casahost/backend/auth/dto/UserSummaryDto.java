package com.casahost.backend.auth.dto;

import com.casahost.backend.users.entity.Role;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserSummaryDto {
    private Long id;
    private String firstName;
    private String lastName;
    private String email;
    private String phone;
    private String photoUrl;
    private Role role;
    private String language;
    private String theme;
}
