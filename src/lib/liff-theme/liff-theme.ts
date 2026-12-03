/**
 * Per-shop LIFF look: brand colour, font, and whether the shop logo replaces
 * the initial-letter avatar in the header. Pure rules only (no I/O, no fonts),
 * shared by the API, the portal card and the LIFF theme scope.
 *
 * Stored as `shops.liff_theme` (jsonb). `null` or any unreadable value means
 * "system default", so a shop that never opens the setting looks exactly as before.
 */

/** Fonts a shop may pick. Every one covers Thai + Latin; `kanit` is the app font. */
export const LIFF_FONT_KEYS = [
  'kanit',
  'prompt',
  'sarabun',
  'noto_sans_thai',
  'ibm_plex_sans_thai',
  'mitr',
  'bai_jamjuree',
  'mali',
] as const;

export type LiffFontKey = (typeof LIFF_FONT_KEYS)[number];

/** Display names shown in the portal font picker. */
export const LIFF_FONT_LABELS: Record<LiffFontKey, string> = {
  kanit: 'Kanit',
  prompt: 'Prompt',
  sarabun: 'Sarabun',
  noto_sans_thai: 'Noto Sans Thai',
  ibm_plex_sans_thai: 'IBM Plex Sans Thai',
  mitr: 'Mitr',
  bai_jamjuree: 'Bai Jamjuree',
  mali: 'Mali',
};

export const LIFF_LOGO_SHAPES = ['rounded', 'circle'] as const;
export type LiffLogoShape = (typeof LIFF_LOGO_SHAPES)[number];

export const LIFF_HEADER_STYLES = ['white', 'brand'] as const;
export type LiffHeaderStyle = (typeof LIFF_HEADER_STYLES)[number];

export type LiffTheme = {
  /** `#RRGGBB` upper-case, or `null` for the system green. */
  color: string | null;
  font: LiffFontKey;
  /** Show `shops.logo_url` at the top-left of every LIFF screen. */
  show_logo: boolean;
  logo_shape: LiffLogoShape;
  /** Header bar on white (default) or filled with the shop colour. */
  header: LiffHeaderStyle;
};

/** What the LIFF layout hands to the theme scope. */
export type LiffBranding = {
  theme: LiffTheme;
  logoUrl: string | null;
};

export const DEFAULT_LIFF_THEME: LiffTheme = {
  color: null,
  font: 'kanit',
  show_logo: false,
  logo_shape: 'rounded',
  header: 'white',
};

/** Colour swatches offered in the portal; the first is the system green. */
export const LIFF_COLOR_PRESETS = [
  '#12A862',
  '#1F6FEB',
  '#6D4AFF',
  '#B8527A',
  '#E14B4A',
  '#F26A1B',
  '#D9A400',
  '#8B5A2B',
  '#0E7C86',
  '#202939',
] as const;

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** True for a strict `#RRGGBB` value — the only colour format accepted from clients. */
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_PATTERN.test(value);
}

/**
 * Turn whatever is stored (or posted) into a complete, safe theme. Unknown
 * fonts, malformed colours and wrong types fall back to the default field by
 * field, so a bad value can never reach CSS.
 *
 * @param raw - `shops.liff_theme` or a request body.
 */
export function normalizeLiffTheme(raw: unknown): LiffTheme {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_LIFF_THEME };
  const input = raw as Record<string, unknown>;
  return {
    color: isHexColor(input.color) ? input.color.toUpperCase() : null,
    font: (LIFF_FONT_KEYS as readonly unknown[]).includes(input.font) ? (input.font as LiffFontKey) : DEFAULT_LIFF_THEME.font,
    show_logo: input.show_logo === true,
    logo_shape: (LIFF_LOGO_SHAPES as readonly unknown[]).includes(input.logo_shape)
      ? (input.logo_shape as LiffLogoShape)
      : DEFAULT_LIFF_THEME.logo_shape,
    header: (LIFF_HEADER_STYLES as readonly unknown[]).includes(input.header)
      ? (input.header as LiffHeaderStyle)
      : DEFAULT_LIFF_THEME.header,
  };
}

/** True when the theme equals the system default, so nothing needs storing. */
export function isDefaultLiffTheme(theme: LiffTheme): boolean {
  return (
    theme.color === DEFAULT_LIFF_THEME.color &&
    theme.font === DEFAULT_LIFF_THEME.font &&
    theme.show_logo === DEFAULT_LIFF_THEME.show_logo &&
    theme.logo_shape === DEFAULT_LIFF_THEME.logo_shape &&
    theme.header === DEFAULT_LIFF_THEME.header
  );
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex(rgb: number[]): string {
  return `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Blend `hex` toward `target` by `amount` (0–1). */
function mix(hex: string, target: [number, number, number], amount: number): string {
  const from = channels(hex);
  return toHex(from.map((v, i) => v + (target[i] - v) * amount));
}

/**
 * WCAG relative luminance of a `#RRGGBB` colour (0 = black, 1 = white).
 *
 * @param hex - A value that passed `isHexColor`.
 */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Luminance above which white text on the colour stops being readable. */
const DARK_TEXT_THRESHOLD = 0.5;

/** Luminance above which the colour is too pale for borders and text on white; the portal warns. */
export const PALE_COLOR_THRESHOLD = 0.6;

export type LiffPalette = { main: string; light: string; dark: string; contrastText: string };

/**
 * Build the MUI primary palette from the shop's single colour: a lighter and a
 * darker shade for gradients / hover, and black or white text chosen by contrast.
 *
 * @param hex - A value that passed `isHexColor`.
 */
export function buildLiffPalette(hex: string): LiffPalette {
  return {
    main: hex,
    light: mix(hex, [255, 255, 255], 0.22),
    dark: mix(hex, [0, 0, 0], 0.28),
    contrastText: relativeLuminance(hex) > DARK_TEXT_THRESHOLD ? '#121926' : '#ffffff',
  };
}
