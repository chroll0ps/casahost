package com.casahost.backend.users.dto;

import com.casahost.backend.users.entity.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Payload used by administrators to provision a user.  Passwords are
 * deliberately not accepted here: owner credentials are provisioned through
 * the activation PIN flow after the account has been created.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminUserCreateRequest {
    @NotBlank(message = "First name is required")
    private String firstName;

    @NotBlank(message = "Last name is required")
    private String lastName;

    @NotBlank(message = "Email is required")
    @Email(message = "Invalid email format")
    private String email;

    private String phone;
    private String address;

    @NotNull(message = "Role is required")
    private Role role;

    private String clientAccountMode;
    private String clientAccountName;
    private String targetTenantId;
}
