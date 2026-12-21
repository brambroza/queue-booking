/**
 * Shop switch "answer เช็คคิวของฉัน even when Auto Reply is off".
 *
 * A shop that chats by hand in LINE OA Chat turns Auto Reply off, yet may still
 * want the bot to answer the queue question. The webhook uses these helpers to
 * let exactly that intent through.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { parseIntent } from '@/lib/intent/rule-based';

/**
 * Whether a customer's text is the "check my queue" question.
 *
 * Uses the same parser as the chatbot, so a text that reads as another intent
 * first (for example "ยกเลิกคิวของฉัน" = cancel) is not let through.
 *
 * @param text - Raw text of the LINE message.
 * @returns true only for the check-my-booking intent.
 */
export function isCheckQueueText(text: string | null | undefined): boolean {
  if (!text) return false;
  return parseIntent(text).intent === 'check_my_booking';
}

/**
 * Read a shop's check-queue-reply toggle without letting a missing column break the caller.
 *
 * `shops.check_queue_reply_enabled` ships in migration 202612210001. Until that
 * has run the query errors, and this path is on the webhook — so a failure
 * resolves to the column default (off), which is the behaviour before the
 * switch existed.
 *
 * @param client - Supabase client already scoped to read this shop.
 * @param shopId - Shop to read the flag for.
 * @returns true only when the shop explicitly turned the switch on.
 */
export async function isCheckQueueReplyEnabled(client: SupabaseClient, shopId: string): Promise<boolean> {
  const { data, error } = await client
    .from('shops')
    .select('check_queue_reply_enabled')
    .eq('id', shopId)
    .maybeSingle();
  if (error) return false;
  return (data as { check_queue_reply_enabled?: boolean | null } | null)?.check_queue_reply_enabled === true;
}
