/**
 * Keeps `<title>` and meta description inside the length Google shows.
 *
 * The December 2026 crawl of the live site found 44 of 91 titles and 32
 * descriptions longer than the result snippet, so the end (often the part that
 * says what the page offers) was cut off. Headings on the page keep the full text.
 */

/** Brand appended to a title when there is room for it. */
export const TITLE_BRAND = 'QueueBooking';

/** Longest title, in visible characters, that fits a Google result on desktop and phone. */
export const MAX_TITLE_LENGTH = 60;

/** Longest meta description, in visible characters, that is shown without a cut. */
export const MAX_DESCRIPTION_LENGTH = 155;

/** Thai vowels and tone marks drawn above or below a consonant: they take no width. */
const THAI_COMBINING = /[ัิ-ฺ็-๎]/g;

/**
 * Width of a string in character cells, the way a search result lays it out.
 * @param text Any string.
 * @returns Code points minus Thai marks that sit above or below another letter.
 */
export function visibleLength(text: string): number {
  return [...text.replace(THAI_COMBINING, '')].length;
}

/**
 * Title for a page's metadata, with the brand only when it fits.
 * @param title Page title without the brand.
 * @param max Longest visible length allowed.
 * @returns `{ absolute }` so the root layout template does not add the brand a second time.
 */
export function fitTitle(title: string, max = MAX_TITLE_LENGTH): { absolute: string } {
  const clean = title.trim();
  const branded = `${clean} | ${TITLE_BRAND}`;
  return { absolute: visibleLength(branded) <= max ? branded : clean };
}

/**
 * Short title for a blog post's `<title>`; the article heading keeps the full title.
 * @param title Full post title, usually "topic: detail".
 * @param seoTitle Hand-written short title, used as is when given.
 * @param max Longest visible length allowed.
 * @returns `seoTitle`, else the full title when it fits, else the part before the first colon.
 */
export function shortPostTitle(title: string, seoTitle?: string, max = MAX_TITLE_LENGTH): string {
  if (seoTitle && seoTitle.trim()) return seoTitle.trim();
  const full = title.trim();
  if (visibleLength(full) <= max) return full;
  const colon = full.indexOf(':');
  return colon > 0 ? full.slice(0, colon).trim() : full;
}

/**
 * Meta description cut at a word or sentence break so it is never chopped mid-word.
 * @param text Full description.
 * @param max Longest visible length allowed.
 * @returns The text unchanged when it fits, else the longest run of whole words that fits.
 */
export function clampDescription(text: string, max = MAX_DESCRIPTION_LENGTH): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (visibleLength(clean) <= max) return clean;
  const words = clean.split(' ');
  let out = '';
  for (const word of words) {
    const next = out ? `${out} ${word}` : word;
    if (visibleLength(next) > max) break;
    out = next;
  }
  return (out || [...clean].slice(0, max).join('')).replace(/[,:;]$/, '');
}
