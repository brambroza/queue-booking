import { formatDate } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { formatThaiDateLabel } from '@/lib/utils/date-format';

/**
 * Date as a LINE card shows it. Thai keeps the label every card used before
 * (`formatThaiDateLabel`, Buddhist year); English is a Gregorian date.
 * @param input `YYYY-MM-DD` or an ISO timestamp.
 * @param lang Language of the card.
 */
export function cardDateLabel(input: string | null | undefined, lang: Lang = 'th'): string {
  return lang === 'th' ? formatThaiDateLabel(input) : formatDate(input, lang);
}
