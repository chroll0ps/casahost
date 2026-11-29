package com.casahost.backend.common.audit;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SecurityAuditEventRepository extends JpaRepository<SecurityAuditEvent, Long> {
    List<SecurityAuditEvent> findByUserIdOrderByCreatedAtDesc(Long userId);
    List<SecurityAuditEvent> findByCorrelationId(String correlationId);
}
