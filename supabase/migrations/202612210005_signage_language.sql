-- Language of the queue display (TV / kiosk / tablet), per signage scope.
-- NULL = Thai (the display before this column existed). The display URL may
-- still override it with ?lang=th|en. Additive; the app reads it defensively,
-- so nothing changes until a shop picks a language in the designer.

alter table public.signage_settings
  add column if not exists language text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'signage_settings_language_check'
      and conrelid = 'public.signage_settings'::regclass
  ) then
    alter table public.signage_settings
      add constraint signage_settings_language_check
      check (language is null or language in ('th', 'en'));
  end if;
end $$;

comment on column public.signage_settings.language is
  'Display language of the queue board: th | en. NULL = th.';
