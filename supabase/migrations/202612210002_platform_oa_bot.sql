-- Platform OA (QueueBooking) self-service bot, Phase 1 (spec QB-OA-P1).
--
-- 1. platform_line_users      one row per LINE user of the platform OA (bot / human mode)
-- 2. platform_line_events     append-only log: dedup of LINE redelivery + statistics
-- 3. platform_settings        small key/value store written at runtime (rich menu id)
-- 4. shop_platform_line_links many-to-many: several LINE people per shop, several
--                             shops per LINE person, on the platform OA
--
-- Additive only. Not run = the bot still answers (stateless, no log, no human
-- mode), and the owner link keeps the old single column
-- shops.platform_line_user_id (1 shop = 1 person).
--
-- Every table is written by the service role only (webhook + route handlers
-- that check the role and the shop first).

-- ---------------------------------------------------------------------------
-- 1. LINE users of the platform OA
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_line_users (
  line_user_id text PRIMARY KEY,
  display_name text,
  followed_at timestamptz,
  unfollowed_at timestamptz,
  mode text NOT NULL DEFAULT 'bot' CHECK (mode IN ('bot', 'human')),
  human_requested_at timestamptz,
  -- After this moment the user is back with the bot without anyone closing the case.
  human_until timestamptz,
  human_closed_by uuid,
  -- Last hand-off email / P1 email, for the dedup windows.
  human_notified_at timestamptz,
  p1_notified_at timestamptz,
  unknown_streak int NOT NULL DEFAULT 0,
  last_intent text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_line_users_mode
  ON public.platform_line_users (mode, human_requested_at DESC)
  WHERE mode = 'human';

ALTER TABLE public.platform_line_users ENABLE ROW LEVEL SECURITY;
-- No policy on purpose: service role only.

-- ---------------------------------------------------------------------------
-- 2. Event log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_line_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_event_id text,
  line_user_id text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('follow', 'unfollow', 'message', 'postback')),
  intent text,
  matched boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'typed' CHECK (source IN ('rich_menu', 'quick_reply', 'typed', 'system')),
  -- What the user typed, cut at 500 characters. NULL for a message that looked
  -- like a credential (never stored).
  text text CHECK (text IS NULL OR char_length(text) <= 500),
  shop_id uuid REFERENCES public.shops(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- LINE redelivers an event with the same webhookEventId: the second insert fails 23505.
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_line_events_webhook_event_id
  ON public.platform_line_events (webhook_event_id)
  WHERE webhook_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_platform_line_events_created_at
  ON public.platform_line_events (created_at);
CREATE INDEX IF NOT EXISTS idx_platform_line_events_intent
  ON public.platform_line_events (intent, created_at);
CREATE INDEX IF NOT EXISTS idx_platform_line_events_user
  ON public.platform_line_events (line_user_id, created_at DESC);

ALTER TABLE public.platform_line_events ENABLE ROW LEVEL SECURITY;
-- No policy on purpose: service role only.

-- ---------------------------------------------------------------------------
-- 3. Runtime settings of the platform
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
-- No policy on purpose: service role only.

-- ---------------------------------------------------------------------------
-- 4. Shop <-> LINE person links on the platform OA
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_platform_line_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id),
  line_user_id text NOT NULL,
  display_name text,
  linked_at timestamptz NOT NULL DEFAULT now(),
  -- Portal user who created the code. NULL = created by a super_admin or moved
  -- from shops.platform_line_user_id.
  created_by uuid,
  -- Stamped when the person unfollows / blocks the OA; cleared on follow.
  blocked_at timestamptz,
  UNIQUE (shop_id, line_user_id)
);

CREATE INDEX IF NOT EXISTS idx_shop_platform_line_links_user
  ON public.shop_platform_line_links (line_user_id);

ALTER TABLE public.shop_platform_line_links ENABLE ROW LEVEL SECURITY;

-- People of the shop may read their own rows; no write policy on purpose.
DROP POLICY IF EXISTS shop_platform_line_links_shop_read ON public.shop_platform_line_links;
CREATE POLICY shop_platform_line_links_shop_read ON public.shop_platform_line_links
  FOR SELECT TO authenticated
  USING (public.can_access_shop(shop_id));

-- At most 5 people per shop. The app checks first; this is the backstop for
-- two codes used at the same moment.
CREATE OR REPLACE FUNCTION public.enforce_platform_line_link_limit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_count int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('platform_line_link:' || NEW.shop_id::text));
  SELECT count(*) INTO v_count
    FROM public.shop_platform_line_links
   WHERE shop_id = NEW.shop_id;
  IF v_count >= 5 THEN
    RAISE EXCEPTION 'link_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_line_link_limit ON public.shop_platform_line_links;
CREATE TRIGGER trg_platform_line_link_limit
  BEFORE INSERT ON public.shop_platform_line_links
  FOR EACH ROW EXECUTE FUNCTION public.enforce_platform_line_link_limit();

-- Move the links that already exist (1 shop = 1 person) into the new table.
-- The old columns stay as they are: the fallback when this table is missing.
INSERT INTO public.shop_platform_line_links (shop_id, company_id, line_user_id, display_name, linked_at, created_by)
SELECT s.id, s.company_id, s.platform_line_user_id, s.platform_line_display_name,
       COALESCE(s.platform_line_linked_at, now()), NULL
  FROM public.shops s
 WHERE s.platform_line_user_id IS NOT NULL
ON CONFLICT (shop_id, line_user_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Retention: chat events older than 180 days are removed daily (PDPA).
--    Skipped silently when pg_cron is not installed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_platform_line_events()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.platform_line_events WHERE created_at < now() - interval '180 days';
$$;

REVOKE ALL ON FUNCTION public.purge_platform_line_events() FROM public;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'platform-line-events-purge') THEN
      PERFORM cron.unschedule('platform-line-events-purge');
    END IF;
    -- 03:20 Bangkok = 20:20 UTC
    PERFORM cron.schedule('platform-line-events-purge', '20 20 * * *', 'select public.purge_platform_line_events()');
  END IF;
END $$;
