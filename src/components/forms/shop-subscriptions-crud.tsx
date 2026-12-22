'use client';

import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ForwardToInboxRoundedIcon from '@mui/icons-material/ForwardToInboxRounded';
import MarkEmailReadRoundedIcon from '@mui/icons-material/MarkEmailReadRounded';
import { ActionIconGroup } from '@/components/ui/action-icon-group';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { TablePaginationControls } from '@/components/ui/table-pagination-controls';
import { formatDate as formatDateI18n, formatDateTime as formatDateTimeI18n, formatNumber } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { Lang } from '@/lib/i18n/types';
import { type SetupStatus } from '@/lib/onboarding/status';
import { PlatformOaSetup, ShopLineCell, ShopLinePanel, useShopLineStatuses } from '@/components/admin/shop-line-link';
import { PlatformOaBotCard } from '@/components/admin/platform-oa-bot-card';
import { QuotaEmailPanel } from '@/components/admin/quota-email-panel';
import { ShopAddonsPanel } from '@/components/admin/shop-addons-panel';
import { quotaAnchorDay, quotaBounds, quotaRangeLabel } from '@/lib/subscription/billing-cycle';
import { getTodayISOInBangkok } from '@/lib/utils/date-format';

/** Plan code every shop falls back to. Mirrors FREE_PLAN_CODE in src/lib/subscription/enforcement.ts */
const FREE_PLAN_CODE = 'starter';

/** Bucket of shops without a subscription row in the per-plan summary. */
const NO_SUB_KEY = '__no_subscription__';

/** Expiry inside this window is worth flagging before it lapses. */
const EXPIRING_SOON_DAYS = 30;

const DAY_MS = 1000 * 60 * 60 * 24;

type LimitKey = 'max_branches' | 'max_services' | 'max_staff' | 'max_resources' | 'max_monthly_bookings';
type OverrideKey =
  | 'max_branches_override'
  | 'max_services_override'
  | 'max_staff_override'
  | 'max_resources_override'
  | 'max_monthly_bookings_override';
type UsageKey = 'branches' | 'services' | 'staff' | 'resources' | 'bookings';

type PlanLimits = Record<LimitKey, number | null>;

type Plan = {
  id: string;
  code: string;
  name: string;
  /** Optional: pricing columns arrive with migration 202608190001_revenue_ops.sql */
  price_monthly?: number | null;
  currency?: string | null;
} & Partial<PlanLimits>;

type Shop = {
  id: string;
  name: string;
  shop_key: string;
  phone?: string | null;
  email?: string | null;
  /** true = still in the sandbox (trial); false/absent = running for real. */
  demo_mode_enabled?: boolean | null;
  companies?: { name?: string; owner_name?: string | null; phone?: string | null; email?: string | null } | null;
};

type OwnerContact = {
  shop_id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  /** false = auth listing unavailable, so the dates below mean "unknown", not "never". */
  auth_known?: boolean;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
  account_created_at?: string | null;
};

type EmailKind = 'setup_guide' | 'go_live';
type EmailLog = Partial<Record<EmailKind, string>>;

/** A repeat of the same email inside this window asks for an extra tick, matching the server. */
const RECENT_SEND_MS = 10 * 60 * 1000;

/** Setup progress and trial/live mode of one shop, as shown in the list. */
function SetupCell({ setup, demo, sent }: { setup: SetupStatus | undefined; demo: boolean; sent?: EmailLog }) {
  const { t, lang } = useTranslation('portalAdmin');
  const missing = setup ? setup.steps.filter((st) => !st.done).map((st) => t(`sub.step_${st.key}`)) : [];
  const complete = Boolean(setup) && missing.length === 0;
  return (
    <div className="text-xs leading-relaxed whitespace-nowrap">
      <Badge label={demo ? t('sub.mode_trial') : t('sub.mode_live')} tone={demo ? 'warn' : 'ok'} />
      {setup ? (
        <>
          <div className="mt-1.5 flex items-center gap-1.5" title={setup.steps.map((st) => `${st.done ? '✓' : '○'} ${t(`sub.step_${st.key}`)}`).join('\n')}>
            <span className="inline-flex gap-0.5" role="img" aria-label={t('sub.setup_progress', undefined, { done: setup.completed, total: setup.total })}>
              {setup.steps.map((st) => (
                <span
                  key={st.key}
                  className="h-1.5 w-4 rounded-full"
                  style={{ background: st.done ? 'var(--brand)' : 'var(--line)' }}
                />
              ))}
            </span>
            <span style={{ color: complete ? TONE_COLOR.ok : 'var(--text)' }}>
              {setup.completed}/{setup.total}
            </span>
          </div>
          <div style={{ color: complete ? TONE_COLOR.ok : 'var(--muted)' }}>{complete ? t('sub.setup_complete') : t('sub.setup_missing', undefined, { list: missing.join(', ') })}</div>
        </>
      ) : (
        <div className="mt-1" style={{ color: 'var(--muted)' }}>
          {t('sub.setup_unknown')}
        </div>
      )}
      {sent?.setup_guide ? (
        <div className="mt-1" style={{ color: 'var(--muted)' }} title={formatDateTime(sent.setup_guide, lang)}>
          {t('sub.guide_sent')} {formatDate(sent.setup_guide, lang)}
        </div>
      ) : null}
      {sent?.go_live ? (
        <div style={{ color: 'var(--muted)' }} title={formatDateTime(sent.go_live, lang)}>
          {t('sub.golive_sent')} {formatDate(sent.go_live, lang)}
        </div>
      ) : null}
    </div>
  );
}

/** A shop with no owner login for this long is a churn signal, not just a quiet week. */
const DORMANT_DAYS = 30;

/** Where a contact detail came from, so a super_admin knows who they are calling. */
type ContactSource = 'shop' | 'company' | 'owner';

/** Dictionary key of the source note; the shop's own details need none. */
const CONTACT_SOURCE_KEY: Record<ContactSource, string> = {
  shop: '',
  company: 'sub.src_company',
  owner: 'sub.src_owner',
};

type Sub = {
  shop_id: string;
  plan_id?: string | null;
  plan_code?: string | null;
  starts_at?: string | null;
  expires_at?: string | null;
  updated_at?: string | null;
  is_active: boolean;
  max_branches_override?: number | null;
  max_services_override?: number | null;
  max_staff_override?: number | null;
  max_resources_override?: number | null;
  max_monthly_bookings_override?: number | null;
  note?: string | null;
  /** Absent before migration 202611300001; then the checkbox is hidden. */
  exclude_pickup_from_quota?: boolean | null;
  subscription_plans?: ({ name?: string; code?: string } & Partial<PlanLimits>) | null;
};

type ShopUsage = Record<UsageKey, number>;

type DailyPoint = { date: string; count: number };

/** Per-day booking load, for judging whether a plan's monthly quota matches the real daily peak. */
type DailyUsage = {
  days: number;
  series: DailyPoint[];
  total: number;
  averagePerDay: number;
  averagePerActiveDay: number;
  peak: DailyPoint | null;
  today: number;
  activeDays: number;
};

type UsageResponse = {
  usage: ShopUsage;
  quota_period?: { from: string; to: string; by_payment_cycle: boolean };
  daily?: DailyUsage | null;
  effective: { plan_code: string | null; limits: PlanLimits; active: boolean; downgraded: boolean };
};

const LIMIT_FIELDS: Array<{ limitKey: LimitKey; overrideKey: OverrideKey; usageKey: UsageKey; labelKey: string; shortKey: string }> = [
  { limitKey: 'max_branches', overrideKey: 'max_branches_override', usageKey: 'branches', labelKey: 'sub.f_branches', shortKey: 'sub.f_branches' },
  { limitKey: 'max_services', overrideKey: 'max_services_override', usageKey: 'services', labelKey: 'sub.f_services', shortKey: 'sub.f_services' },
  { limitKey: 'max_staff', overrideKey: 'max_staff_override', usageKey: 'staff', labelKey: 'sub.f_staff', shortKey: 'sub.f_staff' },
  { limitKey: 'max_resources', overrideKey: 'max_resources_override', usageKey: 'resources', labelKey: 'sub.f_resources', shortKey: 'sub.f_resources' },
  {
    limitKey: 'max_monthly_bookings',
    overrideKey: 'max_monthly_bookings_override',
    usageKey: 'bookings',
    labelKey: 'sub.f_bookings',
    shortKey: 'sub.f_bookings_short',
  },
];

type StatusTone = 'ok' | 'warn' | 'danger' | 'neutral';

/** Translator returned by `useTranslation`. */
type Translate = (key: string, fallback?: string, params?: Record<string, string | number>) => string;

type RowState = {
  hasSub: boolean;
  planCode: string;
  planName: string | null;
  suspended: boolean;
  expired: boolean;
  /** Paid plan lapsed: the shop keeps running on free-tier limits. */
  downgraded: boolean;
  expiringSoon: boolean;
  daysRemaining: number | null;
  limits: PlanLimits;
  overridden: Record<LimitKey, boolean>;
};

function toNullableInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function planToLimits(plan: Partial<PlanLimits> | null | undefined): PlanLimits {
  return {
    max_branches: toNullableInt(plan?.max_branches),
    max_services: toNullableInt(plan?.max_services),
    max_staff: toNullableInt(plan?.max_staff),
    max_resources: toNullableInt(plan?.max_resources),
    max_monthly_bookings: toNullableInt(plan?.max_monthly_bookings),
  };
}

/** A plan limit as text; null = unlimited. */
function formatLimit(value: number | null): string {
  return value === null ? '∞' : formatNumber(value);
}

/**
 * Date for the list and drawer; '-' when missing.
 * @param value ISO timestamp.
 * @param lang Display language (Thai keeps the format this screen always had).
 */
function formatDate(value: string | null | undefined, lang: Lang): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return lang === 'th' ? d.toLocaleDateString('th-TH', { dateStyle: 'medium' }) : formatDateI18n(d, lang, 'medium');
}

/**
 * Date + time for the list and drawer; '-' when missing.
 * @param value ISO timestamp.
 * @param lang Display language (Thai keeps the format this screen always had).
 */
function formatDateTime(value: string | null | undefined, lang: Lang): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return lang === 'th' ? d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : formatDateTimeI18n(d, lang, 'medium');
}

/**
 * Day range of a quota round.
 * @param bounds First and last day (yyyy-mm-dd).
 * @param lang Display language.
 */
function roundLabel(bounds: { from: string; to: string }, lang: Lang): string {
  if (lang === 'th') return quotaRangeLabel(bounds);
  return `${formatDateI18n(bounds.from, lang, 'short')} – ${formatDateI18n(bounds.to, lang, 'short')}`;
}

/** Whole days between now and a timestamp, or null when the timestamp is missing/invalid. */
function daysSince(value?: string | null): number | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor((Date.now() - d.getTime()) / DAY_MS);
}

/**
 * "today / yesterday / N days ago".
 * @param days Whole days since the event.
 * @param t Translator of the `portalAdmin` namespace.
 */
function relativeDayLabel(days: number, t: Translate): string {
  if (days <= 0) return t('sub.today');
  if (days === 1) return t('sub.yesterday');
  return t('sub.days_ago', undefined, { days });
}

/** Login + verification state of the owner account, as the list and summary both read it. */
type AccountState = {
  /** Auth listing readable at all — false means every field below is unknown. */
  known: boolean;
  lastSignInAt: string | null;
  daysSinceSignIn: number | null;
  neverSignedIn: boolean;
  dormant: boolean;
  verified: boolean;
};

/**
 * Owner-account signals for one shop.
 *
 * @param owner - Owner contact row for the shop, when one is mapped.
 */
function resolveAccountState(owner: OwnerContact | undefined): AccountState {
  const known = Boolean(owner?.auth_known);
  const lastSignInAt = owner?.last_sign_in_at ?? null;
  const days = daysSince(lastSignInAt);
  return {
    known,
    lastSignInAt,
    daysSinceSignIn: days,
    neverSignedIn: known && !lastSignInAt,
    dormant: days !== null && days >= DORMANT_DAYS,
    verified: Boolean(owner?.email_confirmed_at),
  };
}

type ResolvedContact = {
  phone: string | null;
  phoneSource: ContactSource | null;
  email: string | null;
  emailSource: ContactSource | null;
  contactName: string | null;
};

function firstFilled(candidates: Array<[ContactSource, string | null | undefined]>): [string, ContactSource] | null {
  for (const [source, value] of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return [trimmed, source];
  }
  return null;
}

/**
 * Phone and email for a shop, falling back shop → company → owner account.
 * A shop that registered yesterday often has contact details only on its owner
 * login, and an empty cell here means nobody to call about renewal.
 *
 * @param shop - Shop row with its company join.
 * @param owner - Owner account contact for that shop, when one is mapped.
 */
function resolveContact(shop: Shop, owner: OwnerContact | undefined): ResolvedContact {
  const phone = firstFilled([
    ['shop', shop.phone],
    ['company', shop.companies?.phone],
    ['owner', owner?.phone],
  ]);
  const email = firstFilled([
    ['shop', shop.email],
    ['company', shop.companies?.email],
    ['owner', owner?.email],
  ]);
  const name = firstFilled([
    ['company', shop.companies?.owner_name],
    ['owner', owner?.full_name],
  ]);

  return {
    phone: phone?.[0] ?? null,
    phoneSource: phone?.[1] ?? null,
    email: email?.[0] ?? null,
    emailSource: email?.[1] ?? null,
    contactName: name?.[0] ?? null,
  };
}

/**
 * Effective entitlement for one shop, mirroring getShopSubscriptionState in
 * src/lib/subscription/enforcement.ts. Kept client-side so the list stays a
 * single request: counting or resolving per shop on the server would be one
 * round trip per row.
 *
 * @param sub - Subscription row for the shop, or undefined when the shop has none.
 * @param starterLimits - Free-tier limits, read from the starter plan row.
 */
function resolveRowState(sub: Sub | undefined, starterLimits: PlanLimits): RowState {
  if (!sub) {
    return {
      hasSub: false,
      planCode: FREE_PLAN_CODE,
      planName: null,
      suspended: false,
      expired: false,
      downgraded: false,
      expiringSoon: false,
      daysRemaining: null,
      limits: starterLimits,
      overridden: { max_branches: false, max_services: false, max_staff: false, max_resources: false, max_monthly_bookings: false },
    };
  }

  const plan = sub.subscription_plans ?? null;
  const planLimits = planToLimits(plan);
  const planCode = sub.plan_code ?? plan?.code ?? FREE_PLAN_CODE;

  const expiresAt = sub.expires_at ? new Date(String(sub.expires_at)) : null;
  const validExpiry = expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null;
  const expired = Boolean(validExpiry && validExpiry.getTime() < Date.now());
  const daysRemaining = validExpiry ? Math.ceil((validExpiry.getTime() - Date.now()) / DAY_MS) : null;
  const downgraded = expired && planCode !== FREE_PLAN_CODE;

  const overridden = {
    max_branches: toNullableInt(sub.max_branches_override) !== null,
    max_services: toNullableInt(sub.max_services_override) !== null,
    max_staff: toNullableInt(sub.max_staff_override) !== null,
    max_resources: toNullableInt(sub.max_resources_override) !== null,
    max_monthly_bookings: toNullableInt(sub.max_monthly_bookings_override) !== null,
  };

  const limits: PlanLimits = downgraded
    ? starterLimits
    : {
        max_branches: toNullableInt(sub.max_branches_override) ?? planLimits.max_branches,
        max_services: toNullableInt(sub.max_services_override) ?? planLimits.max_services,
        max_staff: toNullableInt(sub.max_staff_override) ?? planLimits.max_staff,
        max_resources: toNullableInt(sub.max_resources_override) ?? planLimits.max_resources,
        max_monthly_bookings: toNullableInt(sub.max_monthly_bookings_override) ?? planLimits.max_monthly_bookings,
      };

  return {
    hasSub: true,
    planCode,
    planName: plan?.name ?? null,
    suspended: sub.is_active === false,
    expired,
    downgraded,
    expiringSoon: daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= EXPIRING_SOON_DAYS,
    daysRemaining,
    limits,
    overridden: downgraded
      ? { max_branches: false, max_services: false, max_staff: false, max_resources: false, max_monthly_bookings: false }
      : overridden,
  };
}

/** Single badge per row: the most urgent condition wins. */
function statusBadge(state: RowState, t: Translate): { label: string; tone: StatusTone } {
  if (state.suspended) return { label: t('sub.st_suspended'), tone: 'danger' };
  if (state.downgraded) return { label: t('sub.st_expired_free'), tone: 'danger' };
  if (!state.hasSub) return { label: t('sub.no_sub'), tone: 'neutral' };
  if (state.expiringSoon) return { label: t('sub.st_expiring', undefined, { days: state.daysRemaining ?? 0 }), tone: 'warn' };
  return { label: t('sub.st_active'), tone: 'ok' };
}

const TONE_COLOR: Record<StatusTone, string> = {
  ok: 'var(--brand)',
  warn: '#d97706',
  danger: '#dc2626',
  neutral: 'var(--muted)',
};

function Badge({ label, tone }: { label: string; tone: StatusTone }) {
  const color = TONE_COLOR[tone];
  return (
    <span
      className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ color, borderColor: color, background: `color-mix(in srgb, ${color} 10%, transparent)` }}
    >
      {label}
    </span>
  );
}

/** Phone/email with a note when the value came from the company or owner account, not the shop. */
function ContactLines({ contact, showName = true }: { contact: ResolvedContact; showName?: boolean }) {
  const { t } = useTranslation('portalAdmin');
  if (!contact.phone && !contact.email) {
    return (
      <span className="text-xs" style={{ color: 'var(--muted)' }}>
        {t('sub.no_contact')}
      </span>
    );
  }

  const sourceTag = (source: ContactSource | null) =>
    source && CONTACT_SOURCE_KEY[source] ? (
      <span className="ml-1" style={{ color: 'var(--muted)' }}>
        ({t(CONTACT_SOURCE_KEY[source])})
      </span>
    ) : null;

  return (
    <div className="text-xs leading-relaxed">
      {showName && contact.contactName ? <div style={{ color: 'var(--text)' }}>{contact.contactName}</div> : null}
      {contact.phone ? (
        <div>
          <a href={`tel:${contact.phone}`} style={{ color: 'var(--brand)' }}>
            {contact.phone}
          </a>
          {sourceTag(contact.phoneSource)}
        </div>
      ) : null}
      {contact.email ? (
        <div>
          <a href={`mailto:${contact.email}`} style={{ color: 'var(--brand)' }}>
            {contact.email}
          </a>
          {sourceTag(contact.emailSource)}
        </div>
      ) : null}
    </div>
  );
}

/** Last login and email verification of the owner account, in one table cell. */
function AccountCell({ account }: { account: AccountState }) {
  const { t, lang } = useTranslation('portalAdmin');
  if (!account.known) {
    return (
      <span className="text-xs" style={{ color: 'var(--muted)' }}>
        {t('sub.no_account')}
      </span>
    );
  }

  const signInLabel = account.neverSignedIn
    ? t('sub.never_signed_in')
    : account.daysSinceSignIn === null
      ? '-'
      : relativeDayLabel(account.daysSinceSignIn, t);

  const signInColor = account.neverSignedIn ? TONE_COLOR.danger : account.dormant ? TONE_COLOR.warn : 'var(--text)';

  return (
    <div className="text-xs leading-relaxed whitespace-nowrap">
      <div style={{ color: signInColor }} title={account.lastSignInAt ? formatDateTime(account.lastSignInAt, lang) : undefined}>
        {signInLabel}
      </div>
      <div className="mt-1">
        <Badge label={account.verified ? t('sub.verified') : t('sub.unverified')} tone={account.verified ? 'ok' : 'warn'} />
      </div>
    </div>
  );
}

/** Per-day booking load over the trailing window — the shape a monthly quota hides. */
function DailyUsagePanel({ daily }: { daily: DailyUsage }) {
  const { t } = useTranslation('portalAdmin');
  const queues = (n: string) => t('sub.n_queues', undefined, { n });
  const max = daily.peak?.count ?? 0;
  const stats: Array<{ label: string; value: string; tone?: string }> = [
    { label: t('sub.today'), value: queues(formatNumber(daily.today)) },
    { label: t('sub.avg_day', undefined, { days: daily.days }), value: queues(daily.averagePerDay.toFixed(1)) },
    { label: t('sub.avg_active_day'), value: queues(daily.averagePerActiveDay.toFixed(1)) },
    {
      label: t('sub.peak'),
      value: daily.peak ? `${queues(formatNumber(daily.peak.count))} (${daily.peak.date.slice(5)})` : '-',
      tone: TONE_COLOR.warn,
    },
    { label: t('sub.total_days', undefined, { days: daily.days }), value: queues(formatNumber(daily.total)) },
    { label: t('sub.active_days'), value: t('sub.n_days', undefined, { n: `${daily.activeDays}/${daily.days}` }) },
  ];

  return (
    <div>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="text-sm">
            <div className="text-xs" style={{ color: 'var(--muted)' }}>
              {s.label}
            </div>
            <div style={{ color: s.tone ?? 'var(--text)', fontWeight: 600 }}>{s.value}</div>
          </div>
        ))}
      </div>

      {max > 0 ? (
        <div className="mt-3">
          <div className="flex h-16 items-end gap-[2px]">
            {daily.series.map((point) => (
              <div
                key={point.date}
                className="flex-1 rounded-sm"
                title={`${point.date}: ${queues(String(point.count))}`}
                style={{
                  height: `${Math.max(point.count === 0 ? 2 : 8, (point.count / max) * 100)}%`,
                  background: point.count === 0 ? 'var(--line)' : 'var(--brand)',
                  opacity: point.count === 0 ? 1 : 0.35 + 0.65 * (point.count / max),
                }}
              />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs" style={{ color: 'var(--muted)' }}>
            <span>{daily.series[0]?.date.slice(5)}</span>
            <span>{daily.series[daily.series.length - 1]?.date.slice(5)}</span>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
          {t('sub.no_queues_window', undefined, { days: daily.days })}
        </p>
      )}
    </div>
  );
}

function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <label className={className}>
      <span className="mb-1 block text-xs font-medium" style={{ color: 'var(--muted)' }}>
        {label}
      </span>
      {children}
      {hint ? (
        <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>
          {hint}
        </span>
      ) : null}
    </label>
  );
}

/** Plans, limits, expiry and onboarding of every shop (super_admin). */
export function ShopSubscriptionsCrud() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalAdmin');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [owners, setOwners] = useState<OwnerContact[]>([]);
  const [setupByShop, setSetupByShop] = useState<Record<string, SetupStatus>>({});
  const [emailLog, setEmailLog] = useState<Record<string, EmailLog>>({});
  const [sendingKey, setSendingKey] = useState('');
  const shopLine = useShopLineStatuses();
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Shop | null>(null);
  const [saving, setSaving] = useState(false);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [draft, setDraft] = useState<Record<string, string | boolean>>({
    shop_id: '',
    plan_id: '',
    expires_at: '',
    is_active: true,
    max_branches_override: '',
    max_services_override: '',
    max_staff_override: '',
    max_resources_override: '',
    max_monthly_bookings_override: '',
    note: '',
    exclude_pickup_from_quota: false,
  });

  const subMap = useMemo(() => new Map(subs.map((s) => [s.shop_id, s])), [subs]);
  const ownerMap = useMemo(() => new Map(owners.map((o) => [o.shop_id, o])), [owners]);

  const starterLimits = useMemo(
    () => planToLimits(plans.find((p) => p.code === FREE_PLAN_CODE) ?? null),
    [plans],
  );

  const rows = useMemo(
    () =>
      shops.map((shop) => {
        const sub = subMap.get(shop.id);
        const owner = ownerMap.get(shop.id);
        return {
          shop,
          sub,
          state: resolveRowState(sub, starterLimits),
          contact: resolveContact(shop, owner),
          account: resolveAccountState(owner),
          setup: setupByShop[shop.id] as SetupStatus | undefined,
        };
      }),
    [shops, subMap, ownerMap, starterLimits, setupByShop],
  );

  const paged = useMemo(() => rows.slice((page - 1) * rowsPerPage, page * rowsPerPage), [rows, page, rowsPerPage]);

  const summary = useMemo(() => {
    const byPlan = new Map<string, number>();
    let suspended = 0;
    let expired = 0;
    let expiringSoon = 0;
    let noSub = 0;
    let noContact = 0;
    let unverified = 0;
    let neverSignedIn = 0;
    let dormant = 0;
    let trial = 0;
    let live = 0;

    rows.forEach(({ state, contact, account, shop }) => {
      if (shop.demo_mode_enabled) trial += 1;
      else live += 1;
      if (!contact.phone && !contact.email) noContact += 1;
      if (account.known && !account.verified) unverified += 1;
      if (account.neverSignedIn) neverSignedIn += 1;
      if (account.dormant) dormant += 1;
      const key = state.hasSub ? state.planCode : NO_SUB_KEY;
      byPlan.set(key, (byPlan.get(key) ?? 0) + 1);
      if (state.suspended) suspended += 1;
      if (state.downgraded) expired += 1;
      if (state.expiringSoon) expiringSoon += 1;
      if (!state.hasSub) noSub += 1;
    });

    return {
      total: rows.length,
      byPlan: [...byPlan.entries()].sort((a, b) => b[1] - a[1]),
      suspended,
      expired,
      expiringSoon,
      noSub,
      noContact,
      unverified,
      neverSignedIn,
      dormant,
      trial,
      live,
    };
  }, [rows]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === String(draft.plan_id ?? '')) ?? null,
    [plans, draft.plan_id],
  );
  const selectedPlanLimits = useMemo(() => planToLimits(selectedPlan), [selectedPlan]);

  /** Overrides tighter than what the shop already uses would strand existing data. */
  const overrideWarnings = useMemo(() => {
    if (!usage) return [];
    return LIMIT_FIELDS.flatMap((field) => {
      const entered = toNullableInt(draft[field.overrideKey]);
      const used = usage.usage[field.usageKey];
      if (entered === null || used <= entered) return [];
      return [t('sub.override_warn', undefined, { label: t(field.labelKey), entered, used })];
    });
  }, [usage, draft, t]);

  /**
   * Sends one of the two onboarding emails to the shop owner after a confirm.
   * Warnings the server would also raise (LINE already connected, sent a moment
   * ago) become an acknowledge tick here, and the send then goes with `force`.
   */
  async function sendOnboardingEmail(shop: Shop, kind: EmailKind, setup: SetupStatus | undefined, demo: boolean) {
    const lineDone = Boolean(setup?.steps.find((st) => st.key === 'line')?.done);
    const lastSent = emailLog[shop.id]?.[kind];
    const sentJustNow = lastSent ? Date.now() - new Date(lastSent).getTime() < RECENT_SEND_MS : false;
    const warnings: string[] = [];
    if (kind === 'setup_guide' && lineDone) warnings.push(t('sub.warn_line_done'));
    if (sentJustNow) warnings.push(t('sub.warn_recent'));

    const key = `${shop.id}:${kind}`;
    const ok = await confirm({
      tone: 'primary',
      title: kind === 'setup_guide' ? t('sub.mail_guide_title') : t('sub.mail_golive_title'),
      description:
        kind === 'setup_guide'
          ? t('sub.mail_guide_desc')
          : demo
            ? t('sub.mail_golive_desc_demo')
            : t('sub.mail_golive_desc'),
      context: { primary: shop.name, secondary: kind === 'go_live' ? t('sub.all_steps_done') : undefined },
      caution: warnings.length > 0 ? warnings.join(' / ') : undefined,
      acknowledge: warnings.length > 0 ? t('sub.mail_ack') : undefined,
      confirmLabel: t('sub.mail_send'),
      onConfirm: async () => {
        setSendingKey(key);
        try {
          const res = await fetch('/api/admin/shop-subscriptions/send-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ shop_id: shop.id, kind, force: warnings.length > 0 }),
          });
          const json = await res.json();
          if (!res.ok) {
            if (json.demo_closed) await load();
            throw new Error(json.error ?? t('qmail.send_failed'));
          }
          push(t(json.data?.demo_closed ? 'sub.mail_sent_demo_closed' : 'qmail.sent', undefined, { to: json.data?.to ?? t('sub.the_owner') }));
          await load();
        } finally {
          setSendingKey('');
        }
      },
    });
    return ok;
  }

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/shop-subscriptions', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        push(json.error ?? t('sub.load_failed'), 'error');
        return;
      }
      setPlans(json.data?.plans ?? []);
      setShops(json.data?.shops ?? []);
      setSubs(json.data?.subscriptions ?? []);
      setOwners(json.data?.owners ?? []);
      setSetupByShop(json.data?.setup ?? {});
      setEmailLog(json.data?.email_log ?? {});
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  /**
   * Usage is fetched per shop when the drawer opens: counting every shop in the
   * list endpoint would be five count queries per row.
   */
  async function loadUsage(shopId: string) {
    setUsage(null);
    setUsageLoading(true);
    try {
      const res = await fetch(`/api/admin/shop-subscriptions/usage?shop_id=${encodeURIComponent(shopId)}`, { cache: 'no-store' });
      const json = await res.json();
      if (res.ok) setUsage((json.data ?? null) as UsageResponse | null);
    } catch {
      // Usage is informational — a failed load must not block editing the plan.
    } finally {
      setUsageLoading(false);
    }
  }

  function openEdit(shop: Shop) {
    const sub = subMap.get(shop.id);
    setEditing(shop);
    setDraft({
      shop_id: shop.id,
      plan_id: sub?.plan_id ?? '',
      expires_at: sub?.expires_at ? String(sub.expires_at).slice(0, 10) : '',
      is_active: sub?.is_active ?? true,
      max_branches_override: sub?.max_branches_override != null ? String(sub.max_branches_override) : '',
      max_services_override: sub?.max_services_override != null ? String(sub.max_services_override) : '',
      max_staff_override: sub?.max_staff_override != null ? String(sub.max_staff_override) : '',
      max_resources_override: sub?.max_resources_override != null ? String(sub.max_resources_override) : '',
      max_monthly_bookings_override: sub?.max_monthly_bookings_override != null ? String(sub.max_monthly_bookings_override) : '',
      note: sub?.note ?? '',
      exclude_pickup_from_quota: sub?.exclude_pickup_from_quota === true,
    });
    setDrawerOpen(true);
    void loadUsage(shop.id);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditing(null);
    setUsage(null);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft.shop_id) return;
    setSaving(true);
    const payload = {
      shop_id: String(draft.shop_id),
      plan_id: draft.plan_id ? String(draft.plan_id) : null,
      // Keep plan_code in step with plan_id: the expiry cron and upgrade
      // requests read plan_code, not the join.
      plan_code: selectedPlan?.code ?? null,
      expires_at: draft.expires_at ? `${String(draft.expires_at)}T23:59:59+07:00` : null,
      is_active: Boolean(draft.is_active),
      max_branches_override: draft.max_branches_override ? Number(draft.max_branches_override) : null,
      max_services_override: draft.max_services_override ? Number(draft.max_services_override) : null,
      max_staff_override: draft.max_staff_override ? Number(draft.max_staff_override) : null,
      max_resources_override: draft.max_resources_override ? Number(draft.max_resources_override) : null,
      max_monthly_bookings_override: draft.max_monthly_bookings_override ? Number(draft.max_monthly_bookings_override) : null,
      note: draft.note ? String(draft.note) : null,
      // Sent only when the column exists (or the box was ticked), so saving a
      // package on an older database is the same request as before.
      ...(editingSub?.exclude_pickup_from_quota !== undefined || draft.exclude_pickup_from_quota
        ? { exclude_pickup_from_quota: Boolean(draft.exclude_pickup_from_quota) }
        : {}),
    };

    const res = await fetch('/api/admin/shop-subscriptions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) return push(json.error ?? t('sub.save_failed'), 'error');

    push(json.warning ?? t('sub.saved'), json.warning ? 'info' : undefined);
    closeDrawer();
    void load();
  }

  // Live preview: the expiry date also decides when the booking quota restarts.
  const draftAnchor = quotaAnchorDay(selectedPlan?.code ?? FREE_PLAN_CODE, draft.expires_at ? `${String(draft.expires_at)}T23:59:59+07:00` : null);
  const draftRound = draftAnchor === null ? null : quotaBounds(getTodayISOInBangkok(), draftAnchor);
  const expiryHint = draftRound
    ? t('sub.expiry_hint_round', undefined, { range: roundLabel(draftRound, lang) })
    : t('sub.expiry_hint');

  const editingSub = editing ? subMap.get(editing.id) : undefined;
  const editingAccount = resolveAccountState(editing ? ownerMap.get(editing.id) : undefined);

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <p className="text-sm" style={{ color: 'var(--text)' }}>
          {t('sub.intro')}
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs" style={{ color: 'var(--muted)' }}>
          <span>
            {t('sub.sum_total')} <strong style={{ color: 'var(--text)' }}>{summary.total}</strong>
          </span>
          {summary.byPlan.map(([code, count]) => (
            <span key={code}>
              {code === NO_SUB_KEY ? t('sub.no_sub') : code} <strong style={{ color: 'var(--text)' }}>{count}</strong>
            </span>
          ))}
          <span>
            {t('sub.mode_trial')} <strong style={{ color: summary.trial > 0 ? TONE_COLOR.warn : 'var(--text)' }}>{summary.trial}</strong>
          </span>
          <span>
            {t('sub.sum_live')} <strong style={{ color: 'var(--text)' }}>{summary.live}</strong>
          </span>
          <span>
            {t('sub.sum_expiring', undefined, { days: EXPIRING_SOON_DAYS })}{' '}
            <strong style={{ color: summary.expiringSoon > 0 ? TONE_COLOR.warn : 'var(--text)' }}>{summary.expiringSoon}</strong>
          </span>
          <span>
            {t('sub.sum_expired')} <strong style={{ color: summary.expired > 0 ? TONE_COLOR.danger : 'var(--text)' }}>{summary.expired}</strong>
          </span>
          <span>
            {t('sub.sum_suspended')} <strong style={{ color: summary.suspended > 0 ? TONE_COLOR.danger : 'var(--text)' }}>{summary.suspended}</strong>
          </span>
          <span>
            {t('sub.no_sub')} <strong style={{ color: 'var(--text)' }}>{summary.noSub}</strong>
          </span>
          <span>
            {t('sub.no_contact')}{' '}
            <strong style={{ color: summary.noContact > 0 ? TONE_COLOR.warn : 'var(--text)' }}>{summary.noContact}</strong>
          </span>
          <span>
            {t('sub.unverified')}{' '}
            <strong style={{ color: summary.unverified > 0 ? TONE_COLOR.warn : 'var(--text)' }}>{summary.unverified}</strong>
          </span>
          <span>
            {t('sub.never_signed_in')}{' '}
            <strong style={{ color: summary.neverSignedIn > 0 ? TONE_COLOR.danger : 'var(--text)' }}>{summary.neverSignedIn}</strong>
          </span>
          <span>
            {t('sub.sum_dormant', undefined, { days: DORMANT_DAYS })}{' '}
            <strong style={{ color: summary.dormant > 0 ? TONE_COLOR.warn : 'var(--text)' }}>{summary.dormant}</strong>
          </span>
        </div>
        <PlatformOaSetup data={shopLine.data} error={shopLine.error} />
        <PlatformOaBotCard />
      </div>

      <div className="card p-4">
        {loading ? (
          <p className="px-2 py-6 text-sm" style={{ color: 'var(--muted)' }}>
            {t('plan.loading')}
          </p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon="🏪"
            title={t('sub.empty_title')}
            description={t('sub.empty_desc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1400px] text-sm">
              <thead>
                <tr style={{ color: 'var(--muted)' }}>
                  <th className="px-2 py-2 text-left">{t('sub.col_shop')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_company')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_contact')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_account')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_setup')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_line')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_plan')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_limits')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_expires')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_status')}</th>
                  <th className="px-2 py-2 text-left">{t('sub.col_note')}</th>
                  <th className="px-2 py-2 text-right">{t('sub.col_actions')}</th>
                </tr>
              </thead>
              <tbody>
                {paged.map(({ shop, sub, state, contact, account, setup }) => {
                  const badge = statusBadge(state, t);
                  return (
                    <tr key={shop.id} className="border-t align-top" style={{ borderColor: 'var(--line)' }}>
                      <td className="px-2 py-2">
                        <div className="font-medium" style={{ color: 'var(--text)' }}>
                          {shop.name}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--muted)' }}>
                          {shop.shop_key}
                        </div>
                      </td>
                      <td className="px-2 py-2">{shop.companies?.name ?? '-'}</td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <ContactLines contact={contact} />
                      </td>
                      <td className="px-2 py-2">
                        <AccountCell account={account} />
                      </td>
                      <td className="px-2 py-2">
                        <SetupCell setup={setup} demo={Boolean(shop.demo_mode_enabled)} sent={emailLog[shop.id]} />
                      </td>
                      <td className="px-2 py-2">
                        <ShopLineCell status={shopLine.data?.shops[shop.id]} />
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <div style={{ color: 'var(--text)' }}>{state.planName ?? (state.hasSub ? state.planCode : t('sub.plan_unset'))}</div>
                        <div className="text-xs" style={{ color: 'var(--muted)' }}>
                          {state.hasSub ? state.planCode : t('sub.uses_plan', undefined, { plan: FREE_PLAN_CODE })}
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs whitespace-nowrap">
                          {LIMIT_FIELDS.map((field) => {
                            const overridden = state.overridden[field.limitKey];
                            return (
                              <span key={field.limitKey} title={overridden ? t('sub.overridden') : t('sub.from_plan')}>
                                <span style={{ color: 'var(--muted)' }}>{t(field.shortKey)} </span>
                                <span
                                  style={{ color: overridden ? 'var(--brand)' : 'var(--text)', fontWeight: overridden ? 700 : 500 }}
                                >
                                  {formatLimit(state.limits[field.limitKey])}
                                  {overridden ? '*' : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                        {state.downgraded ? (
                          <div className="mt-1 text-xs" style={{ color: TONE_COLOR.danger }}>
                            {t('sub.downgraded_note', undefined, { plan: FREE_PLAN_CODE })}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <div style={{ color: 'var(--text)' }}>{sub?.expires_at ? String(sub.expires_at).slice(0, 10) : '-'}</div>
                        <div className="text-xs" style={{ color: 'var(--muted)' }}>
                          {state.daysRemaining === null
                            ? t('sub.no_expiry')
                            : state.daysRemaining < 0
                              ? t('sub.overdue_days', undefined, { days: Math.abs(state.daysRemaining) })
                              : t('plan.days_left', undefined, { days: state.daysRemaining })}
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <Badge label={badge.label} tone={badge.tone} />
                      </td>
                      <td className="px-2 py-2 text-xs" style={{ color: 'var(--muted)' }}>
                        {sub?.note ? (
                          <span title={sub.note}>{sub.note.length > 40 ? `${sub.note.slice(0, 40)}…` : sub.note}</span>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <ActionIconGroup
                          actions={[
                            {
                              key: 'edit',
                              icon: <EditOutlinedIcon fontSize="small" />,
                              labelKey: 'common.edit',
                              fallbackLabel: t('sub.act_edit'),
                              onClick: () => openEdit(shop),
                            },
                            {
                              key: 'email-setup-guide',
                              icon: <ForwardToInboxRoundedIcon fontSize="small" />,
                              fallbackLabel: t('sub.act_guide'),
                              loading: sendingKey === `${shop.id}:setup_guide`,
                              disabled: Boolean(sendingKey),
                              onClick: () => void sendOnboardingEmail(shop, 'setup_guide', setup, Boolean(shop.demo_mode_enabled)),
                            },
                            {
                              key: 'email-go-live',
                              icon: <MarkEmailReadRoundedIcon fontSize="small" />,
                              fallbackLabel: setup && setup.completed >= setup.total ? t('sub.act_golive') : t('sub.act_golive_blocked'),
                              loading: sendingKey === `${shop.id}:go_live`,
                              disabled: Boolean(sendingKey) || !setup || setup.completed < setup.total,
                              onClick: () => void sendOnboardingEmail(shop, 'go_live', setup, Boolean(shop.demo_mode_enabled)),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <TablePaginationControls
              page={page}
              rowsPerPage={rowsPerPage}
              total={rows.length}
              onPageChange={setPage}
              onRowsPerPageChange={(v) => {
                setRowsPerPage(v);
                setPage(1);
              }}
            />
          </div>
        )}
      </div>

      {drawerOpen && editing ? (
        <>
          <button className="fixed inset-0 z-40 bg-slate-900/30" onClick={closeDrawer} aria-label={t('upgrade.close')} />
          <aside
            className="fixed right-0 top-0 z-50 h-dvh w-full overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:w-[60%]"
            style={{ background: 'var(--surface)' }}
          >
            <div className="mb-4 flex items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
              <div>
                <h4 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                  {editing.name}
                </h4>
                <p className="text-xs" style={{ color: 'var(--muted)' }}>
                  {editing.shop_key}
                  {editing.companies?.name ? ` • ${editing.companies.name}` : ''}
                </p>
                <div className="mt-1">
                  <ContactLines contact={resolveContact(editing, ownerMap.get(editing.id))} />
                </div>
                {editingAccount.known ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--muted)' }}>
                    <Badge
                      label={editingAccount.verified ? t('sub.verified') : t('sub.unverified')}
                      tone={editingAccount.verified ? 'ok' : 'warn'}
                    />
                    <span>
                      {t('sub.last_sign_in')}{' '}
                      <strong style={{ color: editingAccount.neverSignedIn ? TONE_COLOR.danger : 'var(--text)' }}>
                        {editingAccount.neverSignedIn ? t('sub.never_signed_in') : formatDateTime(editingAccount.lastSignInAt, lang)}
                      </strong>
                    </span>
                    <span>{t('sub.signed_up')} {formatDate(ownerMap.get(editing.id)?.account_created_at, lang)}</span>
                  </div>
                ) : null}
              </div>
              <button className="btn-outline" onClick={closeDrawer}>
                {t('upgrade.close')}
              </button>
            </div>

            <div className="mb-4 rounded-xl border p-3" style={{ borderColor: 'var(--line)', background: 'var(--surface-soft)' }}>
              <p className="mb-2 text-xs font-medium" style={{ color: 'var(--muted)' }}>
                {t('sub.usage_title')}
              </p>
              {usageLoading ? (
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  {t('sub.usage_loading')}
                </p>
              ) : usage ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {LIMIT_FIELDS.map((field) => {
                    const used = usage.usage[field.usageKey];
                    const limit = usage.effective.limits[field.limitKey];
                    const nearFull = limit !== null && limit > 0 && used / limit >= 0.8;
                    return (
                      <div key={field.limitKey} className="flex items-baseline justify-between text-sm">
                        <span style={{ color: 'var(--muted)' }}>{t(field.labelKey)}</span>
                        <span style={{ color: nearFull ? TONE_COLOR.warn : 'var(--text)' }}>
                          {formatNumber(used)} / {limit === null ? t('plan.unlimited') : formatNumber(limit)}
                        </span>
                      </div>
                    );
                  })}
                  <p className="text-xs sm:col-span-2" style={{ color: 'var(--muted)' }}>
                    {t('sub.effective_now')} {usage.effective.plan_code ?? '-'}
                    {usage.effective.downgraded ? ` (${t('sub.st_expired_free')})` : ''}
                    {usage.effective.active ? '' : ` • ${t('sub.is_suspended')}`}
                    {usage.quota_period
                      ? ` • ${t('sub.quota_round', undefined, { range: roundLabel(usage.quota_period, lang) })}${usage.quota_period.by_payment_cycle ? '' : ` (${t('sub.calendar_month')})`}`
                      : ''}
                  </p>
                </div>
              ) : (
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  {t('sub.usage_failed')}
                </p>
              )}
            </div>

            <ShopLinePanel
              shopId={editing.id}
              shopName={editing.name}
              status={shopLine.data?.shops[editing.id]}
              oa={shopLine.data?.platform_oa}
              available={Boolean(shopLine.data?.available)}
              linkLimit={shopLine.data?.link_limit}
              onChanged={shopLine.reload}
            />

            <ShopAddonsPanel shopId={editing.id} shopName={editing.name} />

            <QuotaEmailPanel shopId={editing.id} shopName={editing.name} />

            <div className="mb-4 rounded-xl border p-3" style={{ borderColor: 'var(--line)', background: 'var(--surface-soft)' }}>
              <p className="mb-2 text-xs font-medium" style={{ color: 'var(--muted)' }}>
                {t('sub.daily_title')}
              </p>
              {usageLoading ? (
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  {t('sub.daily_loading')}
                </p>
              ) : usage?.daily ? (
                <DailyUsagePanel daily={usage.daily} />
              ) : (
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  {t('sub.daily_none')}
                </p>
              )}
            </div>

            <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
              <Field
                label={t('sub.col_plan')}
                className="sm:col-span-2"
                hint={
                  selectedPlan
                    ? t('sub.plan_limits', undefined, { list: LIMIT_FIELDS.map((f) => `${t(f.shortKey)} ${formatLimit(selectedPlanLimits[f.limitKey])}`).join(' · ') })
                    : t('sub.no_plan_hint')
                }
              >
                <select
                  className="input"
                  value={String(draft.plan_id ?? '')}
                  onChange={(e) => setDraft((p) => ({ ...p, plan_id: e.target.value }))}
                >
                  <option value="">{t('sub.no_plan_option')}</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </Field>

              <Field label={t('sub.expiry_label')} hint={expiryHint}>
                <input
                  className="input"
                  type="date"
                  value={String(draft.expires_at ?? '')}
                  onChange={(e) => setDraft((p) => ({ ...p, expires_at: e.target.value }))}
                />
              </Field>

              <div className="flex items-end">
                <button
                  type="button"
                  className="btn-outline"
                  disabled={!draft.expires_at}
                  onClick={() => setDraft((p) => ({ ...p, expires_at: '' }))}
                >
                  {t('sub.clear_expiry')}
                </button>
              </div>

              <p className="text-xs sm:col-span-2" style={{ color: 'var(--muted)' }}>
                {t('sub.override_intro')}
              </p>

              {LIMIT_FIELDS.map((field) => (
                <Field key={field.overrideKey} label={`Override ${t(field.labelKey)}`}>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    placeholder={t('sub.override_placeholder', undefined, { value: selectedPlan ? formatLimit(selectedPlanLimits[field.limitKey]) : t('plan.unlimited') })}
                    value={String(draft[field.overrideKey] ?? '')}
                    onChange={(e) => setDraft((p) => ({ ...p, [field.overrideKey]: e.target.value }))}
                  />
                </Field>
              ))}

              {overrideWarnings.length > 0 ? (
                <div
                  className="rounded-xl border p-3 text-xs sm:col-span-2"
                  style={{ borderColor: TONE_COLOR.warn, color: TONE_COLOR.warn }}
                >
                  <p className="font-medium">{t('sub.override_warn_title')}</p>
                  <ul className="mt-1 list-disc pl-4">
                    {overrideWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                  <p className="mt-1">{t('sub.override_warn_note')}</p>
                </div>
              ) : null}

              <Field label={t('sub.col_note')} className="sm:col-span-2" hint={t('sub.note_hint')}>
                <textarea
                  className="input min-h-20"
                  maxLength={500}
                  value={String(draft.note ?? '')}
                  onChange={(e) => setDraft((p) => ({ ...p, note: e.target.value }))}
                />
              </Field>

              <label className="flex items-center gap-2 text-sm sm:col-span-2" style={{ color: 'var(--text)' }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.is_active)}
                  onChange={(e) => setDraft((p) => ({ ...p, is_active: e.target.checked }))}
                />
                {t('sub.active_label')}
              </label>

              <label className="flex items-start gap-2 text-sm sm:col-span-2" style={{ color: 'var(--text)' }}>
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={Boolean(draft.exclude_pickup_from_quota)}
                  onChange={(e) => setDraft((p) => ({ ...p, exclude_pickup_from_quota: e.target.checked }))}
                />
                <span>
                  {t('sub.pickup_label')}
                  <span className="block text-xs" style={{ color: 'var(--muted)' }}>
                    {t('sub.pickup_hint')}
                  </span>
                </span>
              </label>

              <div className="text-xs sm:col-span-2" style={{ color: 'var(--muted)' }}>
                {t('sub.started')} {formatDate(editingSub?.starts_at, lang)} • {t('sub.last_edited')} {formatDate(editingSub?.updated_at, lang)}
              </div>

              <div className="flex gap-2 pt-2 sm:col-span-2">
                <button className="btn-primary" disabled={saving}>
                  {saving ? t('tr.saving') : t('showcase.save')}
                </button>
                <button type="button" className="btn-outline" onClick={closeDrawer}>
                  {t('upgrade.cancel')}
                </button>
              </div>
            </form>
          </aside>
        </>
      ) : null}
    </div>
  );
}
