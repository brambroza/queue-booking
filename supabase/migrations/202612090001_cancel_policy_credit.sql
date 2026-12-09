-- Cancellation policy + customer credit (2026-12-09).
--
-- A shop can switch on a cancellation policy: a customer who cancels at least
-- `cancel_cutoff_hours` before the queue starts gets the value back —
--   * a queue paid with money  → store credit in baht for the next booking
--   * a queue paid with a package → the minutes go back (existing function)
-- Cancelling later than that still cancels the queue but gives nothing back.
-- Switch off (default) = behaviour before this migration.
--
-- The policy applies to queues created after it was switched on
-- (`cancel_policy_enabled_at`), so customers who booked before never lose
-- something they were not told about.
--
-- Tables / columns:
--   shops.cancel_policy_enabled / cancel_cutoff_hours / cancel_policy_enabled_at
--   customers.credit_balance        — baht, changed only by the functions below
--   customer_credit_ledger          — append-only grant / redeem / reverse / adjust
--   bookings.credit_amount          — credit that paid (part of) this queue
--   bookings.cancel_outcome         — what the cancel gave back
--   bookings.cancel_credit_amount / cancel_credit_granted_at — once per cancel
--
-- Balance changes go through security-definer functions (row lock on the
-- customer), called by the service role only. RLS gives shop staff read access.
--
-- Safe to run on a live database: additive only. Without it the app reads the
-- switch as off and every flow behaves as before.

-- ── 1. Columns ──────────────────────────────────────────────────────────────

alter table public.shops
  add column if not exists cancel_policy_enabled boolean not null default false,
  add column if not exists cancel_cutoff_hours smallint not null default 4,
  add column if not exists cancel_policy_enabled_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shops_cancel_cutoff_hours_check') then
    alter table public.shops
      add constraint shops_cancel_cutoff_hours_check check (cancel_cutoff_hours between 0 and 168);
  end if;
end $$;

comment on column public.shops.cancel_policy_enabled is 'Cancellation policy on: cancel >= cancel_cutoff_hours before the queue gives credit / package minutes back, later gives nothing.';
comment on column public.shops.cancel_policy_enabled_at is 'When the policy was last switched on; queues created before it keep the old behaviour.';

alter table public.customers
  add column if not exists credit_balance numeric(12,2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'customers_credit_balance_check') then
    alter table public.customers
      add constraint customers_credit_balance_check check (credit_balance >= 0);
  end if;
end $$;

comment on column public.customers.credit_balance is 'Store credit in baht at this shop. Changed only by the customer credit functions (ledger in customer_credit_ledger).';

alter table public.bookings
  add column if not exists credit_amount numeric(12,2),
  add column if not exists cancel_outcome text,
  add column if not exists cancel_credit_amount numeric(12,2),
  add column if not exists cancel_credit_granted_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_cancel_outcome_check') then
    alter table public.bookings
      add constraint bookings_cancel_outcome_check
      check (cancel_outcome is null or cancel_outcome in ('credit', 'credit_pending', 'package_refund', 'forfeit', 'none'));
  end if;
end $$;

comment on column public.bookings.credit_amount is 'Customer credit (baht) that paid this queue, in full or in part.';
comment on column public.bookings.cancel_outcome is 'What a cancel gave back: credit, credit_pending (slip not approved yet), package_refund, forfeit (late), none.';

-- ── 2. Ledger ───────────────────────────────────────────────────────────────

create table if not exists public.customer_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  shop_id uuid not null references public.shops(id),
  customer_id uuid not null references public.customers(id),
  booking_id uuid references public.bookings(id),
  kind text not null check (kind in ('grant', 'redeem', 'reverse', 'adjust')),
  -- Signed: grant / positive adjust add, redeem / reverse take away.
  amount numeric(12,2) not null,
  balance_after numeric(12,2) not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_customer_credit_ledger_customer
  on public.customer_credit_ledger(shop_id, customer_id, created_at desc);

alter table public.customer_credit_ledger enable row level security;

drop policy if exists customer_credit_ledger_shop_read on public.customer_credit_ledger;
create policy customer_credit_ledger_shop_read on public.customer_credit_ledger
  for select to authenticated using (public.can_access_shop(shop_id));

-- ── 3. Balance functions ────────────────────────────────────────────────────

-- Pay just-created bookings of one customer with credit.
-- p_items: [{ "booking_id": uuid, "amount": numeric }]. Raises:
--   credit_unavailable  — customer / booking not of this shop, or already paid with credit
--   credit_insufficient — balance lower than the total
create or replace function public.redeem_customer_credit(
  p_shop_id uuid,
  p_customer_id uuid,
  p_items jsonb,
  p_actor uuid default null
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer record;
  v_total numeric(12,2) := 0;
  v_item jsonb;
  v_amount numeric(12,2);
  v_balance numeric(12,2);
begin
  select id, company_id, credit_balance into v_customer
  from public.customers where id = p_customer_id and shop_id = p_shop_id
  for update;
  if not found then
    raise exception 'credit_unavailable';
  end if;

  select coalesce(sum((x->>'amount')::numeric), 0) into v_total from jsonb_array_elements(p_items) x;
  if v_total <= 0 then
    raise exception 'credit_unavailable';
  end if;
  if v_total > v_customer.credit_balance then
    raise exception 'credit_insufficient';
  end if;

  v_balance := v_customer.credit_balance;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_amount := (v_item->>'amount')::numeric;
    if v_amount <= 0 then
      continue;
    end if;
    update public.bookings
      set credit_amount = v_amount
    where id = (v_item->>'booking_id')::uuid
      and shop_id = p_shop_id
      and customer_id = p_customer_id
      and credit_amount is null;
    if not found then
      raise exception 'credit_unavailable';
    end if;
    v_balance := v_balance - v_amount;
    insert into public.customer_credit_ledger(company_id, shop_id, customer_id, booking_id, kind, amount, balance_after, created_by)
    values (v_customer.company_id, p_shop_id, p_customer_id, (v_item->>'booking_id')::uuid, 'redeem', -v_amount, v_balance, p_actor);
  end loop;

  update public.customers set credit_balance = v_balance where id = p_customer_id;
  return v_balance;
end;
$$;

-- Give credit back for a cancelled booking. Once per cancel: returns NULL when
-- the booking has no customer, or credit was already granted for it.
create or replace function public.grant_booking_cancel_credit(
  p_shop_id uuid,
  p_booking_id uuid,
  p_amount numeric,
  p_note text default null,
  p_actor uuid default null
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking record;
  v_customer record;
  v_balance numeric(12,2);
begin
  if p_amount is null or p_amount <= 0 then
    return null;
  end if;

  select id, customer_id, cancel_credit_granted_at into v_booking
  from public.bookings where id = p_booking_id and shop_id = p_shop_id
  for update;
  if not found or v_booking.customer_id is null or v_booking.cancel_credit_granted_at is not null then
    return null;
  end if;

  select id, company_id, credit_balance into v_customer
  from public.customers where id = v_booking.customer_id and shop_id = p_shop_id
  for update;
  if not found then
    return null;
  end if;

  v_balance := v_customer.credit_balance + round(p_amount, 2);
  update public.customers set credit_balance = v_balance where id = v_customer.id;
  update public.bookings
    set cancel_outcome = 'credit',
        cancel_credit_amount = round(p_amount, 2),
        cancel_credit_granted_at = now()
  where id = p_booking_id;
  insert into public.customer_credit_ledger(company_id, shop_id, customer_id, booking_id, kind, amount, balance_after, note, created_by)
  values (v_customer.company_id, p_shop_id, v_customer.id, p_booking_id, 'grant', round(p_amount, 2), v_balance, p_note, p_actor);
  return v_balance;
end;
$$;

-- Take back the credit a cancel gave when the booking is restored ("กู้คิวกลับ").
-- Returns NULL when nothing was granted. Raises credit_insufficient when the
-- customer already spent it.
create or replace function public.reverse_booking_cancel_credit(
  p_shop_id uuid,
  p_booking_id uuid,
  p_actor uuid default null
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking record;
  v_customer record;
  v_balance numeric(12,2);
begin
  select id, customer_id, cancel_credit_amount, cancel_credit_granted_at into v_booking
  from public.bookings where id = p_booking_id and shop_id = p_shop_id
  for update;
  if not found or v_booking.customer_id is null or v_booking.cancel_credit_granted_at is null
     or coalesce(v_booking.cancel_credit_amount, 0) <= 0 then
    return null;
  end if;

  select id, company_id, credit_balance into v_customer
  from public.customers where id = v_booking.customer_id and shop_id = p_shop_id
  for update;
  if not found then
    return null;
  end if;
  if v_booking.cancel_credit_amount > v_customer.credit_balance then
    raise exception 'credit_insufficient';
  end if;

  v_balance := v_customer.credit_balance - v_booking.cancel_credit_amount;
  update public.customers set credit_balance = v_balance where id = v_customer.id;
  update public.bookings
    set cancel_outcome = null,
        cancel_credit_amount = null,
        cancel_credit_granted_at = null
  where id = p_booking_id;
  insert into public.customer_credit_ledger(company_id, shop_id, customer_id, booking_id, kind, amount, balance_after, note, created_by)
  values (v_customer.company_id, p_shop_id, v_customer.id, p_booking_id, 'reverse', -v_booking.cancel_credit_amount, v_balance, 'restore', p_actor);
  return v_balance;
end;
$$;

-- Staff correction of a balance (+/- baht). Raises credit_negative below 0.
create or replace function public.adjust_customer_credit(
  p_shop_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_note text,
  p_actor uuid
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer record;
  v_balance numeric(12,2);
begin
  select id, company_id, credit_balance into v_customer
  from public.customers where id = p_customer_id and shop_id = p_shop_id
  for update;
  if not found then
    raise exception 'credit_unavailable';
  end if;
  v_balance := v_customer.credit_balance + round(p_amount, 2);
  if v_balance < 0 then
    raise exception 'credit_negative';
  end if;
  update public.customers set credit_balance = v_balance where id = v_customer.id;
  insert into public.customer_credit_ledger(company_id, shop_id, customer_id, kind, amount, balance_after, note, created_by)
  values (v_customer.company_id, p_shop_id, v_customer.id, 'adjust', round(p_amount, 2), v_balance, p_note, p_actor);
  return v_balance;
end;
$$;

revoke all on function public.redeem_customer_credit(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.grant_booking_cancel_credit(uuid, uuid, numeric, text, uuid) from public, anon, authenticated;
revoke all on function public.reverse_booking_cancel_credit(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.adjust_customer_credit(uuid, uuid, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.redeem_customer_credit(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function public.grant_booking_cancel_credit(uuid, uuid, numeric, text, uuid) to service_role;
grant execute on function public.reverse_booking_cancel_credit(uuid, uuid, uuid) to service_role;
grant execute on function public.adjust_customer_credit(uuid, uuid, numeric, text, uuid) to service_role;
