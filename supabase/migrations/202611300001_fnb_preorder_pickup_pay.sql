-- F&B options on top of the standard flow (order from the table after check-in,
-- pay at the counter): pre-order for a booked table, pre-order for pickup, and
-- paying the food bill in LIFF by PromptPay + slip.
--
-- Every switch defaults to OFF. A shop that never turns one on behaves exactly
-- as before this migration: no new order status is ever written, the bill
-- arithmetic is unchanged and no booking / booking-payment column is touched.
--
-- Additive only:
--   * new columns on shops, shop_subscriptions, fnb_menu_items and fnb_orders (all nullable or
--     defaulted, nothing renamed / retyped / dropped);
--   * two new tables (fnb_payments, fnb_payment_slips), one new index and one
--     new read-only function (fnb_item_sales);
--   * ONE widened rule: fnb_orders.status now also accepts 'scheduled'. The
--     four original values stay valid, so existing rows and the previous app
--     version keep working. The previous app version never lists 'scheduled'
--     orders on the kitchen board, i.e. an unknown order is never cooked.
--
-- `bookings` is deliberately not altered. A pickup order is a normal booking
-- of the service the shop names in `shops.fnb_pickup_service_id`, so it gets a
-- queue number and shows on the queue display like any other booking.
--
-- Run BEFORE deploying the matching app version. Idempotent.

-- ── 1. Owner switches (all off) ─────────────────────────────────────────────
alter table public.shops
  add column if not exists fnb_preorder_enabled boolean not null default false,
  add column if not exists fnb_pickup_enabled boolean not null default false,
  add column if not exists fnb_pickup_service_id uuid references public.services(id),
  add column if not exists fnb_pay_enabled boolean not null default false,
  add column if not exists fnb_preorder_require_prepay boolean not null default false,
  add column if not exists fnb_preorder_lead_minutes int not null default 20,
  add column if not exists fnb_photo_menu_enabled boolean not null default false,
  add column if not exists fnb_auto_bestseller_enabled boolean not null default false,
  add column if not exists fnb_bestseller_top int not null default 3,
  add column if not exists fnb_bestseller_days int not null default 30;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shops_fnb_preorder_lead_minutes_check') then
    alter table public.shops
      add constraint shops_fnb_preorder_lead_minutes_check check (fnb_preorder_lead_minutes between 0 and 180);
  end if;
end $$;

comment on column public.shops.fnb_preorder_enabled is
  'Owner switch: a customer with a confirmed table booking may order food before arriving. Needs fnb_enabled and Professional+ (enforced in the app).';
comment on column public.shops.fnb_pickup_enabled is
  'Owner switch: bookings of fnb_pickup_service_id are pickup orders (order ahead, collect at the booked time).';
comment on column public.shops.fnb_pickup_service_id is
  'Service whose bookings are pickup orders. NULL = pickup not set up.';
comment on column public.shops.fnb_pay_enabled is
  'Owner switch: the customer may pay the food bill in LIFF (shop PromptPay QR + slip, staff approve).';
comment on column public.shops.fnb_preorder_require_prepay is
  'When true an unpaid pre-order is never sent to the kitchen automatically, not even at check-in.';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shops_fnb_bestseller_top_check') then
    alter table public.shops
      add constraint shops_fnb_bestseller_top_check check (fnb_bestseller_top between 1 and 10);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'shops_fnb_bestseller_days_check') then
    alter table public.shops
      add constraint shops_fnb_bestseller_days_check check (fnb_bestseller_days between 7 and 90);
  end if;
end $$;

comment on column public.shops.fnb_bestseller_top is
  'How many items get the automatic "ขายดี" badge (1-10). Used only while fnb_auto_bestseller_enabled is on.';
comment on column public.shops.fnb_bestseller_days is
  'How many days of orders the automatic "ขายดี" badge counts (7-90).';
comment on column public.shops.fnb_auto_bestseller_enabled is
  'Owner switch: the items customers ordered most (fnb_bestseller_top items over fnb_bestseller_days days) get the "ขายดี" badge automatically, on top of the ones the shop marked by hand.';
comment on column public.shops.fnb_photo_menu_enabled is
  'Owner switch, display only: the LIFF menu shows large photo cards instead of the plain list. false = the list every shop had before.';
comment on column public.shops.fnb_preorder_lead_minutes is
  'A paid pre-order goes to the kitchen this many minutes before the booked time.';

-- Menu badges, set per item by the shop. Both off: the menu looks as it always did.
alter table public.fnb_menu_items
  add column if not exists is_recommended boolean not null default false,
  add column if not exists is_bestseller boolean not null default false;

comment on column public.fnb_menu_items.is_recommended is
  'Shop marks this item with the "แนะนำ" badge on the LIFF menu.';
comment on column public.fnb_menu_items.is_bestseller is
  'Shop marks this item with the "ขายดี" badge on the LIFF menu. Set by hand, not computed from sales.';

-- Units sold per menu item since a point in time, for the automatic "ขายดี"
-- badge. Cancelled and deleted orders do not count; a pre-order that is still
-- `scheduled` does (the customer did order it). Only aggregates leave the
-- database, and only the service role may call it: sales figures of a shop are
-- not for the public anon key.
create index if not exists idx_fnb_order_items_shop_created
  on public.fnb_order_items(shop_id, created_at);

create or replace function public.fnb_item_sales(
  p_shop_id uuid,
  p_since timestamptz,
  p_limit int default 50
) returns table (menu_item_id uuid, quantity bigint)
language sql
stable
security definer
set search_path = public
as $$
  select i.menu_item_id, sum(i.quantity)::bigint as quantity
  from public.fnb_order_items i
  join public.fnb_orders o on o.id = i.order_id
  where i.shop_id = p_shop_id
    and o.shop_id = p_shop_id
    and i.created_at >= p_since
    and i.menu_item_id is not null
    and o.is_deleted = false
    and o.status <> 'cancelled'
  group by i.menu_item_id
  order by sum(i.quantity) desc, i.menu_item_id
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

revoke all on function public.fnb_item_sales(uuid, timestamptz, int) from public, anon, authenticated;
grant execute on function public.fnb_item_sales(uuid, timestamptz, int) to service_role;

-- ── 2. Super-admin switch per shop ──────────────────────────────────────────
alter table public.shop_subscriptions
  add column if not exists exclude_pickup_from_quota boolean not null default false;

comment on column public.shop_subscriptions.exclude_pickup_from_quota is
  'Set by a super_admin. false (default) = pickup bookings count toward max_monthly_bookings like any booking; true = bookings of shops.fnb_pickup_service_id are left out of the monthly count.';

-- ── 3. Orders: scheduled status + paid marker ───────────────────────────────
alter table public.fnb_orders drop constraint if exists fnb_orders_status_check;
alter table public.fnb_orders
  add constraint fnb_orders_status_check
  check (status in ('scheduled', 'new', 'preparing', 'served', 'cancelled'));

alter table public.fnb_orders
  add column if not exists paid_at timestamptz,
  add column if not exists payment_id uuid;

comment on column public.fnb_orders.paid_at is
  'When this order was paid through fnb_payments (LIFF slip approved, or staff marked paid at the counter). NULL = not paid in the system.';

-- ── 4. Food bill payments ───────────────────────────────────────────────────
-- Kept apart from bookings.payment_* / payment_transactions / payment_slips on
-- purpose: the booking-fee flow (holds, expiry cron, slip inbox) never sees
-- these rows.
create table if not exists public.fnb_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  shop_id uuid not null references public.shops(id),
  branch_id uuid references public.branches(id),
  booking_id uuid not null references public.bookings(id),
  line_user_id uuid references public.line_users(id),
  -- Snapshot of what the customer was asked to pay and for which orders.
  amount numeric(10,2) not null check (amount >= 0),
  order_ids uuid[] not null default '{}',
  method text not null default 'promptpay' check (method in ('promptpay', 'counter')),
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'awaiting_verification', 'paid', 'rejected', 'cancelled')),
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 300),
  paid_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fnb_payments_shop_status on public.fnb_payments(shop_id, status, created_at desc);
create index if not exists idx_fnb_payments_booking on public.fnb_payments(booking_id);
-- One payment in flight per booking: a double tap cannot open two QR codes.
create unique index if not exists uq_fnb_payments_open_per_booking
  on public.fnb_payments(booking_id)
  where status in ('pending_payment', 'awaiting_verification', 'rejected');

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fnb_orders_payment_id_fkey') then
    alter table public.fnb_orders
      add constraint fnb_orders_payment_id_fkey foreign key (payment_id) references public.fnb_payments(id);
  end if;
end $$;

create table if not exists public.fnb_payment_slips (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  shop_id uuid not null references public.shops(id),
  payment_id uuid not null references public.fnb_payments(id),
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'superseded')),
  reject_reason text,
  uploaded_by_line_user uuid,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_fnb_payment_slips_payment on public.fnb_payment_slips(payment_id, created_at);

-- ── 5. RLS: staff read their own shop; every write goes through the API ─────
alter table public.fnb_payments enable row level security;
alter table public.fnb_payment_slips enable row level security;

drop policy if exists fnb_payments_shop_read on public.fnb_payments;
create policy fnb_payments_shop_read on public.fnb_payments
for select to authenticated
using (public.can_access_shop(shop_id));

drop policy if exists fnb_payment_slips_shop_read on public.fnb_payment_slips;
create policy fnb_payment_slips_shop_read on public.fnb_payment_slips
for select to authenticated
using (public.can_access_shop(shop_id));
