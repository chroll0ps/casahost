package com.casahost.backend.common.controller;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * A deliberately empty authenticated probe for development latency
 * isolation. It is profile-gated so it cannot become a production business
 * endpoint and performs no database, MQTT, or application work.
 */
@Profile({"dev", "test", "local"})
@RestController
@RequestMapping("/api/dev/perf")
public class DevPerformanceController {

    @GetMapping("/ping")
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    public ResponseEntity<Void> ping() {
        return ResponseEntity.noContent().build();
    }
}
