-- Per-shop switch: answer "เช็คคิวของฉัน" even when Auto Reply is off.
--
-- Some shops turn Auto Reply off because staff chat with customers by hand in
-- LINE OA Chat, but still want the bot to answer the one question customers
-- ask most: "where is my queue?". With this switch on, the webhook answers
-- only the check-my-booking intent (rich menu / Flex button "เช็คคิวของฉัน",
-- or typed text such as "เช็คคิว") while Auto Reply stays off for everything
-- else. The answer is a LINE reply message, so it does not spend push quota.
--
-- Default false keeps the current behaviour for every shop. The switch has no
-- effect while Auto Reply is on (that already answers the question).

alter table public.shops
  add column if not exists check_queue_reply_enabled boolean not null default false;

comment on column public.shops.check_queue_reply_enabled is
  'When true, the LINE webhook answers the check-my-booking intent even while auto_reply_enabled is false.';
