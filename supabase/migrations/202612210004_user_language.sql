-- Language each portal user reads (TH / EN rollout, Phase 4).
--
-- The portal reports the language it is showing (the user's own choice, else
-- the device language) through POST /api/me-language. Emails the system sends
-- to a shop owner (booking quota, LINE quota, onboarding) follow it. NULL =
-- not seen in the portal since this migration: senders treat it as Thai, which
-- is what every email was before.
--
-- The column carries no access meaning: nothing reads it for permissions, and
-- the check keeps it to the two language codes. A session can already update
-- its own profile row (full_name, phone); tenant columns stay guarded by
-- trg_guard_users_profile_tenant (202610020002), which this does not touch.
--
-- Additive and safe to run on a live database. The app reads and writes the
-- column defensively: not run = the portal works as before, nothing is stored
-- and every owner email stays Thai.

alter table public.users_profile
  add column if not exists language text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'users_profile_language_check'
  ) then
    alter table public.users_profile
      add constraint users_profile_language_check
      check (language is null or language in ('th', 'en'));
  end if;
end $$;

comment on column public.users_profile.language is
  'Display language of this portal user (th | en), stored by POST /api/me-language. NULL = unknown, treated as Thai.';
