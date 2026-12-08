-- Per-service switch "รับจองเฉพาะช่วงเวลาที่กำหนด".
--
-- With it on, a round is offered to customers only when an active
-- service_capacity_rules row covers its start time (same matching as
-- resolve_slot_capacity). Rounds outside every rule are hidden in LIFF and
-- refused by /book, with or without a chosen resource. Staff bookings from the
-- portal are not restricted. A service with the switch on but no active rule
-- behaves as if it were off, so the switch alone can never close a service.
--
-- The filter lives in the app (src/lib/booking/rules-only.ts); the slot RPCs
-- are unchanged. Default false = behaviour before this migration.

alter table public.services
  add column if not exists capacity_rules_only boolean not null default false;

comment on column public.services.capacity_rules_only is
  'true = customers may book only rounds covered by an active service_capacity_rules row. Ignored when the service has no active rule.';
