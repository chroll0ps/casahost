package com.casahost.backend.e2e;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Test-only delivery sink for the real temporary-code authentication flow.
 * The code is held in memory for the lifetime of the isolated E2E process and
 * is never logged or persisted to an operational table.
 */
@Component
@Profile("e2e")
public class E2eOwnerCodeMailbox {
    private final Map<String, String> codes = new ConcurrentHashMap<>();

    public void put(String challengeId, String code) {
        codes.put(challengeId, code);
    }

    public String get(String challengeId) {
        return codes.get(challengeId);
    }

    public void clear() {
        codes.clear();
    }
}
