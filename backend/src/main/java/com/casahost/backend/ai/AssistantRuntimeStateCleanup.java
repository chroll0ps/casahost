package com.casahost.backend.ai;

import com.casahost.backend.ai.repository.AssistantContextStateRepository;
import com.casahost.backend.ai.repository.AssistantConversationStateRepository;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;

/** Bounded, idempotent cleanup for temporary assistant runtime state. */
@Component
public class AssistantRuntimeStateCleanup {
    private final AssistantRuntimeStateService runtime;
    private final AssistantContextStateRepository contexts;
    private final AssistantConversationStateRepository conversations;

    public AssistantRuntimeStateCleanup(AssistantRuntimeStateService runtime,
                                        AssistantContextStateRepository contexts,
                                        AssistantConversationStateRepository conversations) {
        this.runtime = runtime; this.contexts = contexts; this.conversations = conversations;
    }

    @Scheduled(fixedDelayString = "${casahost.assistant.cleanup-interval-ms:60000}")
    public void cleanup() {
        Instant now = Instant.now();
        runtime.cleanup(now, 100);
        contexts.findTop500ByExpiresAtBeforeOrderByExpiresAtAsc(now).forEach(context -> contexts.deleteById(context.getId()));
        conversations.deleteByUpdatedAtBefore(now.minusSeconds(86400));
    }
}
