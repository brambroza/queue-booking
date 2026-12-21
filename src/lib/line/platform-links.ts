/**
 * Rules of the many-to-many link between shops and LINE people on the platform
 * OA (QueueBooking): several people per shop (owner, manager, …) and several
 * shops per person. Table `shop_platform_line_links`.
 *
 * Pure, covered by vitest. The server part is in `owner-line-server.ts`.
 */

/** People one shop may link. The DB trigger enforces the same number. */
export const MAX_PLATFORM_LINKS_PER_SHOP = 5;
/** Shops offered in the "which shop" quick reply (LINE allows 13 buttons; one is the menu). */
export const MAX_SHOP_CHOICES = 12;
/** LINE caps a quick reply label at 20 characters. */
const LABEL_MAX = 20;

export type PlatformLink = {
  id: string;
  shop_id: string;
  line_user_id: string;
  display_name?: string | null;
  linked_at?: string | null;
  blocked_at?: string | null;
  /** Joined from `shops`, when the caller loaded it. */
  shop_name?: string | null;
  shop_deleted?: boolean | null;
};

/**
 * Whether one more person may be linked to a shop.
 *
 * @param currentCount - People linked to the shop now.
 */
export function canAddLink(currentCount: number): boolean {
  return currentCount < MAX_PLATFORM_LINKS_PER_SHOP;
}

/** Cut a shop name to what a LINE quick reply label accepts. */
export function shopChoiceLabel(name: string | null | undefined): string {
  const clean = (name ?? '').trim() || 'ร้านของฉัน';
  return clean.length > LABEL_MAX ? `${clean.slice(0, LABEL_MAX - 1)}…` : clean;
}

export type ShopChoice = { linkId: string; shopId: string; shopName: string; label: string };

/**
 * Shops a person may ask the bot about: their own links, deleted shops left
 * out, most recently linked first, at most 12.
 *
 * @param links - Links of ONE LINE user (already filtered by the sender's id).
 */
export function pickShopChoices(links: PlatformLink[]): ShopChoice[] {
  return links
    .filter((l) => !l.shop_deleted)
    .sort((a, b) => (b.linked_at ?? '').localeCompare(a.linked_at ?? ''))
    .slice(0, MAX_SHOP_CHOICES)
    .map((l) => ({
      linkId: l.id,
      shopId: l.shop_id,
      shopName: (l.shop_name ?? '').trim() || 'ร้านของฉัน',
      label: shopChoiceLabel(l.shop_name),
    }));
}

/**
 * The link a postback names, only when it belongs to the sender. A guessed or
 * copied link id of somebody else resolves to null, so the bot never reads a
 * shop the sender is not linked to.
 *
 * @param links - Links of the sender (loaded by the sender's LINE user id).
 * @param linkId - `link` value from the postback.
 * @param senderUserId - LINE user id of the event that passed the signature check.
 */
export function resolveOwnLink(links: PlatformLink[], linkId: string | null | undefined, senderUserId: string): PlatformLink | null {
  if (!linkId) return null;
  const link = links.find((l) => l.id === linkId);
  if (!link || link.line_user_id !== senderUserId || link.shop_deleted) return null;
  return link;
}

/**
 * LINE user ids that get a shop alert: everyone linked who has not blocked the
 * OA, each id once.
 *
 * @param links - Links of ONE shop.
 */
export function activeRecipients(links: PlatformLink[]): string[] {
  const ids = links.filter((l) => !l.blocked_at && l.line_user_id).map((l) => l.line_user_id);
  return [...new Set(ids)];
}

export type PlatformLinkOutcome = 'linked' | 'already_linked' | 'link_limit' | 'invalid' | 'error';

/**
 * What the bot answers after a link code was sent.
 *
 * @param outcome - Result of the link attempt.
 * @param shopName - Name of the shop the code belongs to, when known.
 */
export function linkOutcomeMessage(outcome: PlatformLinkOutcome, shopName?: string | null): string {
  const name = shopName ? `"${shopName}"` : 'ของคุณ';
  switch (outcome) {
    case 'linked':
      return `เชื่อม LINE นี้กับร้าน ${name} แล้ว ✅\nระบบจะแจ้งเรื่องสำคัญของร้าน เช่น โควต้าการจองใกล้เต็ม มาที่แชทนี้`;
    case 'already_linked':
      return `LINE นี้ผูกกับร้าน ${name} อยู่แล้ว ไม่ต้องผูกซ้ำ`;
    case 'link_limit':
      return `ร้าน ${name} ผูกครบ ${MAX_PLATFORM_LINKS_PER_SHOP} คนแล้ว ให้เจ้าของร้านลบคนเดิมในหน้า ตั้งค่า LINE ก่อน แล้วขอรหัสใหม่`;
    case 'error':
      return 'เชื่อมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
    default:
      return 'รหัสไม่ถูกต้องหรือหมดอายุ กรุณาขอรหัสใหม่จากหน้า ตั้งค่า LINE ของ Portal';
  }
}

/** True for the Postgres error the 5-per-shop trigger raises. */
export function isLinkLimitDbError(error: { message?: string | null } | null | undefined): boolean {
  return Boolean(error?.message && /link_limit/.test(error.message));
}

/** True when the links table does not exist yet (migration not run): callers fall back to the old single column. */
export function isMissingLinksTableError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  return /does not exist|could not find the table|schema cache/i.test(error.message ?? '');
}
