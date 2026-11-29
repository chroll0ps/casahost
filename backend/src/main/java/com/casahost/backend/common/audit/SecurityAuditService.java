package com.casahost.backend.common.audit;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
public class SecurityAuditService {

    private final SecurityAuditEventRepository repository;

    @Transactional
    public void recordEvent(
            String eventType,
            Long userId,
            String userEmail,
            String tenantId,
            String clientIp,
            String userAgent,
            String correlationId,
            String outcome,
            String details
    ) {
        log.info("SECURITY AUDIT: type={} user={} outcome={} correlationId={}", eventType, userEmail, outcome, correlationId);
        try {
            SecurityAuditEvent event = SecurityAuditEvent.builder()
                    .eventType(eventType)
                    .userId(userId)
                    .userEmail(userEmail)
                    .tenantId(tenantId)
                    .clientIp(clientIp)
                    .userAgent(userAgent)
                    .correlationId(correlationId)
                    .outcome(outcome)
                    .details(details)
                    .build();
            repository.save(event);
        } catch (Exception e) {
            log.warn("Failed to persist security audit event: {}", e.getMessage());
        }
    }
}
