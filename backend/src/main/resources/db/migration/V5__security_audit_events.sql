-- V5__security_audit_events.sql
-- Security audit trail for authentication, authorization, and session operations

CREATE TABLE IF NOT EXISTS security_audit_events (
    id BIGSERIAL PRIMARY KEY,
    event_type VARCHAR(100) NOT NULL,
    user_id BIGINT,
    user_email VARCHAR(255),
    tenant_id VARCHAR(100),
    client_ip VARCHAR(100),
    user_agent VARCHAR(500),
    correlation_id VARCHAR(100),
    outcome VARCHAR(50) NOT NULL DEFAULT 'SUCCESS',
    details VARCHAR(2000),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
