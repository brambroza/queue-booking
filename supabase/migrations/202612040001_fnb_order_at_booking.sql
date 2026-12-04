-- F&B: order and pay food right after confirming a table booking.
--
-- Owner switch, default off. When on (and pre-order or pickup is on), the LIFF
-- booking page opens the pre-order menu as soon as the booking is confirmed,
-- so the customer picks food and pays in the same visit. Off = today's flow:
-- the customer opens "คิวของฉัน" and presses "สั่งอาหารล่วงหน้า" themselves.
--
-- Additive only; the app reads this column apart from the other F&B switches
-- and treats a missing column as off, so it runs unchanged before this is applied.

alter table public.shops
  add column if not exists fnb_order_at_booking_enabled boolean not null default false;

comment on column public.shops.fnb_order_at_booking_enabled is
  'F&B: open the pre-order menu (and payment) right after a LIFF booking is confirmed. Default off.';
