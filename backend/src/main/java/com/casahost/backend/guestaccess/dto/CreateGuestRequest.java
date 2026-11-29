package com.casahost.backend.guestaccess.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateGuestRequest {
    @NotBlank
    @Size(max = 120)
    private String displayName;

    @Email
    @Size(max = 254)
    private String email;

    @Size(max = 50)
    private String phone;

    @Size(max = 1000)
    private String notes;
}
