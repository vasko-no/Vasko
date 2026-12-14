-- The dry cleaner (renseri) gets its own role. On its own in this file, because Postgres does not
-- allow a new enum value to be used in the same transaction it is added in.
--
-- Revert: not possible with ALTER TYPE; leave the value unused (no profile with role 'renseri').

alter type public.user_role add value if not exists 'renseri';
