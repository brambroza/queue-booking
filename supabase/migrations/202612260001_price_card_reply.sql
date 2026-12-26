-- Per-shop switch: the LINE bot answers "ราคา" with the shop's price card.
--
-- Customers ask the price in chat more than anything else. With this switch on
-- the shop webhook answers the price question (typed, or the rich menu button
-- of type `price_card`) with a card-message style Flex built from the prices
-- already in the system: services.price, booking_resources.unit_price and
-- service_price_rules. No price is stored here. The answer is a LINE reply
-- message, so it does not spend push quota.
--
-- Default true: the same prices are already shown to customers in LIFF, a shop
-- with no price in the system keeps the old behaviour (nothing to show), and
-- the "…& ราคา" buttons of the rich menu templates start working at once.
-- The app reads the column defensively: before this migration runs the card
-- works (treated as on) but the switch cannot be saved.

alter table public.shops
  add column if not exists price_card_enabled boolean not null default true;

comment on column public.shops.price_card_enabled is
  'When false, the LINE webhook does not answer the price question with the price card.';
