/**
 * "รับจองเฉพาะช่วงเวลาที่กำหนด" — per-service switch
 * `services.capacity_rules_only` (migration 202612080003).
 *
 * With the switch on, customers are offered only the rounds whose start time
 * is covered by an active `service_capacity_rules` row. Everything else is
 * dropped from the LIFF grid and the chatbot's list, and refused by `/book`,
 * whether or not the customer picked a resource. Staff bookings from the portal
 * are not restricted.
 *
 * A service with the switch on but no active rule is treated as off, so the
 * switch alone can never close a service.
 *
 * Matching mirrors the database function `resolve_slot_capacity`: branch
 * (null = every branch), weekday (null = every day), `time_from` inclusive,
 * `time_to` exclusive; the most specific rule wins.
 */

import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';
import type { SupabaseClient } from '@supabase/supabase-js';

/** `code` sent with the 400 when a customer asks for a round outside the rules. */
export const SLOT_NOT_OFFERED_CODE = 'slot_not_offered';

/** Customer-facing message for {@link SLOT_NOT_OFFERED_CODE}. */
export const SLOT_NOT_OFFERED_MESSAGE = 'ร้านไม่ได้เปิดรับจองในช่วงเวลานี้ กรุณาเลือกเวลาอื่น';

/**
 * Customer-facing message for {@link SLOT_NOT_OFFERED_CODE} in the display language.
 * @param lang - Display language (default Thai, same text as `SLOT_NOT_OFFERED_MESSAGE`).
 */
export function slotNotOfferedMessage(lang: Lang = 'th'): string {
  return serverT(lang, 'api.slot_not_offered');
}

/** One time-range rule, as much of it as this file needs. */
export type RuleWindow = {
  /** null = every branch of the shop. */
  branch_id: string | null;
  /** 0 = Sunday … 6 = Saturday; null = every weekday. */
  weekday: number | null;
  /** `HH:MM` or `HH:MM:SS`, inclusive. */
  time_from: string;
  /** `HH:MM` or `HH:MM:SS`, exclusive. */
  time_to: string;
  /** Seats per round; only used for display. */
  capacity?: number;
};

/** One `working_hours` row, as much of it as the preview needs. */
export type PreviewHours = {
  open_time: string;
  close_time: string;
  break_start?: string | null;
  break_end?: string | null;
  slot_interval_minutes?: number | null;
};

/**
 * `HH:MM[:SS]` → minutes since midnight.
 *
 * @param value - Time of day.
 */
export function timeToMinutes(value: string): number {
  const [h, m] = value.split(':').map((x) => Number.parseInt(x, 10));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/**
 * Minutes since midnight → `HH:MM`.
 *
 * @param minutes - 0 … 1439.
 */
export function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * The rule that governs one round, or null when no rule covers it.
 *
 * Precedence is the same as `resolve_slot_capacity`: branch + weekday, then
 * branch, then weekday, then shop-wide; ties go to the earlier `time_from`.
 *
 * @param rules - Active rules of one service.
 * @param branchId - Branch the round belongs to.
 * @param weekday - 0 = Sunday … 6 = Saturday.
 * @param time - Round start, `HH:MM` or `HH:MM:SS`.
 */
export function findRuleWindow<T extends RuleWindow>(rules: T[], branchId: string, weekday: number, time: string): T | null {
  const at = timeToMinutes(time);
  let best: T | null = null;
  let bestRank = -1;
  for (const r of rules) {
    if (r.branch_id !== null && r.branch_id !== branchId) continue;
    if (r.weekday !== null && r.weekday !== weekday) continue;
    if (at < timeToMinutes(r.time_from) || at >= timeToMinutes(r.time_to)) continue;
    const rank = (r.branch_id !== null ? 2 : 0) + (r.weekday !== null ? 1 : 0);
    if (rank > bestRank || (rank === bestRank && best !== null && timeToMinutes(r.time_from) < timeToMinutes(best.time_from))) {
      best = r;
      bestRank = rank;
    }
  }
  return best;
}

/**
 * Whether a round is offered to customers under the switch.
 *
 * @param rules - Active rules of the service (non-empty when the switch is in force).
 * @param branchId - Branch the round belongs to.
 * @param weekday - 0 = Sunday … 6 = Saturday.
 * @param time - Round start.
 */
export function isSlotOffered(rules: RuleWindow[], branchId: string, weekday: number, time: string): boolean {
  return findRuleWindow(rules, branchId, weekday, time) !== null;
}

/**
 * Keep only the rounds customers may book under the switch.
 *
 * @param slots - Rounds from `get_slot_availability` / `get_available_slots`.
 * @param rules - Active rules of the service.
 * @param branchId - Branch of the lookup.
 * @param weekday - Weekday of the lookup date.
 */
export function filterOfferedSlots<T extends { slot_time: string }>(slots: T[], rules: RuleWindow[], branchId: string, weekday: number): T[] {
  return slots.filter((s) => isSlotOffered(rules, branchId, weekday, s.slot_time));
}

/**
 * Start time of every round a booking covers.
 *
 * @param startTime - First round.
 * @param unitMinutes - Length of one round.
 * @param count - Rounds booked in a row (1 for an ordinary booking).
 */
export function roundStarts(startTime: string, unitMinutes: number, count: number): string[] {
  const first = timeToMinutes(startTime);
  const out: string[] = [];
  for (let i = 0; i < Math.max(1, count); i++) {
    const at = first + i * unitMinutes;
    if (at >= 24 * 60) break;
    out.push(minutesToTime(at));
  }
  return out;
}

/**
 * Round start times of one day, the way the slot SQL generates them: from
 * opening, every `slot_interval_minutes`, while a whole round still fits before
 * closing, skipping starts inside the break. `close_time` 00:00 after a later
 * opening means the end of the day.
 *
 * Used by the portal preview only; the database stays the authority.
 *
 * @param hours - Working hours of the day.
 * @param durationMinutes - Length of one round of the service; falls back to the interval.
 */
export function previewRounds(hours: PreviewHours, durationMinutes: number | null | undefined): string[] {
  const interval = Number(hours.slot_interval_minutes) > 0 ? Number(hours.slot_interval_minutes) : 30;
  const duration = Number(durationMinutes) > 0 ? Number(durationMinutes) : interval;
  const open = timeToMinutes(hours.open_time);
  let close = timeToMinutes(hours.close_time);
  if (close === 0 && open > 0) close = 24 * 60;
  const breakStart = hours.break_start ? timeToMinutes(hours.break_start) : null;
  const breakEnd = hours.break_end ? timeToMinutes(hours.break_end) : null;
  const out: string[] = [];
  for (let at = open; at + duration <= close && at < 24 * 60; at += interval) {
    if (breakStart !== null && breakEnd !== null && at >= breakStart && at < breakEnd) continue;
    out.push(minutesToTime(at));
  }
  return out;
}

/**
 * Whether a database error means the switch column is not there yet
 * (migration 202612080003 not applied).
 *
 * @param error - Error from a Supabase call.
 */
export function isMissingRulesOnlyColumn(error: { message?: string | null; code?: string | null } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || String(error.message ?? '').includes('capacity_rules_only');
}

/**
 * Rules customers are limited to for one service, or null when there is no
 * limit: switch off, column missing, or the service has no active rule.
 *
 * A failed read of the switch counts as off (the feature must never block
 * bookings on its own); a failed read of the rules throws, because guessing
 * there would either hide every round or let closed rounds through.
 *
 * @param client - Supabase client allowed to read this shop's data.
 * @param shopId - Tenant scope.
 * @param serviceId - Service being booked.
 */
export async function loadRulesOnlyWindows(client: SupabaseClient, shopId: string, serviceId: string): Promise<RuleWindow[] | null> {
  const { data, error } = await client
    .from('services')
    .select('capacity_rules_only')
    .eq('id', serviceId)
    .eq('shop_id', shopId)
    .maybeSingle();
  if (error) {
    if (!isMissingRulesOnlyColumn(error)) console.warn('[rules-only] switch unreadable, treated as off:', error.message);
    return null;
  }
  if ((data as { capacity_rules_only?: boolean } | null)?.capacity_rules_only !== true) return null;

  const { data: rules, error: rulesError } = await client
    .from('service_capacity_rules')
    .select('branch_id,weekday,time_from,time_to,capacity')
    .eq('shop_id', shopId)
    .eq('service_id', serviceId)
    .eq('active', true)
    .eq('is_deleted', false);
  if (rulesError) throw new Error(rulesError.message);
  const windows = (rules ?? []) as RuleWindow[];
  return windows.length > 0 ? windows : null;
}
