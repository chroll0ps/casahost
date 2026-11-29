package com.casahost.backend.guestaccess.config;

import jakarta.annotation.PostConstruct;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Configuration for G3A credential primitives. Never logs or serializes the pepper. */
@Getter
@Setter
@ConfigurationProperties(prefix = "casahost.guest-access.g3.pin")
public class GuestAccessCredentialProperties {

    /** Explicit feature switch; default false keeps G3A disabled until a later slice. */
    private boolean enabled = false;

    /** External secret pepper. Deliberately has no default value. */
    private String pepper;

    @PostConstruct
    public void validate() {
        if (enabled && (pepper == null || pepper.isBlank())) {
            throw new IllegalStateException(
                    "casahost.guest-access.g3.pin.pepper must be configured when PIN credentials are enabled");
        }
    }

    public String requirePepper() {
        if (pepper == null || pepper.isBlank()) {
            throw new IllegalStateException("Guest credential PIN pepper is not configured");
        }
        return pepper;
    }
}
