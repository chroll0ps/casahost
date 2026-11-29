-- CASAHOST Phase 25G-C2B-3B: durable DEVICE_STATE_CHANGED ordering.
-- This is evaluator runtime state only; Rule configuration/version remains
-- stored separately on rules.

ALTER TABLE rule_runtime_states
    ADD COLUMN last_processed_state_revision BIGINT NOT NULL DEFAULT 0;

ALTER TABLE rule_runtime_states
    ADD CONSTRAINT ck_rule_runtime_state_revision
        CHECK (last_processed_state_revision >= 0);
