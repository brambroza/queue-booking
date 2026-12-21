'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SlipRejectCode } from '@/lib/payments/slip/reject-presets';
import Link from 'next/link';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { useUpgrade } from '@/components/subscription/upgrade-provider';
import { EmptyState } from '@/components/ui/empty-state';
import { formatDateDMY } from '@/lib/utils/date-format';
import { customerLabel } from '@/lib/booking/customer-label';
import type { SlipStatus } from '@/types/db';
import type { SlipAutoCheckStatus, SlipCheck } from '@/lib/payments/slip/evaluate';

type SlipRow = {
  id: string;
  booking_id: string;
  status: SlipStatus;
  amount_claimed: number | null;
  transferred_at: string | null;
  reject_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
  image_url: string | null;
  sending_bank_code: string | null;
  trans_ref: string | null;
  auto_check_status: SlipAutoCheckStatus | null;
  auto_check_result: {
    checks?: SlipCheck[];
    provider?: string | null;
    source?: 'shop' | 'platform' | null;
    bank?: {
      amountTHB?: number | null;
      senderName?: string | null;
      senderBank?: string | null;
      receiverName?: string | null;
      receiverAccount?: string | null;
      receiverProxy?: string | null;
      transferredAt?: string | null;
    } | null;
    attempt?: number;
  } | null;
  auto_approved: boolean | null;
  verified_amount: number | null;
  provider_recheck_count?: number | null;
  next_recheck_at?: string | null;
  bookings?: {
    queue_number?: string;
    booking_date?: string;
    start_time?: string;
    payment_amount?: number | null;
    payment_status?: string | null;
    customers?: { full_name?: string | null; nickname?: string | null; phone?: string | null } | null;
  } | null;
};

type SlipVerifyMeta = { source: 'shop' | 'platform' | 'none'; auto_mode: 'off' | 'check_only' | 'auto_approve'; plan_locked: boolean; can_configure: boolean };

/** Vendor id → name, kept client-side so the inbox does not import the server registry. */
const PROVIDER_NAME: Record<string, string> = { easyslip: 'EasySlip' };
/** `portalForms` key of the key source that answered the check. */
const SOURCE_LABEL_KEY: Record<'shop' | 'platform', string> = { shop: 'pv_source_shop', platform: 'pv_source_platform' };
const MAX_RECHECKS = 5;

/** Status tabs; `labelKey` is a `portalForms` key. */
const TABS: Array<{ key: SlipStatus; labelKey: string }> = [
  { key: 'pending', labelKey: 'pv_tab_pending' },
  { key: 'approved', labelKey: 'pv_tab_approved' },
  { key: 'rejected', labelKey: 'pv_tab_rejected' },
];

/**
 * One-tap reject reasons: the label is in the staff member's language, the
 * code goes to the server, which words it for the customer in the customer's
 * own language (`src/lib/payments/slip/reject-presets.ts`).
 */
const REJECT_PRESETS: Array<{ code: SlipRejectCode; labelKey: string }> = [
  { code: 'amount', labelKey: 'pv_reject_amount' },
  { code: 'unclear', labelKey: 'pv_reject_unclear' },
  { code: 'not_found', labelKey: 'pv_reject_not_found' },
  { code: 'duplicate', labelKey: 'pv_reject_duplicate' },
];

/** Badge per automatic-check outcome. `plausible` is deliberately not green: the amount is still unconfirmed. */
const AUTO_CHECK_BADGE: Record<SlipAutoCheckStatus, { labelKey: string; className: string }> = {
  verified: { labelKey: 'pv_badge_verified', className: 'bg-emerald-50 text-emerald-700' },
  plausible: { labelKey: 'pv_badge_plausible', className: 'bg-sky-50 text-sky-700' },
  suspicious: { labelKey: 'pv_badge_suspicious', className: 'bg-rose-50 text-rose-700' },
  unreadable: { labelKey: 'pv_badge_unreadable', className: 'bg-amber-50 text-amber-700' },
  error: { labelKey: 'pv_badge_error', className: 'bg-slate-100 text-slate-600' },
};

const CHECK_ICON: Record<SlipCheck['status'], { icon: string; className: string }> = {
  pass: { icon: '✓', className: 'text-emerald-600' },
  fail: { icon: '✕', className: 'text-rose-600' },
  warn: { icon: '!', className: 'text-amber-600' },
  skip: { icon: '–', className: 'text-slate-400' },
};

/** Chip with the outcome of the automatic slip check. */
function AutoCheckBadge({ status, recheckPending }: { status: SlipAutoCheckStatus | null; recheckPending?: boolean }) {
  const { t: tr } = useTranslation('portalForms');
  if (!status) return <span className="text-xs text-slate-400">-</span>;
  const badge = AUTO_CHECK_BADGE[status];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>
      {tr(badge.labelKey)}
      {recheckPending && <span title={tr('pv_recheck_title')}> ⟳</span>}
    </span>
  );
}

/** Amount with two decimals, e.g. "1,500.00" (same digits in both languages). */
function formatTHB(amount: number | null | undefined) {
  return Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Short date + time in the viewer's language.
 * @param value - ISO timestamp.
 * @param lang - Display language.
 */
function formatDateTime(value: string | null | undefined, lang: Lang) {
  if (!value) return '-';
  return new Date(value).toLocaleString(localeTag(lang), { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Review queue for customer-uploaded transfer slips.
 *
 * A dedicated page rather than a tab inside the bookings grid: the queue is
 * "everything still waiting, oldest first, across all dates", which the
 * date-filtered bookings view cannot express.
 */
export function PaymentVerificationInbox({ initialBookingId, initialTab }: { initialBookingId?: string; initialTab?: string }) {
  const { push } = useToast();
  const { openUpgrade } = useUpgrade();
  const { t: tr, lang } = useTranslation('portalForms');
  const trRef = useRef(tr);
  trRef.current = tr;
  // `?tab=approved` deep link: a slip staff attached to a counter payment is stored approved.
  const [tab, setTab] = useState<SlipStatus>(initialTab === 'approved' || initialTab === 'rejected' ? initialTab : 'pending');
  const [rows, setRows] = useState<SlipRow[]>([]);
  const [verifyMeta, setVerifyMeta] = useState<SlipVerifyMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SlipRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  /** Preset behind `rejectReason`; cleared as soon as staff edit the text. */
  const [rejectCode, setRejectCode] = useState<SlipRejectCode | null>(null);
  const [acting, setActing] = useState(false);
  const [bookingFilter, setBookingFilter] = useState(initialBookingId ?? '');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ status: tab });
      if (bookingFilter) qs.set('booking_id', bookingFilter);
      const res = await fetch(`/api/payment-slips?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? trRef.current('load_data_failed'));
      setRows((json.data ?? []) as SlipRow[]);
      if (json.meta?.slip_verify) setVerifyMeta(json.meta.slip_verify as SlipVerifyMeta);
    } catch (e) {
      push(e instanceof Error ? e.message : trRef.current('load_data_failed'), 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, bookingFilter, push]);

  useEffect(() => { void load(); }, [load]);

  async function review(slip: SlipRow, action: 'approve' | 'reject') {
    if (action === 'reject' && !rejectReason.trim()) {
      return push(tr('pv_reason_required'), 'error');
    }
    setActing(true);
    try {
      const res = await fetch(`/api/payment-slips/${slip.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          reject_reason: action === 'reject' ? rejectReason.trim() : undefined,
          reject_code: action === 'reject' && rejectCode ? rejectCode : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? tr('action_failed'));
      push(action === 'approve' ? tr('pv_approved_toast') : tr('pv_rejected_toast'));
      setSelected(null);
      setRejectReason('');
      await load();
    } catch (e) {
      push(e instanceof Error ? e.message : tr('action_failed'), 'error');
    } finally {
      setActing(false);
    }
  }

  const expected = Number(selected?.bookings?.payment_amount ?? 0);
  const claimed = Number(selected?.amount_claimed ?? 0);
  const amountMismatch = Boolean(selected?.amount_claimed) && claimed !== expected;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={tab === t.key ? 'btn-primary !py-1.5 !text-sm' : 'btn-outline !py-1.5 !text-sm'}
            onClick={() => setTab(t.key)}
          >
            {tr(t.labelKey)}
          </button>
        ))}
        {bookingFilter && (
          <button className="btn-outline !py-1.5 !text-sm" onClick={() => setBookingFilter('')}>
            {tr('pv_clear_filter')}
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">{tr('loading')}</p>
      ) : rows.length === 0 ? (
        <EmptyState title={tr('pv_empty_title')} description={tab === 'pending' ? tr('pv_empty_pending') : tr('pv_empty_other')} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left">{tr('col_queue')}</th>
                <th className="px-3 py-2 text-left">{tr('col_customer')}</th>
                <th className="px-3 py-2 text-left">{tr('pv_col_booked_for')}</th>
                <th className="px-3 py-2 text-right">{tr('pv_amount_due')}</th>
                <th className="px-3 py-2 text-right">{tr('pv_col_claimed')}</th>
                <th className="px-3 py-2 text-left">{tr('pv_col_auto')}</th>
                <th className="px-3 py-2 text-left">{tr('pv_uploaded_at')}</th>
                <th className="px-3 py-2 text-left">{tr('pv_slip')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const mismatch = Boolean(r.amount_claimed) && Number(r.amount_claimed) !== Number(r.bookings?.payment_amount ?? 0);
                return (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium text-slate-900">{r.bookings?.queue_number ?? '-'}</td>
                    <td className="px-3 py-2 text-slate-700">
                      {customerLabel(r.bookings?.customers)}
                      <span className="block text-xs text-slate-400">{r.bookings?.customers?.phone ?? ''}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {r.bookings?.booking_date ? formatDateDMY(r.bookings.booking_date) : '-'}
                      {' '}{String(r.bookings?.start_time ?? '').slice(0, 5)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">{formatTHB(r.bookings?.payment_amount)}</td>
                    <td className={`px-3 py-2 text-right ${mismatch ? 'font-semibold text-rose-600' : 'text-slate-700'}`}>
                      {r.amount_claimed ? formatTHB(r.amount_claimed) : '-'}
                    </td>
                    <td className="px-3 py-2"><AutoCheckBadge status={r.auto_check_status} recheckPending={Boolean(r.next_recheck_at) && r.status === 'pending'} /></td>
                    <td className="px-3 py-2 text-xs text-slate-500">{formatDateTime(r.created_at, lang)}</td>
                    <td className="px-3 py-2">
                      {r.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.image_url} alt={tr('pv_slip')} className="h-12 w-12 rounded object-cover" />
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button className="btn-outline !py-1 !text-xs" onClick={() => { setSelected(r); setRejectReason(r.reject_reason ?? ''); setRejectCode(null); }}>
                        {r.status === 'pending' ? tr('pv_review') : tr('pv_view')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setSelected(null)}>
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">{tr('pv_queue_title', undefined, { queue: selected.bookings?.queue_number ?? '-' })}</h2>
                <p className="text-xs text-slate-500">{customerLabel(selected.bookings?.customers)} {selected.bookings?.customers?.phone ?? ''}</p>
              </div>
              <button className="text-slate-400" onClick={() => setSelected(null)}>✕</button>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-xs text-slate-500">{tr('pv_amount_due')}</dt><dd className="font-semibold text-slate-900">{tr('baht_amount', undefined, { amount: formatTHB(selected.bookings?.payment_amount) })}</dd></div>
              <div><dt className="text-xs text-slate-500">{tr('pv_claimed_by_customer')}</dt><dd className={amountMismatch ? 'font-semibold text-rose-600' : 'font-semibold text-slate-900'}>{selected.amount_claimed ? tr('baht_amount', undefined, { amount: formatTHB(selected.amount_claimed) }) : '-'}</dd></div>
              <div><dt className="text-xs text-slate-500">{tr('pv_transferred_at')}</dt><dd className="text-slate-700">{formatDateTime(selected.transferred_at, lang)}</dd></div>
              <div><dt className="text-xs text-slate-500">{tr('pv_uploaded_at')}</dt><dd className="text-slate-700">{formatDateTime(selected.created_at, lang)}</dd></div>
            </dl>

            {amountMismatch && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {tr('pv_mismatch_warning')}
              </p>
            )}

            {selected.auto_check_status && (
              <div className="mt-3 rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">{tr('pv_auto_result')}</p>
                  <AutoCheckBadge status={selected.auto_check_status} recheckPending={Boolean(selected.next_recheck_at) && selected.status === 'pending'} />
                </div>
                {selected.trans_ref && (
                  <p className="mt-1 break-all text-xs text-slate-500">{tr('pv_trans_ref', undefined, { ref: selected.trans_ref })}</p>
                )}
                {selected.auto_check_result?.provider && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    {tr('pv_checked_by', undefined, { name: PROVIDER_NAME[selected.auto_check_result.provider] ?? selected.auto_check_result.provider })}
                    {selected.auto_check_result.source ? ` · ${tr(SOURCE_LABEL_KEY[selected.auto_check_result.source])}` : ''}
                  </p>
                )}
                {selected.auto_check_result?.bank && (
                  <dl className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                    <div>
                      <dt className="text-slate-500">{tr('pv_bank_amount')}</dt>
                      <dd className={`font-semibold ${Number(selected.verified_amount ?? selected.auto_check_result.bank.amountTHB ?? 0) === expected ? 'text-slate-900' : 'text-rose-600'}`}>
                        {tr('baht_amount', undefined, { amount: formatTHB(selected.verified_amount ?? selected.auto_check_result.bank.amountTHB) })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">{tr('pv_bank_time')}</dt>
                      <dd className="text-slate-700">{formatDateTime(selected.auto_check_result.bank.transferredAt, lang)}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">{tr('pv_sender')}</dt>
                      <dd className="text-slate-700">
                        {selected.auto_check_result.bank.senderName ?? '-'}
                        {selected.auto_check_result.bank.senderBank ? ` (${selected.auto_check_result.bank.senderBank})` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">{tr('pv_receiver')}</dt>
                      <dd className="text-slate-700">
                        {selected.auto_check_result.bank.receiverName ?? '-'}
                        <span className="block text-slate-500">{selected.auto_check_result.bank.receiverProxy ?? selected.auto_check_result.bank.receiverAccount ?? ''}</span>
                      </dd>
                    </div>
                  </dl>
                )}
                <ul className="mt-2 space-y-1">
                  {(selected.auto_check_result?.checks ?? []).map((check) => (
                    <li key={check.key} className="flex gap-2 text-xs text-slate-600">
                      <span className={`w-3 shrink-0 text-center font-bold ${CHECK_ICON[check.status].className}`}>{CHECK_ICON[check.status].icon}</span>
                      <span>{check.detail}</span>
                    </li>
                  ))}
                </ul>
                {selected.next_recheck_at && selected.status === 'pending' && (
                  <p className="mt-2 text-xs text-sky-700">
                    {tr('pv_recheck_at', undefined, {
                      n: Math.min((selected.auto_check_result?.attempt ?? 1) + 1, MAX_RECHECKS + 1),
                      max: MAX_RECHECKS + 1,
                      when: formatDateTime(selected.next_recheck_at, lang),
                    })}
                  </p>
                )}
                {selected.auto_check_status === 'plausible' && (
                  <p className="mt-2 text-xs text-slate-500">
                    {tr('pv_plausible_hint')}
                  </p>
                )}
                {selected.auto_check_status === 'verified' && selected.status === 'pending' && verifyMeta?.auto_mode === 'check_only' && (
                  <p className="mt-2 text-xs text-slate-600">
                    {tr('pv_verified_wait')}
                    {verifyMeta.can_configure && (
                      <>
                        {' '}— <Link href="/portal/payment-settings#slip-verify" className="font-medium text-blue-600 underline">{tr('pv_turn_on_auto')}</Link>
                      </>
                    )}
                  </p>
                )}
                {selected.auto_check_status === 'plausible' && !selected.auto_check_result?.provider && verifyMeta?.source === 'none' && verifyMeta.auto_mode !== 'off' && (
                  <p className="mt-2 text-xs text-slate-600">
                    {verifyMeta.plan_locked ? (
                      <>
                        {tr('pv_plan_locked')} —{' '}
                        <button type="button" className="font-medium text-blue-600 underline" onClick={() => openUpgrade('portal')}>{tr('sv_view_plans')}</button>
                        {verifyMeta.can_configure && (
                          <>
                            {' '}{tr('or')} <Link href="/portal/payment-settings#slip-verify" className="font-medium text-blue-600 underline">{tr('pv_enter_own_key')}</Link>
                          </>
                        )}
                      </>
                    ) : verifyMeta.can_configure ? (
                      <>
                        <Link href="/portal/payment-settings#slip-verify" className="font-medium text-blue-600 underline">{tr('pv_enable_auto')}</Link>
                        {' '}{tr('pv_enable_auto_tail')}
                      </>
                    ) : (
                      <>{tr('pv_auto_not_on')}</>
                    )}
                  </p>
                )}
                {selected.auto_approved && (
                  <p className="mt-2 text-xs font-medium text-emerald-700">{tr('pv_auto_approved')}</p>
                )}
              </div>
            )}

            {selected.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={selected.image_url} alt={tr('pv_slip_full')} className="mt-4 w-full rounded-xl border border-slate-200" />
            ) : (
              <p className="mt-4 text-sm text-slate-500">{tr('pv_image_unavailable')}</p>
            )}

            {selected.status === 'pending' ? (
              <div className="mt-5 space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600">{tr('pv_reason_label')}</label>
                  <div className="flex flex-wrap gap-1">
                    {REJECT_PRESETS.map((preset) => (
                      <button key={preset.code} className="rounded-full border border-slate-200 px-2 py-1 text-xs text-slate-600" onClick={() => { setRejectReason(tr(preset.labelKey)); setRejectCode(preset.code); }}>
                        {tr(preset.labelKey)}
                      </button>
                    ))}
                  </div>
                  <input className="input" value={rejectReason} onChange={(e) => { setRejectReason(e.target.value); setRejectCode(null); }} placeholder={tr('pv_reason_ph')} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-outline" disabled={acting} onClick={() => void review(selected, 'reject')}>{tr('pv_reject')}</button>
                  <button className="btn-primary" disabled={acting} onClick={() => void review(selected, 'approve')}>
                    {acting ? tr('saving') : tr('pv_approve')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                {tr('pv_status', undefined, { status: selected.status === 'approved' ? tr('pv_tab_approved') : tr('pv_tab_rejected') })}
                {selected.reject_reason ? ` — ${selected.reject_reason}` : ''}
                <span className="block text-xs text-slate-400">{tr('pv_reviewed_at', undefined, { when: formatDateTime(selected.reviewed_at, lang) })}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
