-- Language each LINE customer reads (TH / EN rollout, Phase 1).
--
-- LIFF sends the language it is showing (the customer's own choice, else the
-- LINE app / device language: Thai device = th, anything else = en) with /me.
-- Phase 2 uses it to send LINE cards (confirm, reminder, call, receipt) in the
-- same language. NULL = not seen in LIFF since this migration: senders treat
-- it as Thai, which is what every card was before.
--
-- Additive and safe to run on a live database. The app reads and writes the
-- column defensively: not run = /me works as before and nothing is stored.

alter table public.line_users
  add column if not exists language text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'line_users_language_check'
  ) then
    alter table public.line_users
      add constraint line_users_language_check
      check (language is null or language in ('th', 'en'));
  end if;
end $$;

comment on column public.line_users.language is
  'Display language of this customer (th | en), stored by LIFF /me. NULL = unknown, treated as Thai.';
