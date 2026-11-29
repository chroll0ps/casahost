package com.casahost.backend.auth.service;

import com.casahost.backend.auth.entity.ChallengeStatus;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
public class ChallengeSseEmitterService {

    private final Map<String, SseEmitter> emitters = new ConcurrentHashMap<>();

    public SseEmitter createEmitter(String challengeId) {
        SseEmitter emitter = new SseEmitter(180_000L); // 3 minutes timeout
        emitters.put(challengeId, emitter);

        emitter.onCompletion(() -> emitters.remove(challengeId));
        emitter.onTimeout(() -> emitters.remove(challengeId));
        emitter.onError(e -> emitters.remove(challengeId));

        try {
            // Initial connect event - ZERO sensitive information
            emitter.send(SseEmitter.event()
                    .name("INIT")
                    .data(Map.of("challengeId", challengeId, "status", ChallengeStatus.PENDING.name())));
        } catch (IOException e) {
            emitters.remove(challengeId);
        }

        return emitter;
    }

    public void emitChallengeStatus(String challengeId, ChallengeStatus status) {
        SseEmitter emitter = emitters.get(challengeId);
        if (emitter != null) {
            try {
                // STRICT SECURITY CONTRACT: Emits ONLY safe status lifecycle name - ZERO tokens, ZERO cookies, ZERO keys
                emitter.send(SseEmitter.event()
                        .name("CHALLENGE_STATUS")
                        .data(Map.of(
                                "challengeId", challengeId,
                                "status", status.name()
                        )));
                if (status == ChallengeStatus.CONSUMED || status == ChallengeStatus.EXPIRED || status == ChallengeStatus.REJECTED) {
                    emitter.complete();
                    emitters.remove(challengeId);
                }
            } catch (IOException e) {
                log.warn("Failed to send SSE status for challenge {}: {}", challengeId, e.getMessage());
                emitters.remove(challengeId);
            }
        }
    }
}
