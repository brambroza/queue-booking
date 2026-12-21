import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handleBot = vi.fn();
const linkFromCode = vi.fn();
const reply = vi.fn();

vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (task: () => unknown) => void task() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/line/client', () => ({ replyMessage: (...args: unknown[]) => reply(...args) }));
vi.mock('@/lib/line/owner-line-server', () => ({
  platformLineToken: () => process.env.LINE_CHANNEL_ACCESS_TOKEN ?? '',
  fetchLineDisplayName: async () => 'Som',
  linkPlatformLineFromCode: (...args: unknown[]) => linkFromCode(...args),
}));
vi.mock('@/lib/platform-bot/bot-server', () => ({
  isPlatformBotEnabled: () => (process.env.PLATFORM_BOT_ENABLED ?? 'true') !== 'false',
  handlePlatformBotEvent: (...args: unknown[]) => handleBot(...args),
}));

import { POST } from '@/app/api/line/webhook/platform/route';

const SECRET = 'test-channel-secret';

function request(body: unknown, opts: { signature?: string } = {}): Request {
  const raw = JSON.stringify(body);
  const signature = opts.signature ?? createHmac('sha256', SECRET).update(raw).digest('base64');
  return new Request('https://queuebooking.example/api/line/webhook/platform', {
    method: 'POST',
    headers: { 'x-line-signature': signature },
    body: raw,
  });
}

const text = (value: string) => ({ type: 'message', replyToken: 'rt', timestamp: 1, source: { userId: 'U1' }, message: { type: 'text', text: value } });

beforeEach(() => {
  process.env.LINE_CHANNEL_SECRET = SECRET;
  process.env.LINE_CHANNEL_ACCESS_TOKEN = 'platform-token';
  delete process.env.PLATFORM_BOT_ENABLED;
  handleBot.mockReset().mockResolvedValue({ deferred: [] });
  linkFromCode.mockReset().mockResolvedValue({ outcome: 'linked', shopName: 'ร้าน A', linkId: '3f1c8a52-6c0e-4d0b-9a0e-1b2c3d4e5f60' });
  reply.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  delete process.env.PLATFORM_BOT_ENABLED;
});

describe('POST /api/line/webhook/platform', () => {
  it('rejects a bad signature before doing anything', async () => {
    const res = await POST(request({ events: [text('ราคา')] }, { signature: 'bm90LXZhbGlk' }));
    expect(res.status).toBe(401);
    expect(handleBot).not.toHaveBeenCalled();
    expect(linkFromCode).not.toHaveBeenCalled();
  });

  it('answers 200 to the Verify button (no events)', async () => {
    const res = await POST(request({ destination: 'x', events: [] }));
    expect(res.status).toBe(200);
    expect(handleBot).not.toHaveBeenCalled();
  });

  it('sends ordinary messages to the bot', async () => {
    const res = await POST(request({ events: [text('ราคา'), { type: 'follow', replyToken: 'rt', timestamp: 1, source: { userId: 'U2' } }] }));
    expect(res.status).toBe(200);
    expect(handleBot).toHaveBeenCalledTimes(2);
    expect(linkFromCode).not.toHaveBeenCalled();
  });

  it('handles a link code itself, never through the bot', async () => {
    const res = await POST(request({ events: [text('OWNER-K7M2Q9XA')] }));
    expect(res.status).toBe(200);
    expect(linkFromCode).toHaveBeenCalledWith(expect.anything(), { userId: 'U1', code: 'K7M2Q9XA', displayName: 'Som' });
    expect(handleBot).not.toHaveBeenCalled();
    expect(JSON.stringify(reply.mock.calls[0][2])).toContain('เชื่อม LINE นี้กับร้าน');
  });

  it('keeps linking and drops everything else when the bot is switched off', async () => {
    process.env.PLATFORM_BOT_ENABLED = 'false';
    const res = await POST(request({ events: [text('OWNER-K7M2Q9XA'), text('ราคา')] }));
    expect(res.status).toBe(200);
    expect(linkFromCode).toHaveBeenCalledTimes(1);
    expect(handleBot).not.toHaveBeenCalled();
    // No bot button on the answer while the bot is off.
    expect(JSON.stringify(reply.mock.calls[0][2])).not.toContain('a=line_check');
  });

  it('still answers 200 when a handler throws', async () => {
    handleBot.mockRejectedValue(new Error('boom'));
    linkFromCode.mockRejectedValue(new Error('boom'));
    const res = await POST(request({ events: [text('ราคา'), text('OWNER-K7M2Q9XA')] }));
    expect(res.status).toBe(200);
  });

  it('runs deferred work after the response', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    handleBot.mockResolvedValue({ deferred: [task] });
    await POST(request({ events: [text('คุยกับคน')] }));
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('answers 400 when the platform channel is not configured', async () => {
    delete process.env.LINE_CHANNEL_SECRET;
    const res = await POST(request({ events: [text('ราคา')] }));
    expect(res.status).toBe(400);
    expect(handleBot).not.toHaveBeenCalled();
  });
});
