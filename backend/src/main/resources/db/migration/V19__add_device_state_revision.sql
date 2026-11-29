-- CASAHOST Phase 25G-C2B-2: durable ordering for committed device state.
-- The revision is advanced only by accepted STATE messages; telemetry does
-- not reset or reuse this value.

ALTER TABLE device_operational_states
    ADD COLUMN state_revision BIGINT NOT NULL DEFAULT 0;

ALTER TABLE device_operational_states
    ADD CONSTRAINT ck_device_operational_state_revision
        CHECK (state_revision >= 0);
