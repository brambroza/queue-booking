import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isCheckQueueReplyEnabled, isCheckQueueText } from './check-queue-reply';

/** Minimal client whose shops lookup resolves to `result`. */
function clientReturning(result: { data: unknown; error: unknown }) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => result,
  };
  return { from: () => chain } as unknown as SupabaseClient;
}

describe('isCheckQueueText', () => {
  it('accepts the button text and typed variants', () => {
    expect(isCheckQueueText('เช็คคิวของฉัน')).toBe(true);
    expect(isCheckQueueText('เช็คคิว')).toBe(true);
    expect(isCheckQueueText('  คิวของฉัน ถึงไหนแล้ว')).toBe(true);
  });

  it('refuses other intents and unknown text', () => {
    expect(isCheckQueueText('ยกเลิกคิวของฉัน')).toBe(false);
    expect(isCheckQueueText('จองคิว')).toBe(false);
    expect(isCheckQueueText('คิวว่างไหม')).toBe(false);
    expect(isCheckQueueText('สวัสดีค่ะ')).toBe(false);
  });

  it('refuses empty input', () => {
    expect(isCheckQueueText('')).toBe(false);
    expect(isCheckQueueText(null)).toBe(false);
    expect(isCheckQueueText(undefined)).toBe(false);
  });
});

describe('isCheckQueueReplyEnabled', () => {
  it('is on only when the shop turned it on', async () => {
    expect(await isCheckQueueReplyEnabled(clientReturning({ data: { check_queue_reply_enabled: true }, error: null }), 's1')).toBe(true);
    expect(await isCheckQueueReplyEnabled(clientReturning({ data: { check_queue_reply_enabled: false }, error: null }), 's1')).toBe(false);
  });

  it('is off for a null value or a missing shop', async () => {
    expect(await isCheckQueueReplyEnabled(clientReturning({ data: { check_queue_reply_enabled: null }, error: null }), 's1')).toBe(false);
    expect(await isCheckQueueReplyEnabled(clientReturning({ data: null, error: null }), 's1')).toBe(false);
  });

  it('is off when the column does not exist yet', async () => {
    const missingColumn = { message: 'column shops.check_queue_reply_enabled does not exist', code: '42703' };
    expect(await isCheckQueueReplyEnabled(clientReturning({ data: null, error: missingColumn }), 's1')).toBe(false);
  });
});
