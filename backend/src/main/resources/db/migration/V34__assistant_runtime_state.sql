-- M10-R15.12.1: durable assistant authorization, proposal and workflow state.
-- Only typed, bounded product state is stored.  Prompt text, provider
-- payloads and model reasoning are intentionally excluded.
CREATE TABLE assistant_context_state (
    id UUID PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    property_id BIGINT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    correlation_id VARCHAR(128),
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    version BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX idx_assistant_context_expiry
    ON assistant_context_state(expires_at);
CREATE INDEX idx_assistant_context_scope
    ON assistant_context_state(owner_id, property_id);

CREATE TABLE assistant_conversation_state (
    id UUID PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    property_id BIGINT NOT NULL,
    context_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT fk_assistant_conversation_context
        FOREIGN KEY (context_id) REFERENCES assistant_context_state(id) ON DELETE CASCADE,
    CONSTRAINT fk_assistant_conversation_property
        FOREIGN KEY (property_id) REFERENCES housings(id)
);

CREATE INDEX idx_assistant_conversation_scope
    ON assistant_conversation_state(owner_id, property_id);

CREATE TABLE assistant_mutation_state (
    id UUID PRIMARY KEY,
    kind VARCHAR(32) NOT NULL,
    owner_id BIGINT NOT NULL,
    property_id BIGINT NOT NULL,
    context_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    status VARCHAR(48) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    idempotency_key VARCHAR(160) NOT NULL UNIQUE,
    payload_json TEXT NOT NULL,
    result_json TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    version BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX idx_assistant_mutation_expiry
    ON assistant_mutation_state(expires_at);
CREATE INDEX idx_assistant_mutation_scope
    ON assistant_mutation_state(owner_id, property_id, conversation_id);
CREATE INDEX idx_assistant_mutation_status
    ON assistant_mutation_state(status);
CREATE INDEX idx_assistant_mutation_context
    ON assistant_mutation_state(context_id);

ALTER TABLE assistant_context_state
    ADD CONSTRAINT fk_assistant_context_property
    FOREIGN KEY (property_id) REFERENCES housings(id);

ALTER TABLE assistant_mutation_state
    ADD CONSTRAINT fk_assistant_mutation_context
    FOREIGN KEY (context_id) REFERENCES assistant_context_state(id) ON DELETE CASCADE;
ALTER TABLE assistant_mutation_state
    ADD CONSTRAINT fk_assistant_mutation_property
    FOREIGN KEY (property_id) REFERENCES housings(id);
