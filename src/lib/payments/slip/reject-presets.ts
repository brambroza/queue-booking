import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

/**
 * One-tap reasons staff pick when rejecting a slip. The portal shows the label
 * in the staff member's language; the customer must read it in their own, so
 * the portal sends the code and the server words it per reader.
 */
export const SLIP_REJECT_CODES = ['amount', 'unclear', 'not_found', 'duplicate'] as const;

export type SlipRejectCode = (typeof SLIP_REJECT_CODES)[number];

/**
 * Narrow an unknown value to a preset code.
 * @param value Request field or stored value.
 */
export function isSlipRejectCode(value: unknown): value is SlipRejectCode {
  return typeof value === 'string' && (SLIP_REJECT_CODES as readonly string[]).includes(value);
}

/**
 * Wording of a preset reason for one reader.
 * @param code Preset code.
 * @param lang Reader's language (Thai by default: the text stored on the slip).
 */
export function slipRejectReasonText(code: SlipRejectCode, lang: Lang = 'th'): string {
  return serverT(lang, `linePay.reject_reason_${code}`);
}
