-- Align admin_accounts.role with frozen Spec §8.2.
-- Forward-only: replace CHECK, do not drop the table.

ALTER TABLE admin_accounts DROP CHECK chk_admin_role;

ALTER TABLE admin_accounts
  ADD CONSTRAINT chk_admin_role
  CHECK (role IN ('reviewer', 'moderator', 'school_admin', 'platform_admin'));
