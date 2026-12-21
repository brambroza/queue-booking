import type { Dictionary } from '@/lib/i18n/dictionary';
import { apiDictionary } from '@/lib/i18n/dictionaries/api';
import { langDictionary } from '@/lib/i18n/dictionaries/lang';
import { lineDictionary } from '@/lib/i18n/dictionaries/line';
import { lineBotDictionary } from '@/lib/i18n/dictionaries/line-bot';
import { linePayDictionary } from '@/lib/i18n/dictionaries/line-pay';
import { liffDictionary } from '@/lib/i18n/dictionaries/liff';
import { liffFnbDictionary } from '@/lib/i18n/dictionaries/liff-fnb';
import { liffPayDictionary } from '@/lib/i18n/dictionaries/liff-pay';
import { portalFormsDictionary } from '@/lib/i18n/dictionaries/portal-forms';
import { portalBookingsDictionary } from '@/lib/i18n/dictionaries/portal-bookings';
import { portalSettingsDictionary } from '@/lib/i18n/dictionaries/portal-settings';
import { portalOpsDictionary } from '@/lib/i18n/dictionaries/portal-ops';
import { portalShellDictionary } from '@/lib/i18n/dictionaries/portal-shell';
import { portalAdminDictionary } from '@/lib/i18n/dictionaries/portal-admin';
import { portalCatalogDictionary } from '@/lib/i18n/dictionaries/portal-catalog';
import { apiStaffDictionary } from '@/lib/i18n/dictionaries/api-staff';
import { emailDictionary } from '@/lib/i18n/dictionaries/email';
import { signageDictionary } from '@/lib/i18n/dictionaries/signage';

/**
 * Namespaces declared with `defineDictionary` (one file per namespace).
 * New texts go here, not into the legacy `fallback.ts` maps.
 */
export const DICTIONARIES: Dictionary[] = [langDictionary, liffDictionary, liffFnbDictionary, liffPayDictionary, apiDictionary, lineDictionary, linePayDictionary, lineBotDictionary,
  portalFormsDictionary, portalBookingsDictionary, portalSettingsDictionary, portalOpsDictionary, portalShellDictionary, portalAdminDictionary, portalCatalogDictionary, apiStaffDictionary, emailDictionary, signageDictionary,
];
