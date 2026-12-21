/**
 * Emails for the monthly booking quota: one to the shop owner, one to the
 * GoAlong team. Pure builders (no I/O) so wording and escaping are tested.
 * Same card layout as the onboarding emails; sent from the SMTP sender
 * (info@goalong.co.th) by `sendCustomerEmail` / `sendSalesEmail`.
 */
import { escapeHtml } from '@/lib/notifications/sales-email';
import {
  EMAIL_BRAND,
  SUPPORT_CONTACT,
  contactBox,
  emailText,
  layout as emailLayout,
  ownerDisplayName,
  p as emailParagraph,
  type BuiltEmail,
} from '@/lib/notifications/onboarding-emails';
import { formatDate, localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { quotaPeriodLabel, quotaPeriodUnit } from '@/lib/subscription/billing-cycle';
import type { QuotaAlertThreshold } from '@/lib/subscription/quota-alerts';

/** Plan ladder for the "suggested next plan" line. */
const PLAN_LADDER = ['starter', 'professional', 'business', 'enterprise'] as const;

const PLAN_LABEL: Record<string, string> = {
  starter: 'Starter',
  professional: 'Professional',
  business: 'Business',
  enterprise: 'Enterprise',
};

/** Display name of a plan code ("professional" → "Professional"). */
export function planLabel(code: string | null | undefined): string {
  if (!code) return 'Starter';
  return PLAN_LABEL[code] ?? code;
}

/** The plan above `code`, or null at the top / for an unknown code. */
export function nextPlanCode(code: string | null | undefined): string | null {
  const i = PLAN_LADDER.indexOf((code ?? 'starter') as (typeof PLAN_LADDER)[number]);
  if (i < 0 || i >= PLAN_LADDER.length - 1) return null;
  return PLAN_LADDER[i + 1];
}

export type QuotaEmailInput = {
  ownerName: string;
  shopName: string;
  shopKey?: string | null;
  threshold: QuotaAlertThreshold;
  used: number;
  limit: number;
  /** Quota round, from `quotaPeriodKey` (calendar month or payment cycle). */
  period: string;
  planCode: string | null;
  /** Base app URL; links are left out when it is not https. */
  appUrl?: string | null;
};

const WARN = '#b26a00';
const CRIT = '#b3261e';

function toneFor(threshold: QuotaAlertThreshold): string {
  if (threshold >= 100) return CRIT;
  if (threshold >= 90) return WARN;
  return EMAIL_BRAND;
}

function httpsBase(appUrl: string | null | undefined): string | null {
  return appUrl && /^https:\/\//.test(appUrl) ? appUrl.replace(/\/+$/, '') : null;
}

/** Table-based progress bar (mail clients ignore most CSS). */
function usageBar(used: number, limit: number, color: string): string {
  const pct = Math.max(2, Math.min(100, Math.round((used / limit) * 100)));
  const rest = 100 - pct;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:999px;overflow:hidden;background:#e3ebe6;margin:6px 0 4px;"><tr>
<td width="${pct}%" style="background:${color};height:12px;font-size:0;line-height:0;">&nbsp;</td>${rest > 0 ? `<td width="${rest}%" style="height:12px;font-size:0;line-height:0;">&nbsp;</td>` : ''}
</tr></table>`;
}

/** Three-figure summary row: used / remaining / plan. */
function statRow(cells: Array<[string, string, string?]>): string {
  const tds = cells
    .map(
      ([label, value, color]) =>
        `<td style="padding:12px 10px;text-align:center;border-right:1px solid #dbe5de;"><div style="font-size:12px;color:#5b6b62;">${escapeHtml(label)}</div><div style="font-size:20px;font-weight:700;color:${color ?? '#14211a'};">${escapeHtml(value)}</div></td>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6faf7;border:1px solid #dbe5de;border-radius:10px;margin:14px 0 18px;"><tr>${tds}</tr></table>`;
}

function button(href: string, label: string, color: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;"><tr><td style="background:${color};border-radius:10px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:700;text-decoration:none;font-size:15px;">${escapeHtml(label)}</a></td></tr></table>`;
}

/**
 * Round of a quota in the email's language. Thai keeps the wording of
 * `quotaPeriodLabel` (Buddhist year); English prints "Dec 2026" for a calendar
 * month and "15 Dec 2026 – 14 Jan 2027" for a payment cycle.
 * @param period Period key from `quotaPeriodKey` (`yyyy-mm` or `from_to`).
 * @param lang Language of the email.
 */
export function quotaPeriodLabelFor(period: string, lang: Lang): string {
  if (lang === 'th') return quotaPeriodLabel(period);
  const range = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(period);
  if (range) return `${formatDate(range[1], lang)} – ${formatDate(range[2], lang)}`;
  const month = /^(\d{4})-(\d{2})$/.exec(period);
  if (!month) return period;
  return new Intl.DateTimeFormat(localeTag(lang), { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(Number(month[1]), Number(month[2]) - 1, 15)),
  );
}

/**
 * Owner email when usage crosses 80 / 90 / 100 % of the month's booking quota.
 *
 * @param input - Shop, usage and plan; text fields are escaped here.
 * @param lang - Language the owner reads (Thai when unknown).
 */
export function buildOwnerQuotaEmail(input: QuotaEmailInput, lang: Lang = 'th'): BuiltEmail {
  const t = (key: string, params?: Record<string, string | number>) => emailText(lang, key, params);
  const ownerName = ownerDisplayName(input.ownerName, lang);
  const owner = escapeHtml(ownerName);
  const shop = escapeHtml(input.shopName);
  const unit = t(quotaPeriodUnit(input.period) === 'รอบ' ? 'q_unit_round' : 'q_unit_month');
  const period = t('q_period', { unit, label: quotaPeriodLabelFor(input.period, lang) });
  const remaining = Math.max(0, input.limit - input.used);
  const full = input.threshold >= 100;
  const tone = toneFor(input.threshold);
  const plan = planLabel(input.planCode);
  const next = nextPlanCode(input.planCode);
  const base = httpsBase(input.appUrl);
  const planUrl = base ? `${base}/portal/settings` : null;

  const headline = full
    ? t('q_headline_full', { period, shop })
    : t('q_headline_pct', { period, shop, pct: input.threshold });

  const consequence = full
    ? t('q_consequence_full_html', { unit })
    : t('q_consequence_left_html', { remaining, unit });

  const html = emailLayout(
    [
      `<div style="border-left:4px solid ${tone};padding:2px 0 2px 14px;margin:0 0 18px;font-size:18px;font-weight:700;color:${tone};">${headline}</div>`,
      emailParagraph(t('q_greeting', { owner })),
      emailParagraph(t('q_intro_html', { shop, period })),
      statRow([
        [t('q_stat_used'), `${input.used} / ${input.limit}`, tone],
        [t('q_stat_left'), t('q_queues', { n: remaining })],
        [t('q_stat_plan'), plan],
      ]),
      usageBar(input.used, input.limit, tone),
      `<div style="font-size:12px;color:#5b6b62;margin:0 0 18px;">${t('q_count_note', { period, unit })}</div>`,
      emailParagraph(consequence),
      next
        ? emailParagraph(t('q_next_plan_html', { plan: escapeHtml(planLabel(next)) }))
        : emailParagraph(t('q_no_next_plan')),
      planUrl ? button(planUrl, full ? t('q_button_full') : t('q_button_view'), tone === EMAIL_BRAND ? EMAIL_BRAND : tone) : '',
      emailParagraph(t('q_contact_intro')),
      contactBox([
        [t('label_line_oa'), SUPPORT_CONTACT.line],
        [t('label_phone'), SUPPORT_CONTACT.phone],
        [t('label_email'), SUPPORT_CONTACT.emailSecondary],
      ]),
      emailParagraph(`${t('regards')}<br><b>QueueBooking Team</b><br>GO Along Co., Ltd.`),
      `<div style="font-size:12px;color:#8a978f;margin-top:8px;">${t('q_auto_note', { unit })}</div>`,
    ].join(''),
    lang,
  );

  const text = [
    full
      ? t('q_headline_full', { period, shop: input.shopName })
      : t('q_headline_pct', { period, shop: input.shopName, pct: input.threshold }),
    '',
    t('q_greeting', { owner: ownerName }),
    '',
    t('q_text_used', { used: input.used, limit: input.limit }),
    t('q_text_left', { remaining }),
    t('q_text_plan', { plan }),
    t('q_text_count', { period }),
    '',
    full ? t('q_text_full', { unit }) : t('q_text_left_note', { remaining }),
    next ? t('q_text_next_plan', { plan: planLabel(next) }) : '',
    planUrl ? t('q_text_plan_url', { url: planUrl }) : '',
    '',
    t('q_text_contacts', { line: SUPPORT_CONTACT.line, phone: SUPPORT_CONTACT.phone, email: SUPPORT_CONTACT.emailSecondary }),
    '',
    t('regards'),
    'QueueBooking Team',
    'GO Along Co., Ltd.',
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');

  const subject = full
    ? t('q_subject_full', { period, shop: input.shopName })
    : t('q_subject_pct', { shop: input.shopName, period, pct: input.threshold });
  return { subject, html, text };
}

export type AdminQuotaEmailInput = QuotaEmailInput & {
  ownerEmail: string | null;
  ownerPhone?: string | null;
  /** What happened to the owner email, shown so the team knows whether to call. */
  ownerEmailStatus: 'sent' | 'no_email' | 'failed';
  ownerLineStatus: 'sent' | 'not_linked' | 'failed';
};

/**
 * Internal email to the GoAlong team: a shop crossed a quota threshold — an
 * upgrade conversation to have now.
 */
export function buildAdminQuotaEmail(input: AdminQuotaEmailInput): BuiltEmail {
  const unit = quotaPeriodUnit(input.period);
  const periodLabel = quotaPeriodLabel(input.period);
  const tone = toneFor(input.threshold);
  const next = nextPlanCode(input.planCode);
  const base = httpsBase(input.appUrl);
  const adminUrl = base ? `${base}/portal/shop-subscriptions` : null;
  const status = {
    sent: 'ส่งแล้ว',
    no_email: 'ไม่มีอีเมลในระบบ',
    failed: 'ส่งไม่สำเร็จ',
    not_linked: 'ยังไม่ได้เชื่อม',
  } as const;

  const rows: Array<[string, string]> = [
    ['ร้าน', `${input.shopName}${input.shopKey ? ` (${input.shopKey})` : ''}`],
    ['การใช้งาน', `${input.used} / ${input.limit} คิว (${input.threshold}%) · ${unit} ${periodLabel}`],
    ['แพ็กเกจ', `${planLabel(input.planCode)}${next ? ` → แนะนำ ${planLabel(next)}` : ''}`],
    ['เจ้าของร้าน', input.ownerName],
    ['อีเมลเจ้าของ', `${input.ownerEmail ?? '-'} · ${status[input.ownerEmailStatus]}`],
    ['LINE เจ้าของ', status[input.ownerLineStatus]],
  ];
  if (input.ownerPhone) rows.push(['โทร', input.ownerPhone]);

  const table = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:7px 14px 7px 0;color:#5b6b62;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:7px 0;font-weight:600;">${escapeHtml(value)}</td></tr>`,
    )
    .join('');

  const html = emailLayout(
    [
      `<div style="border-left:4px solid ${tone};padding:2px 0 2px 14px;margin:0 0 18px;font-size:17px;font-weight:700;color:${tone};">${escapeHtml(input.shopName)} ใช้โควต้าการจองไปแล้ว ${input.threshold}%</div>`,
      usageBar(input.used, input.limit, tone),
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0 18px;font-size:15px;">${table}</table>`,
      emailParagraph(
        input.threshold >= 100
          ? `ร้านนี้รับคิวของ${unit}นี้เพิ่มไม่ได้แล้ว ควรติดต่อเจ้าของร้านวันนี้เพื่อปรับแพ็กเกจหรือเพิ่มโควต้า (override)`
          : 'ช่วงเวลาที่เหมาะกับการเสนออัปเกรด ร้านยังรับคิวได้ แต่จะเต็มในไม่ช้า',
      ),
      adminUrl ? button(adminUrl, 'เปิดหน้าแพ็กเกจร้าน', EMAIL_BRAND) : '',
      `<div style="font-size:12px;color:#8a978f;">บันทึกเป็น lead ใน Sales Inbox แล้ว (source quota_80)</div>`,
    ].join(''),
  );

  const text = [
    `${input.shopName} ใช้โควต้าการจองไปแล้ว ${input.threshold}%`,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    adminUrl ? `หน้าแพ็กเกจร้าน: ${adminUrl}` : '',
  ].join('\n');

  return { subject: `[Quota ${input.threshold}%] ${input.shopName} · ${input.used}/${input.limit} คิว (${periodLabel})`, html, text };
}
