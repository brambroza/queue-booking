import { longThaiDate, shortThaiDate, weekdayName, weekdayOfISO, type Translate } from '@/components/dashboard/dashboard-utils';
import { localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import type { ReportPreset } from '@/lib/reports/range-presets';

/**
 * Human label for the resolved report range, e.g. "พรุ่งนี้ · อาทิตย์ 13 ก.ย. 2569"
 * or "7 ก.ย. – 13 ก.ย. 2569". Weekday names come from the dashboard namespace.
 * @param lang Display language of the dates; Thai when omitted.
 */
export function reportRangeLabel(t: Translate, preset: ReportPreset, from: string, to: string, lang: Lang = 'th'): string {
  if (from === to) {
    const day = `${weekdayName(t, weekdayOfISO(from))} ${longThaiDate(from, lang)}`;
    if (preset === 'today') return `${t('preset_today', 'วันนี้')} · ${day}`;
    if (preset === 'tomorrow') return `${t('preset_tomorrow', 'พรุ่งนี้')} · ${day}`;
    return day;
  }
  return `${shortThaiDate(from, lang)} – ${longThaiDate(to, lang)}`;
}

/** File-name-safe stem for exports, e.g. `report-2026-09-12` or `report-2026-09-01_2026-09-30`. */
export function reportFileStem(from: string, to: string): string {
  return from === to ? `report-${from}` : `report-${from}_${to}`;
}

/**
 * Bangkok-formatted timestamp for the "generated at" footer.
 * @param lang Display language; Thai when omitted.
 */
export function formatGeneratedAt(iso: string, lang: Lang = 'th'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(localeTag(lang), { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
