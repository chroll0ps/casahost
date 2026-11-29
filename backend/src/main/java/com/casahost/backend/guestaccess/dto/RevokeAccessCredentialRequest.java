package com.casahost.backend.guestaccess.dto;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** Optional bounded lifecycle reason; no credential material is accepted. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class RevokeAccessCredentialRequest {

    @Size(max = 500, message = "reason must be at most 500 characters")
    private String reason;
}
