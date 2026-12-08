/** Longest nickname the customers table accepts (mirrors the DB check constraint). */
export const NICKNAME_MAX = 100;

export type CustomerNameFields = {
  full_name?: string | null;
  nickname?: string | null;
};

/**
 * Trimmed nickname, or null when the customer has not set one.
 */
export function customerNickname(c?: CustomerNameFields | null): string | null {
  const v = c?.nickname?.trim();
  return v ? v : null;
}

/**
 * How staff-facing screens name a customer: "นัท (ณัฐพล)" when a nickname is
 * set, the real name alone otherwise, and "-" for a booking with no customer.
 * The nickname leads because it is what staff call out.
 */
export function customerLabel(c?: CustomerNameFields | null): string {
  const nickname = customerNickname(c);
  const fullName = c?.full_name?.trim() || '';
  if (nickname && fullName && nickname !== fullName) return `${nickname} (${fullName})`;
  return nickname || fullName || '-';
}

/**
 * Normalise a nickname coming from a form or API body for storage:
 * `undefined` = leave the stored value alone, `''` = clear it, otherwise trimmed.
 */
export function normalizeNicknameInput(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.slice(0, NICKNAME_MAX) : null;
}

/**
 * Update-payload fragment for the nickname column. An omitted field yields `{}`
 * so the stored value is left alone; `''`/`null` clears it; otherwise the trimmed
 * value is written. Spread this into the row instead of `nickname: … ?? null`,
 * which would wipe a nickname every time a caller leaves the field out.
 */
export function nicknamePatch(value: string | null | undefined): { nickname?: string | null } {
  const nickname = normalizeNicknameInput(value);
  return nickname === undefined ? {} : { nickname };
}

/** Longest memo name (ชื่อจำ) the customers table accepts (mirrors the DB check constraint). */
export const MEMO_NAME_MAX = 60;

/**
 * Normalise a memo name (ชื่อจำ, written by staff only) for storage:
 * `undefined` = leave the stored value alone, blank = clear it, otherwise trimmed.
 */
export function normalizeMemoNameInput(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.slice(0, MEMO_NAME_MAX) : null;
}

/**
 * Update-payload fragment for the memo name column; an omitted field yields `{}`.
 */
export function memoNamePatch(value: string | null | undefined): { memo_name?: string | null } {
  const memo = normalizeMemoNameInput(value);
  return memo === undefined ? {} : { memo_name: memo };
}

/**
 * True when a PostgREST error says the `memo_name` column does not exist yet
 * (migration `202612080001` not run), so the caller can retry without it.
 */
export function isMissingMemoNameError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const message = String(error.message ?? '');
  return message.includes('memo_name') && (error.code === '42703' || error.code === 'PGRST204' || /does not exist|could not find/i.test(message));
}

export type CustomerPickFields = CustomerNameFields & {
  memo_name?: string | null;
  phone?: string | null;
};

/**
 * One line that identifies a customer for staff who must pick the right
 * person: memo name first (it is the name staff chose), then real name,
 * nickname and phone. Example: "พี่ต้น เสื้อแดง · Ton T. (ต้น) · 0812345678".
 */
export function customerPickLabel(c?: CustomerPickFields | null): string {
  if (!c) return '-';
  const memo = c.memo_name?.trim() || '';
  const fullName = c.full_name?.trim() || '';
  const nickname = customerNickname(c);
  const name = nickname && nickname !== fullName ? `${fullName} (${nickname})`.trim() : fullName;
  const parts = [memo, name !== memo ? name : '', c.phone?.trim() || ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : '-';
}
