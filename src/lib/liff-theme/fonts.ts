import { Bai_Jamjuree, IBM_Plex_Sans_Thai, Mali, Mitr, Noto_Sans_Thai, Prompt, Sarabun } from 'next/font/google';
import type { LiffFontKey } from './liff-theme';

/**
 * Fonts a shop can choose for its LIFF screens. `preload: false` keeps them out
 * of every page's `<head>`: only the `@font-face` rules ship, and the browser
 * downloads a file when a shop that picked that font actually renders text.
 * Kanit is the app font already loaded by the root layout (`--font-sans`).
 */
const prompt = Prompt({ subsets: ['latin', 'thai'], weight: ['400', '500', '600', '700', '800'], display: 'swap', preload: false });
const sarabun = Sarabun({ subsets: ['latin', 'thai'], weight: ['400', '500', '600', '700', '800'], display: 'swap', preload: false });
const notoSansThai = Noto_Sans_Thai({ subsets: ['latin', 'thai'], display: 'swap', preload: false });
const ibmPlexSansThai = IBM_Plex_Sans_Thai({ subsets: ['latin', 'thai'], weight: ['400', '500', '600', '700'], display: 'swap', preload: false });
const mitr = Mitr({ subsets: ['latin', 'thai'], weight: ['400', '500', '600', '700'], display: 'swap', preload: false });
const baiJamjuree = Bai_Jamjuree({ subsets: ['latin', 'thai'], weight: ['400', '500', '600', '700'], display: 'swap', preload: false });
const mali = Mali({ subsets: ['latin', 'thai'], weight: ['400', '500', '600', '700'], display: 'swap', preload: false });

/** Fallbacks after the shop font: the app font first so Thai glyphs never drop to a system face. */
const FALLBACK = 'var(--font-sans), ui-sans-serif, system-ui, sans-serif';

/** CSS `font-family` value for each selectable font. */
export const LIFF_FONT_FAMILIES: Record<LiffFontKey, string> = {
  kanit: FALLBACK,
  prompt: `${prompt.style.fontFamily}, ${FALLBACK}`,
  sarabun: `${sarabun.style.fontFamily}, ${FALLBACK}`,
  noto_sans_thai: `${notoSansThai.style.fontFamily}, ${FALLBACK}`,
  ibm_plex_sans_thai: `${ibmPlexSansThai.style.fontFamily}, ${FALLBACK}`,
  mitr: `${mitr.style.fontFamily}, ${FALLBACK}`,
  bai_jamjuree: `${baiJamjuree.style.fontFamily}, ${FALLBACK}`,
  mali: `${mali.style.fontFamily}, ${FALLBACK}`,
};
