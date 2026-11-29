package com.casahost.backend.guestaccess.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** Registers credential configuration used by G3A primitives and G3B. */
@Configuration
@EnableConfigurationProperties(GuestAccessCredentialProperties.class)
public class GuestAccessCredentialConfig {
}
