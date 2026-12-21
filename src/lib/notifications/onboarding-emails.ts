import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';
import { escapeHtml } from '@/lib/notifications/sales-email';
import { FALLBACK_OWNER_NAME } from '@/lib/notifications/shop-owner-contact';

/** The two onboarding emails a super_admin can send from the shop list. */
export const ONBOARDING_EMAIL_KINDS = ['setup_guide', 'go_live'] as const;
export type OnboardingEmailKind = (typeof ONBOARDING_EMAIL_KINDS)[number];

/** Support details printed in both emails. One place, so a number change is one edit. */
export const SUPPORT_CONTACT = {
  line: '@queuebooking',
  phone: '085-608-3298',
  emailPrimary: 'amnart.gl@gmail.com',
  emailSecondary: 'info@goalong.co.th',
  website: 'https://queuebooking.com',
} as const;

export type BuiltEmail = { subject: string; html: string; text: string };

export const EMAIL_BRAND = '#0e9f5a';
export const EMAIL_BRAND_DEEP = '#0a6b3d';
const BRAND = EMAIL_BRAND;
const BRAND_DEEP = EMAIL_BRAND_DEEP;

/**
 * Text of the `email` namespace in one language.
 * @param lang Language of the email.
 * @param key Key without the namespace.
 * @param params Values for `{name}` placeholders (escape them first for `_html` keys).
 */
export function emailText(lang: Lang, key: string, params?: Record<string, string | number> | null): string {
  return serverT(lang, `email.${key}`, params);
}

/**
 * Name to greet the owner with. The neutral Thai word used when no name is on
 * file becomes its English counterpart in an English email; a real name is
 * never changed.
 * @param name Name from `resolveShopOwnerContact`.
 * @param lang Language of the email.
 */
export function ownerDisplayName(name: string, lang: Lang): string {
  return lang !== 'th' && name === FALLBACK_OWNER_NAME ? emailText(lang, 'fallback_owner') : name;
}

/**
 * Wraps paragraphs in the shared card layout. Table-based and inline-styled for mail clients.
 * @param innerHtml Body markup, already escaped where needed.
 * @param lang Language of the email (sets `<html lang>` and the header tagline).
 */
export function layout(innerHtml: string, lang: Lang = 'th'): string {
  return `<!doctype html>
<html lang="${lang}"><body style="margin:0;padding:0;background:#f1f5f2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f2;padding:24px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;font-family:'Sarabun','Noto Sans Thai',Tahoma,Arial,sans-serif;color:#14211a;">
    <tr><td style="background:${BRAND_DEEP};padding:20px 28px;color:#ffffff;font-size:18px;font-weight:700;">QueueBooking <span style="font-weight:400;opacity:.85;font-size:14px;">${escapeHtml(emailText(lang, 'tagline'))}</span></td></tr>
    <tr><td style="padding:28px;font-size:16px;line-height:1.7;">${innerHtml}</td></tr>
    <tr><td style="background:#f6faf7;padding:16px 28px;font-size:13px;color:#5b6b62;border-top:1px solid #dbe5de;">QueueBooking by GO Along Co., Ltd. · <a href="${SUPPORT_CONTACT.website}" style="color:${BRAND};text-decoration:none;">queuebooking.com</a></td></tr>
  </table>
</td></tr></table></body></html>`;
}

/** One paragraph of the card layout. `html` must already be escaped where needed. */
export const p = (html: string) => `<p style="margin:0 0 14px;">${html}</p>`;

/**
 * Label / value box (support contacts). Both sides are escaped here.
 * @param rows Pairs of label and value.
 */
export function contactBox(rows: Array<[string, string]>): string {
  const lines = rows
    .map(([label, value]) => `<tr><td style="padding:3px 14px 3px 0;color:#5b6b62;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:3px 0;font-weight:700;">${escapeHtml(value)}</td></tr>`)
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="background:#f1f7f3;border-radius:10px;padding:12px 16px;margin:4px 0 18px;width:100%;"><tr><td><table role="presentation" cellpadding="0" cellspacing="0">${lines}</table></td></tr></table>`;
}

/**
 * Email 1, sent after sign-up while LINE OA is still not connected: a nudge to
 * start setup, with the LINE OA setup guide attached.
 *
 * @param input.ownerName - Greeting name; falls back to a neutral word upstream.
 * @param lang - Language the owner reads (Thai when unknown).
 */
export function buildSetupGuideEmail(input: { ownerName: string }, lang: Lang = 'th'): BuiltEmail {
  const t = (key: string, params?: Record<string, string | number>) => emailText(lang, key, params);
  const ownerName = ownerDisplayName(input.ownerName, lang);
  const html = layout(
    [
      p(t('sg_greeting', { owner: escapeHtml(ownerName) })),
      p(`${t('sg_thanks')} 🎉`),
      p(t('sg_status')),
      `<table role="presentation" cellpadding="0" cellspacing="0" style="background:#e4f5ec;border-radius:10px;margin:0 0 18px;width:100%;"><tr><td style="padding:14px 16px;font-size:15px;"><b>${t('sg_attach_label')}</b> ${t('sg_attach_body')}</td></tr></table>`,
      p(t('sg_contact_intro')),
      contactBox([
        [t('label_email'), SUPPORT_CONTACT.emailPrimary],
        [t('label_phone'), SUPPORT_CONTACT.phone],
        [t('label_line'), SUPPORT_CONTACT.line],
      ]),
      p(t('sg_closing')),
      p(`${t('regards')}<br><b>QueueBooking Team</b><br><a href="https://queuebooking.com" style="color:#0e9f5a;">https://queuebooking.com</a>`),
    ].join(''),
    lang,
  );

  const text = [
    t('sg_greeting', { owner: ownerName }),
    '',
    t('sg_thanks'),
    '',
    t('sg_status'),
    t('sg_attach_text'),
    '',
    t('sg_contact_intro'),
    `${t('label_email')}: ${SUPPORT_CONTACT.emailPrimary}`,
    `${t('label_phone')}: ${SUPPORT_CONTACT.phone}`,
    `${t('label_line')}: ${SUPPORT_CONTACT.line}`,
    '',
    t('sg_closing'),
    '',
    t('regards'),
    'QueueBooking Team',
    SUPPORT_CONTACT.website,
  ].join('\n');

  return { subject: t('sg_subject'), html, text };
}

/**
 * Email 2, sent once all five setup steps are done and the shop has left the
 * trial (demo) mode: it can take real customers.
 *
 * @param input.ownerName - Greeting name.
 * @param input.shopName - Shop shown in the subject and body.
 * @param lang - Language the owner reads (Thai when unknown).
 */
export function buildGoLiveEmail(input: { ownerName: string; shopName: string }, lang: Lang = 'th'): BuiltEmail {
  const t = (key: string, params?: Record<string, string | number>) => emailText(lang, key, params);
  const ownerName = ownerDisplayName(input.ownerName, lang);
  const shop = escapeHtml(input.shopName);
  const emails = `${SUPPORT_CONTACT.emailPrimary} , ${SUPPORT_CONTACT.emailSecondary}`;
  const html = layout(
    [
      p(t('gl_greeting', { owner: escapeHtml(ownerName) })),
      p(t('gl_thanks')),
      p(t('gl_ready_html', { shop })),
      p(t('gl_contact_intro')),
      contactBox([
        [t('label_line_oa'), SUPPORT_CONTACT.line],
        [t('label_phone'), SUPPORT_CONTACT.phone],
        [t('label_email'), emails],
      ]),
      p(t('gl_wish', { shop })),
      p(`${t('regards')}<br><b>${t('signer')}</b><br>QueueBooking by GO Along Co., Ltd.<br><a href="https://queuebooking.com" style="color:#0e9f5a;">https://queuebooking.com</a>`),
    ].join(''),
    lang,
  );

  const text = [
    t('gl_greeting', { owner: ownerName }),
    '',
    t('gl_thanks'),
    '',
    t('gl_ready', { shop: input.shopName }),
    '',
    t('gl_contact_intro'),
    `${t('label_line_oa')}: ${SUPPORT_CONTACT.line}`,
    `${t('label_phone')}: ${SUPPORT_CONTACT.phone}`,
    `${t('label_email')}: ${emails}`,
    '',
    t('gl_wish', { shop: input.shopName }),
    '',
    t('regards'),
    t('signer'),
    'QueueBooking by GO Along Co., Ltd.',
    SUPPORT_CONTACT.website,
  ].join('\n');

  return { subject: t('gl_subject', { shop: input.shopName }), html, text };
}
