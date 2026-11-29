-- CASAHOST Phase 25G-C2C: optional bounded canonical condition tree.
-- NULL preserves the behavior of all existing Rules.
ALTER TABLE rules
    ADD COLUMN condition_tree TEXT NULL;
