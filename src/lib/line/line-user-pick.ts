/**
 * Pure rules for the staff "pick a LINE user" search (portal create-booking drawer).
 */

/** A `line_users` row as the picker reads it. */
export type LineUserRow = {
  id: string;
  line_user_id: string;
  display_name: string | null;
  picture_url?: string | null;
};

/** The customer fields the picker shows next to a LINE user. */
export type LineUserCustomerRow = {
  line_user_id: string | null;
  full_name?: string | null;
  nickname?: string | null;
  memo_name?: string | null;
  phone?: string | null;
};

/** One option of the picker: the LINE user plus what the shop knows about the person. */
export type LineUserOption = LineUserRow & {
  full_name: string | null;
  nickname: string | null;
  memo_name: string | null;
  phone: string | null;
};

/** Trimmed text, or null when blank. */
function clean(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  return v ? v : null;
}

/**
 * Attach customer details to LINE users.
 *
 * A LINE user may map to several customer rows; `customers` must arrive most
 * recently updated first, and the first non-blank value of each field wins.
 *
 * @param users - LINE users in the order to keep.
 * @param customers - Customer rows of the same shop, newest first.
 * @returns One option per LINE user, same order as `users`.
 */
export function mergeLineUserCustomers(users: LineUserRow[], customers: LineUserCustomerRow[]): LineUserOption[] {
  const byUser = new Map<string, { full_name: string | null; nickname: string | null; memo_name: string | null; phone: string | null }>();
  for (const c of customers) {
    if (!c.line_user_id) continue;
    const cur = byUser.get(c.line_user_id) ?? { full_name: null, nickname: null, memo_name: null, phone: null };
    cur.full_name ??= clean(c.full_name);
    cur.nickname ??= clean(c.nickname);
    cur.memo_name ??= clean(c.memo_name);
    cur.phone ??= clean(c.phone);
    byUser.set(c.line_user_id, cur);
  }
  return users.map((u) => ({
    id: u.id,
    line_user_id: u.line_user_id,
    display_name: u.display_name,
    picture_url: u.picture_url ?? null,
    ...(byUser.get(u.id) ?? { full_name: null, nickname: null, memo_name: null, phone: null }),
  }));
}

/**
 * Main line of a picker row: the name staff recognise first
 * (memo name, then nickname, then the LINE display name).
 *
 * @param u - Picker option (customer fields optional).
 * @returns Text for the first line; never empty.
 */
export function lineUserPrimaryLabel(u: Partial<LineUserOption> & { display_name?: string | null }): string {
  return clean(u.memo_name) ?? clean(u.nickname) ?? clean(u.display_name) ?? 'LINE User';
}

/**
 * Second line of a picker row: the other names and the phone, without
 * repeating what the first line already says.
 *
 * @param u - Picker option (customer fields optional).
 * @returns Text such as "LINE: Nat · ณัฐพล · 0812345678", or '' when nothing to add.
 */
export function lineUserSecondaryLabel(u: Partial<LineUserOption> & { display_name?: string | null }): string {
  const primary = lineUserPrimaryLabel(u);
  const display = clean(u.display_name);
  const seen = new Set<string>([primary]);
  const parts: string[] = [];
  const add = (text: string | null, prefix = '') => {
    if (!text || seen.has(text)) return;
    seen.add(text);
    parts.push(`${prefix}${text}`);
  };
  add(display, 'LINE: ');
  add(clean(u.nickname));
  add(clean(u.full_name));
  add(clean(u.phone));
  return parts.join(' · ');
}
