/**
 * Pure rule for the automatic "ขายดี" badge. The sales figures come from the
 * database (`bestsellers-server.ts`); deciding which dishes earn the badge is
 * here so it can be tested and stated to the shop in one place.
 */

/** How far back orders count, unless the shop set its own. */
export const BESTSELLER_WINDOW_DAYS = 30;
/** How many dishes carry the automatic badge, unless the shop set its own. */
export const BESTSELLER_TOP = 3;
/**
 * A dish must have sold at least this many units in the window. Without a
 * floor a shop's first three orders would crown three "best sellers".
 */
export const BESTSELLER_MIN_QUANTITY = 5;

/** What a shop may set (same limits as the database CHECKs in 202611300001). */
export const BESTSELLER_TOP_RANGE = { min: 1, max: 10 } as const;
export const BESTSELLER_DAYS_RANGE = { min: 7, max: 90 } as const;
/** Window lengths offered in the portal; any whole number in the range is accepted. */
export const BESTSELLER_DAYS_CHOICES: readonly number[] = [7, 14, 30, 60, 90];

function clampInt(value: unknown, range: { min: number; max: number }, fallback: number): number {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(n)));
}

/**
 * Number of best-seller dishes a shop asked for, kept inside the allowed range.
 *
 * @param value - Stored setting; missing or not a number = the default.
 */
export function clampBestsellerTop(value: unknown): number {
  return clampInt(value, BESTSELLER_TOP_RANGE, BESTSELLER_TOP);
}

/**
 * Days of orders a shop asked to count, kept inside the allowed range.
 *
 * @param value - Stored setting; missing or not a number = the default.
 */
export function clampBestsellerDays(value: unknown): number {
  return clampInt(value, BESTSELLER_DAYS_RANGE, BESTSELLER_WINDOW_DAYS);
}

/** Units sold of one menu item in the window. */
export type ItemSales = { menu_item_id: string; quantity: number };

/**
 * Which of the dishes on the menu right now are best sellers.
 *
 * Only dishes that are on the menu count (a hidden or deleted dish does not
 * take a place), ranked by units sold. Equal sales are ordered by id so the
 * badge does not jump between two dishes from one request to the next.
 *
 * @param sales - Units sold per item in the window.
 * @param onMenu - Ids of the dishes the customer can see.
 * @param rule - The shop's own number of dishes; `minQuantity` is for tests.
 * @returns Ids that get the badge, best first.
 */
export function pickBestsellers(
  sales: readonly ItemSales[],
  onMenu: Iterable<string>,
  rule: { top?: number; minQuantity?: number } = {},
): string[] {
  const top = clampBestsellerTop(rule.top);
  const minQuantity = rule.minQuantity ?? BESTSELLER_MIN_QUANTITY;
  const visible = new Set(onMenu);
  return sales
    .filter((s) => visible.has(s.menu_item_id) && Number.isFinite(s.quantity) && s.quantity >= minQuantity)
    .slice()
    .sort((a, b) => b.quantity - a.quantity || a.menu_item_id.localeCompare(b.menu_item_id))
    .slice(0, top)
    .map((s) => s.menu_item_id);
}

/**
 * What the switch does, in the words shown to the shop owner.
 *
 * @param top - Number of dishes the shop set.
 * @param days - Days of orders the shop set.
 */
export function bestsellerRuleTh(top: number = BESTSELLER_TOP, days: number = BESTSELLER_WINDOW_DAYS): string {
  return `${clampBestsellerTop(top)} เมนูที่ลูกค้าสั่งมากที่สุดใน ${clampBestsellerDays(days)} วันล่าสุด (นับเฉพาะเมนูที่ขายได้ตั้งแต่ ${BESTSELLER_MIN_QUANTITY} ชิ้นขึ้นไป)`;
}
