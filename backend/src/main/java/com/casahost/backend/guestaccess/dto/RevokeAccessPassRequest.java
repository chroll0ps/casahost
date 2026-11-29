package com.casahost.backend.guestaccess.dto;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class RevokeAccessPassRequest {
    @Size(max = 500)
    private String reason;
}
