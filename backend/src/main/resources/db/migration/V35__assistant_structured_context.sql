-- R15.12.2: bounded, typed conversational referents for restart-safe UX.
-- This is not raw conversation history and never carries authorization.
ALTER TABLE assistant_conversation_state
    ADD COLUMN semantic_context_json TEXT NOT NULL DEFAULT '{}';
