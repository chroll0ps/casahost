-- V13__fix_users_role_check_constraint.sql
-- Drop legacy restrictive check constraint on users.role if it exists so that all Role enum values (including VIP_OWNER, OPERATIONS_ADMIN, TECHNICAL_ADMIN, PROVIDER) are allowed.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
