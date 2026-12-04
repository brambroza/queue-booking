/**
 * Pure half of the e-menu table sign (logo + "สแกนดูเมนู" + QR): sizes, colours
 * and file name. The painting lives in `emenu-sign-render.ts` (browser only).
 */

/** A6 portrait at 300 dpi (105 × 148 mm): prints sharp on a table card. */
export const EMENU_SIGN_SIZE = { width: 1240, height: 1748 } as const;

/** Colour of the sign when the shop has not picked a LIFF theme colour. */
export const EMENU_SIGN_DEFAULT_COLOR = '#12A862';

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The sign's theme colour: the shop's own when it is a 6-digit hex, else the default.
 *
 * @param color - `shops.liff_theme.color`, or anything else.
 */
export function emenuSignColor(color: unknown): string {
  return typeof color === 'string' && HEX.test(color.trim()) ? color.trim().toUpperCase() : EMENU_SIGN_DEFAULT_COLOR;
}

/**
 * Whether white text reads on `hex` (WCAG relative luminance). A pale brand
 * colour such as pastel pink gets dark text instead.
 *
 * @param hex - 6-digit hex colour.
 */
export function emenuSignUsesWhiteText(hex: string): boolean {
  const value = HEX.test(hex) ? hex.slice(1) : '000000';
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

/**
 * Download name of the sign, safe for every file system.
 *
 * @param shopKey - `shops.shop_key`; missing or odd characters fall back to a plain name.
 */
export function emenuSignFileName(shopKey: string | null | undefined): string {
  const key = (shopKey ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return key ? `emenu-sign-${key}.png` : 'emenu-sign.png';
}
