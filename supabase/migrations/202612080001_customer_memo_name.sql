-- Customer memo name (ชื่อจำ): a name staff give a customer so they can find
-- the person again (2026-12-08).
--
-- Why: at vspin most customers carry their LINE display name as full_name,
-- half have no phone, and only a quarter set a nickname, so staff could not
-- find the right person when selling an hour package at the counter.
--
-- Different from `nickname`: the nickname is set by the customer in LIFF and
-- is shown on the queue display. The memo name is written by staff only, is
-- never sent to the customer (LIFF, LINE, signage) and is searchable in the
-- portal.
--
-- The app reads the column defensively: before this runs the portal works as
-- before, the memo name is not shown and saving one fails with a clear message.

alter table public.customers
  add column if not exists memo_name text;

alter table public.customers
  drop constraint if exists customers_memo_name_len;

alter table public.customers
  add constraint customers_memo_name_len
  check (memo_name is null or char_length(memo_name) <= 60);

comment on column public.customers.memo_name is
  'ชื่อจำ: staff-only name to recognise the customer. Never shown to the customer.';
