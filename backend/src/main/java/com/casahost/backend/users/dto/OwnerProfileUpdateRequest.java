package com.casahost.backend.users.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Explicit allow-list for self-service Owner profile changes.
 *
 * Unknown fields are rejected instead of being silently ignored.  In
 * particular this prevents callers from believing that role, email, status,
 * or security fields are accepted by the profile contract.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = false)
public class OwnerProfileUpdateRequest {

    @JsonIgnore
    private final Map<String, JsonNode> unknownFields = new LinkedHashMap<>();

    @Size(max = 100, message = "First name must be 100 characters or fewer")
    private String firstName;

    @Size(max = 100, message = "Last name must be 100 characters or fewer")
    private String lastName;

    @Size(max = 40, message = "Phone number must be 40 characters or fewer")
    @Pattern(regexp = "^[+0-9()\\-. ]*$", message = "Phone number contains unsupported characters")
    private String phone;

    @Size(max = 10, message = "Language must be 10 characters or fewer")
    @Pattern(regexp = "^[A-Za-z]{2,10}([_-][A-Za-z]{2,10})?$", message = "Language must use a valid language code")
    private String language;

    /**
     * Spring's shared ObjectMapper intentionally ignores unknown properties for
     * legacy contracts.  Capture them here so this security-sensitive
     * allow-list can reject role/status/email/password and any future field
     * instead of silently accepting it.
     */
    @JsonAnySetter
    public void captureUnknownField(String name, JsonNode value) {
        unknownFields.put(name, value);
    }

    @JsonIgnore
    public boolean hasUnknownFields() {
        return !unknownFields.isEmpty();
    }
}
