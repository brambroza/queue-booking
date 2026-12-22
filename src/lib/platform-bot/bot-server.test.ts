import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LineWebhookEvent } from '@/lib/line/types';
import { resetCacheForTests } from '@/lib/cache/kv';
import { resetMemoryLimitsForTests } from '@/lib/security/rate-limit';
import { handlePlatformBotEvent, type BotDeps } from './bot-server';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[] | undefined>;

const MISSING = { code: '42P01', message: 'relation does not exist' };

/**
 * In-memory stand-in for the service-role client: eq / gt / not-null filters,
 * insert with the unique `webhook_event_id`, upsert by `line_user_id`, update.
 * A table set to `undefined` behaves as "migration not run".
 */
function fakeAdmin(tables: Tables) {
  const writes: Array<{ table: string; op: string; row: Row }> = [];
  const admin = {
    from: (table: string) => {
      const filters: Array<(r: Row) => boolean> = [];
      let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
      let payload: Row = {};
      let limit = Infinity;

      const run = () => {
        const rows = tables[table];
        if (rows === undefined) return { data: null, error: MISSING };
        if (op === 'insert') {
          const id = payload.webhook_event_id;
          if (id && rows.some((r) => r.webhook_event_id === id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
          rows.push({ ...payload });
          writes.push({ table, op, row: payload });
          return { data: [payload], error: null };
        }
        if (op === 'upsert') {
          const existing = rows.find((r) => r.line_user_id === payload.line_user_id);
          if (existing) Object.assign(existing, payload);
          else rows.push({ ...payload });
          writes.push({ table, op, row: payload });
          return { data: null, error: null };
        }
        const matched = rows.filter((r) => filters.every((f) => f(r)));
        if (op === 'update') {
          matched.forEach((r) => Object.assign(r, payload));
          writes.push({ table, op, row: payload });
          return { data: matched, error: null };
        }
        return { data: matched.slice(0, limit), error: null };
      };

      const q = {
        select: () => q,
        insert: (r: Row) => ((op = 'insert'), (payload = r), q),
        update: (r: Row) => ((op = 'update'), (payload = r), q),
        upsert: (r: Row) => ((op = 'upsert'), (payload = r), q),
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        not: (k: string) => (filters.push((r) => r[k] != null), q),
        order: () => q,
        limit: (n: number) => ((limit = n), q),
        maybeSingle: async () => {
          const r = run();
          return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error };
        },
        single: async () => {
          const r = run();
          return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error };
        },
        then: (resolve: (v: { data: unknown; error: unknown }) => void) => resolve(run()),
      };
      return q;
    },
    rpc: async () => ({ data: true, error: null }),
  };
  return { admin: admin as unknown as SupabaseClient, writes, tables };
}

const NOW = new Date('2026-12-21T10:00:00+07:00'); // Monday, in support hours
const SHOP_TOKEN = `${'ShopTok9'.repeat(20)}=`;
const SHOP_SECRET = 'abcdef0123456789abcdef0123456789';

const message = (text: string, over: Partial<LineWebhookEvent> = {}): LineWebhookEvent => ({
  type: 'message',
  replyToken: 'rt',
  timestamp: 1,
  source: { userId: 'U1', type: 'user' },
  message: { type: 'text', text },
  webhookEventId: `evt-${Math.random()}`,
  ...over,
});
const postbackEvent = (data: string, userId = 'U1'): LineWebhookEvent => ({
  type: 'postback',
  replyToken: 'rt',
  timestamp: 1,
  source: { userId, type: 'user' },
  postback: { data },
  webhookEventId: `evt-${Math.random()}`,
});

function setup(tables: Tables, fetchImpl?: typeof fetch) {
  const fake = fakeAdmin(tables);
  const reply = vi.fn().mockResolvedValue(undefined);
  const sendEmail = vi.fn().mockResolvedValue(true);
  const deps: BotDeps = { reply, sendEmail, now: NOW, appUrl: 'https://queuebooking.example', fetchImpl: fetchImpl ?? (vi.fn() as unknown as typeof fetch) };
  const send = (event: LineWebhookEvent) => handlePlatformBotEvent(fake.admin, event, 'platform-token', deps);
  const replied = () => JSON.stringify(reply.mock.calls.map((c) => c[2]));
  return { ...fake, reply, sendEmail, send, replied };
}

const migrated = (): Tables => ({ platform_line_users: [], platform_line_events: [], shop_platform_line_links: [], shops: [], upgrade_requests: [] });

beforeEach(() => {
  resetMemoryLimitsForTests();
  resetCacheForTests();
});

describe('handlePlatformBotEvent', () => {
  it('answers the price and logs the question', async () => {
    const t = setup(migrated());
    await t.send(message('ราคาเท่าไหร่'));
    expect(t.reply).toHaveBeenCalledTimes(1);
    expect(t.reply.mock.calls[0][0]).toBe('platform-token');
    expect(t.replied()).toContain('990 บาท/เดือน');
    expect(t.tables.platform_line_events?.[0]).toMatchObject({ intent: 'pricing', matched: true, source: 'typed', text: 'ราคาเท่าไหร่' });
    expect(t.tables.platform_line_users?.[0]).toMatchObject({ line_user_id: 'U1', mode: 'bot', last_intent: 'pricing' });
  });

  it('stays silent on small talk it does not understand, but still logs it', async () => {
    const t = setup(migrated());
    for (const text of ['ok', 'ขอบคุณค่ะ', 'โอเค', 'ครับ']) await t.send(message(text));
    expect(t.reply).not.toHaveBeenCalled();
    expect(t.replied()).not.toContain('ยังตอบเรื่องนี้ไม่ได้');
    expect(t.tables.platform_line_events?.every((e) => e.intent === 'unknown')).toBe(true);
    expect(t.sendEmail).not.toHaveBeenCalled();
  });

  it('still answers when the bot tables do not exist', async () => {
    const t = setup({ shops: [] });
    await expect(t.send(message('ราคา'))).resolves.toBeDefined();
    expect(t.replied()).toContain('990 บาท/เดือน');
  });

  it('answers a redelivered event once', async () => {
    const t = setup(migrated());
    const event = message('ราคา', { webhookEventId: 'same' });
    await t.send(event);
    await t.send(event);
    expect(t.reply).toHaveBeenCalledTimes(1);
  });

  it('skips a redelivery flagged by LINE when there is no log table', async () => {
    const t = setup({ shops: [] });
    await t.send(message('ราคา', { deliveryContext: { isRedelivery: true } }));
    expect(t.reply).not.toHaveBeenCalled();
  });

  it('warns about a credential and never stores or emails it', async () => {
    const t = setup(migrated());
    await t.send(message(`secret ร้านคือ ${SHOP_SECRET}`));
    expect(t.replied()).toContain('อย่าส่ง Channel secret');
    expect(t.tables.platform_line_events?.[0]).toMatchObject({ intent: 'secret_warning', text: null });
    expect(JSON.stringify(t.tables)).not.toContain(SHOP_SECRET);
    expect(t.replied()).not.toContain(SHOP_SECRET);
    expect(t.sendEmail).not.toHaveBeenCalled();
  });

  it('hands over to the team, emails once, then stays silent', async () => {
    const t = setup(migrated());
    const first = await t.send(message('ขอคุยกับคน'));
    await Promise.all(first.deferred.map((task) => task()));
    expect(t.replied()).toContain('ส่งเรื่องให้ทีมงานแล้ว');
    expect(t.tables.platform_line_users?.[0]).toMatchObject({ mode: 'human' });
    expect(t.sendEmail).toHaveBeenCalledTimes(1);
    expect(t.sendEmail.mock.calls[0][0].subject).toContain('[LINE OA] ขอติดต่อเจ้าหน้าที่');
    expect(t.tables.upgrade_requests?.[0]).toMatchObject({ source: 'line_oa' });

    const second = await t.send(message('ราคาเท่าไหร่'));
    expect(t.reply).toHaveBeenCalledTimes(1);
    expect(second.deferred.filter(Boolean)).toHaveLength(0);
    // Logged for the team even though the bot kept quiet.
    expect(t.tables.platform_line_events).toHaveLength(2);

    await t.send(postbackEvent('a=bot'));
    expect(t.tables.platform_line_users?.[0]).toMatchObject({ mode: 'bot' });
    expect(t.reply).toHaveBeenCalledTimes(2);
  });

  it('greets a new friend and clears the blocked mark of their links', async () => {
    const tables = migrated();
    tables.shop_platform_line_links = [{ id: 'l1', shop_id: 's1', line_user_id: 'U1', blocked_at: '2026-12-01T00:00:00Z' }];
    const t = setup(tables);
    await t.send({ type: 'follow', replyToken: 'rt', timestamp: 1, source: { userId: 'U1' } });
    expect(t.replied()).toContain('บันทึกข้อความเพื่อปรับปรุงบริการ');
    expect(tables.shop_platform_line_links[0].blocked_at).toBeNull();
  });

  it('marks links as blocked on unfollow and sends nothing', async () => {
    const tables = migrated();
    tables.shop_platform_line_links = [{ id: 'l1', shop_id: 's1', line_user_id: 'U1', blocked_at: null }];
    const t = setup(tables);
    await t.send({ type: 'unfollow', timestamp: 1, source: { userId: 'U1' } });
    expect(tables.shop_platform_line_links[0].blocked_at).toBe(NOW.toISOString());
    expect(t.reply).not.toHaveBeenCalled();
  });

  it('stops answering a flood', async () => {
    const t = setup(migrated());
    for (let i = 0; i < 30; i += 1) await t.send(message('ราคา'));
    expect(t.reply).toHaveBeenCalledTimes(20);
  });

  it('ignores an event without a user', async () => {
    const t = setup(migrated());
    await t.send({ type: 'message', replyToken: 'rt', timestamp: 1, message: { type: 'text', text: 'ราคา' } });
    expect(t.reply).not.toHaveBeenCalled();
  });
});

describe('setup check', () => {
  const LINK_A = '3f1c8a52-6c0e-4d0b-9a0e-1b2c3d4e5f60';
  const LINK_B = '7a2d9b41-1e3f-4c5a-8b6d-0f1e2d3c4b5a';

  const shop = (id: string, name: string, over: Row = {}): Row => ({
    id,
    name,
    is_deleted: false,
    shop_key: `SHOP-${id}`,
    line_channel_access_token: SHOP_TOKEN,
    line_channel_secret: SHOP_SECRET,
    liff_id: '2001234567-AbCdEfGh',
    liff_id_login_shop: null,
    rich_menu_published_at: null,
    ...over,
  });
  const link = (id: string, shopId: string, userId: string, name: string): Row => ({
    id,
    shop_id: shopId,
    line_user_id: userId,
    linked_at: '2026-12-01T00:00:00Z',
    blocked_at: null,
    shops: { name, is_deleted: false },
  });
  const rows = (shopId: string): Row[] => [{ id: `r-${shopId}`, shop_id: shopId, is_deleted: false }];

  /** LINE answers: token fine, webhook URL as given, "Use webhook" as given. */
  const lineApi = (endpoint: string, active: boolean) =>
    vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${SHOP_TOKEN}`);
      const body = String(url).endsWith('/v2/bot/info') ? { basicId: '@shop' } : { endpoint, active };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;

  function world(): Tables {
    return {
      ...migrated(),
      shops: [shop('s1', 'ร้าน A'), shop('s2', 'ร้าน B')],
      shop_platform_line_links: [link(LINK_A, 's1', 'U1', 'ร้าน A'), link(LINK_B, 's2', 'U2', 'ร้าน B')],
      branches: rows('s1'),
      services: rows('s1'),
      working_hours: rows('s1'),
      bookings: [],
    };
  }

  it('shows the guide to someone linked to no shop', async () => {
    const t = setup(migrated());
    await t.send(message('เชื่อมไลน์ยังไง'));
    expect(t.replied()).toContain('เชื่อม LINE OA 6 ขั้นตอน');
    await t.send(postbackEvent('a=line_check'));
    expect(t.replied()).toContain('OWNER-XXXXXXXX');
  });

  it('checks the shop of the sender and names the first thing to fix', async () => {
    const t = setup(world(), lineApi('https://queuebooking.example/api/line/webhook/SHOP-s1', false));
    await t.send(message('เชื่อมไลน์ยังไง'));
    const out = t.replied();
    expect(out).toContain('ร้าน ร้าน A');
    expect(out).toContain('ยังไม่ได้เปิด Use webhook');
    expect(t.tables.platform_line_events?.[0]).toMatchObject({ shop_id: 's1' });
  });

  it('never puts the shop token, secret or LIFF id in the chat or the log', async () => {
    const t = setup(world(), lineApi('https://elsewhere.example/hook', true));
    await t.send(postbackEvent('a=line_check'));
    const everything = t.replied() + JSON.stringify(t.tables.platform_line_events);
    expect(everything).toContain('Webhook URL ยังไม่ชี้มาที่ระบบ');
    expect(everything).not.toContain(SHOP_TOKEN);
    expect(everything).not.toContain(SHOP_SECRET);
    expect(everything).not.toContain('elsewhere.example');
  });

  it("refuses another person's link id and checks the sender's own shop instead", async () => {
    const t = setup(world(), lineApi('https://queuebooking.example/api/line/webhook/SHOP-s1', true));
    await t.send(postbackEvent(`a=line_check&link=${LINK_B}`, 'U1'));
    const out = t.replied();
    expect(out).toContain('ร้าน ร้าน A');
    expect(out).not.toContain('ร้าน B');
  });

  it('gives a stranger with a guessed link id nothing but the link instructions', async () => {
    const t = setup(world());
    await t.send(postbackEvent(`a=line_check&link=${LINK_A}`, 'U-stranger'));
    const out = t.replied();
    expect(out).toContain('OWNER-XXXXXXXX');
    expect(out).not.toContain('ร้าน A');
  });

  it('asks which shop when the sender has several, then checks the one picked', async () => {
    const tables = world();
    tables.shop_platform_line_links?.push(link('9c8b7a61-2d3e-4f5a-9b0c-1d2e3f4a5b6c', 's2', 'U1', 'ร้าน B'));
    const t = setup(tables, lineApi('https://queuebooking.example/api/line/webhook/SHOP-s2', true));
    await t.send(postbackEvent('a=line_check'));
    expect(t.replied()).toContain('ตรวจร้านไหนคะ');
    await t.send(postbackEvent('a=line_check&link=9c8b7a61-2d3e-4f5a-9b0c-1d2e3f4a5b6c'));
    const second = JSON.stringify(t.reply.mock.calls[1][2]);
    expect(second).toContain('ร้าน ร้าน B');
    expect(second).toContain('a=line_check&link=9c8b7a61-2d3e-4f5a-9b0c-1d2e3f4a5b6c');
  });

  it('reports what it can when LINE does not answer', async () => {
    const down = vi.fn(async () => {
      throw new Error('timeout');
    }) as unknown as typeof fetch;
    const t = setup(world(), down);
    await t.send(postbackEvent('a=line_check'));
    expect(t.replied()).toContain('ตรวจการเชื่อมต่อกับ LINE ไม่ได้ชั่วคราว');
  });
});
