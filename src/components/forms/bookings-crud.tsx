'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Stack } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { PageHeader } from '@/components/shared/page-header';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import { useBranchScope } from '@/components/layout/branch-scope-provider';
import { track } from '@/lib/analytics/track';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatDateDMY, getTodayISOInBangkok } from '@/lib/utils/date-format';
import { DEFAULT_BOOKING_SORT } from '@/lib/booking/list-sort';
import { resourceTypeLabel } from '@/lib/booking/resource-types';
import { SLOT_FULL_CODE } from '@/lib/booking/slot-capacity';
import { isPaymentExpiredCancel } from '@/lib/booking/restore';
import { approvalPaymentWarning } from '@/lib/payments/payment-hold';
import { BookingsFilterBar, dateForRange, type BookingsFilter } from '@/components/bookings/bookings-filter-bar';
import { BookingsTable } from '@/components/bookings/bookings-table';
import { BookingMoveDialog, type MoveDraft } from '@/components/bookings/booking-move-dialog';
import { BookingCreateDrawer, type CreateDraft, type CreateResult } from '@/components/bookings/booking-create-drawer';
import { uploadCounterSlip, type CounterPaymentInput } from '@/components/bookings/counter-payment-fields';
import { BookingEditDrawer } from '@/components/bookings/booking-edit-drawer';
import { useCancelRefundChoice } from '@/components/bookings/cancel-refund-dialog';
import { PAYMENT_META, customerName, hhmm, type BookingRow, type Branch, type LineUser, type Resource, type Service } from '@/components/bookings/booking-types';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Initial filter: `?date=YYYY-MM-DD` deep-links from the dashboard into one day. */
function initialFilter(): BookingsFilter {
  const today = getTodayISOInBangkok();
  const base: BookingsFilter = { range: 'today', date: today, status: '', resource: '', search: '', sort: DEFAULT_BOOKING_SORT };
  if (typeof window === 'undefined') return base;
  const d = new URLSearchParams(window.location.search).get('date') ?? '';
  if (!ISO_DATE.test(d)) return base;
  if (d === today) return base;
  return { ...base, range: 'custom', date: d };
}

type PatchResult = { ok: boolean; error?: string; code?: string; lineNotified: boolean };

async function patchBooking(body: Record<string, unknown>): Promise<PatchResult> {
  const res = await fetch('/api/bookings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => ({}))) as { error?: string; code?: string; data?: { line_notified?: boolean } };
  return { ok: res.ok, error: j.error, code: j.code, lineNotified: Boolean(j.data?.line_notified) };
}

/**
 * Bookings list page: filter strip, table with inline actions, create drawer,
 * detail drawer and the move dialog (date / time / resource in one step).
 */
export function BookingsCrud() {
  const { t } = useTranslation('bookings');
  const { push } = useToast();
  const confirm = useConfirm();
  const cancelRefund = useCancelRefundChoice();
  const { openPaywall } = useUpgrade();
  // Topbar branch selection narrows the list; the API enforces the caller's own scope.
  const { branchId, withBranch } = useBranchScope();

  const [rows, setRows] = useState<BookingRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const [filter, setFilter] = useState<BookingsFilter>(initialFilter);
  const [debouncedSearch, setDebouncedSearch] = useState(filter.search);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createResult, setCreateResult] = useState<CreateResult | null>(null);
  const [editTarget, setEditTarget] = useState<BookingRow | null>(null);
  const [moveTarget, setMoveTarget] = useState<BookingRow | null>(null);
  const [saving, setSaving] = useState(false);
  /** Shop switch for multi-slot bookings + "ต่อเวลา"; off until loaded. */
  const [multiSlotEnabled, setMultiSlotEnabled] = useState(false);

  // Search is typed continuously; wait for a pause before hitting the API.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(filter.search.trim()), 300);
    return () => clearTimeout(id);
  }, [filter.search]);

  const queryDate = filter.range === 'custom' ? filter.date : dateForRange(filter.range, filter.date);
  const queryString = useMemo(() => {
    const params = withBranch(new URLSearchParams({ page: String(page), page_size: String(pageSize) }));
    if (queryDate) params.set('date', queryDate);
    if (filter.status) params.set('status', filter.status);
    if (filter.resource) params.set('resource_id', filter.resource);
    if (debouncedSearch) params.set('q', debouncedSearch);
    params.set('sort', filter.sort.key);
    params.set('dir', filter.sort.dir);
    return params.toString();
  }, [withBranch, page, pageSize, queryDate, filter.status, filter.resource, debouncedSearch, filter.sort]);

  // Any filter change goes back to page 1.
  useEffect(() => { setPage(1); }, [queryDate, filter.status, filter.resource, debouncedSearch, branchId, pageSize, filter.sort]);

  useEffect(() => {
    if (filter.range === 'custom' && !ISO_DATE.test(filter.date)) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/bookings?${queryString}`, { cache: 'no-store', signal: controller.signal });
        const j = (await res.json().catch(() => ({}))) as { data?: BookingRow[]; pagination?: { total: number }; error?: string };
        if (!res.ok) throw new Error(j.error ?? t('load_failed', 'โหลดรายการคิวไม่สำเร็จ'));
        setRows(j.data ?? []);
        setTotal(j.pagination?.total ?? 0);
      } catch (e) {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : t('load_failed', 'โหลดรายการคิวไม่สำเร็จ'));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [queryString, reloadKey, filter.range, filter.date, t]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // `?booking_id=` (links in notifications, e.g. "ชำระเงินหลังคิวถูกยกเลิก") opens that booking's drawer.
  useEffect(() => {
    const bookingId = new URLSearchParams(window.location.search).get('booking_id') ?? '';
    if (!UUID.test(bookingId)) return;
    (async () => {
      try {
        const res = await fetch(`/api/bookings?id=${bookingId}`, { cache: 'no-store' });
        const j = (await res.json().catch(() => ({}))) as { data?: BookingRow[] };
        const row = res.ok ? j.data?.[0] : undefined;
        if (row) setEditTarget(row);
        else push(t('deep_link_missing', 'ไม่พบคิวที่ลิงก์ไว้ อาจถูกลบหรืออยู่สาขาอื่น'), 'error');
      } catch {
        // The list still works; the drawer just does not open.
      }
    })();
  }, [push, t]);

  useEffect(() => {
    (async () => {
      try {
        const [brRes, sRes, rRes] = await Promise.all([
          fetch('/api/branches', { cache: 'no-store' }),
          fetch('/api/services', { cache: 'no-store' }),
          fetch('/api/resources?page_size=500', { cache: 'no-store' }),
        ]);
        const [br, s, r] = (await Promise.all([brRes.json(), sRes.json(), rRes.json()])) as [
          { data?: Branch[] }, { data?: Service[] }, { data?: Resource[] },
        ];
        setBranches(br.data ?? []);
        setServices(s.data ?? []);
        setResources(r.data ?? []);
      } catch {
        // Reference data only feeds dropdowns; the list still renders without it.
      }
      // Shop switch for multi-slot + "ต่อเวลา"; any failure keeps it off.
      try {
        const fRes = await fetch('/api/shop-display-settings', { cache: 'no-store' });
        const f = (await fRes.json()) as { data?: { multi_slot_enabled?: boolean } };
        setMultiSlotEnabled(fRes.ok && f.data?.multi_slot_enabled === true);
      } catch {
        setMultiSlotEnabled(false);
      }
    })();
  }, []);

  // A shop usually runs one kind of resource, so name the column after it
  // ("เทรนเนอร์", "โต๊ะ"). Mixed shops fall back to a neutral word.
  const resourceTypes = Array.from(new Set(resources.map((r) => r.resource_type)));
  const resourceLabel = resourceTypes.length === 1 ? resourceTypeLabel(resourceTypes[0]) : t('resource_generic', 'ผู้ให้บริการ');
  const activeResources = resources.filter((r) => r.active !== false);
  // Only bookable services for a new queue; the list/edit still resolve names of inactive ones.
  const activeServices = services.filter((s) => s.active !== false);

  // ── Mutations ──────────────────────────────────────────────────────────────

  /**
   * The API refused because the slot is already full. Staff may still take the
   * queue (walk-in, special case), but only after saying so explicitly.
   *
   * @param detail - Server message, e.g. "รอบ 10:30 เต็มแล้ว (3/3)".
   * @param where - Date and time of the slot, shown as the dialog context.
   */
  function confirmOverbook(detail: string | undefined, where: { date: string; time: string }) {
    return confirm({
      tone: 'warning',
      title: t('overbook_title', 'รอบนี้เต็มแล้ว จองเกินหรือไม่?'),
      description: `${detail ?? t('overbook_detail', 'รอบนี้เต็มแล้ว')} — ${t('overbook_hint', 'คิวนี้จะเกินจำนวนที่บริการรับได้ต่อรอบ')}`,
      context: { primary: hhmm(where.time), secondary: where.date },
      confirmLabel: t('overbook_confirm', 'จองเกินรอบนี้'),
      cancelLabel: t('overbook_cancel', 'เลือกเวลาอื่น'),
    });
  }

  async function submitCreate(draft: CreateDraft, selected: LineUser | null, counter: CounterPaymentInput | null) {
    if (creating) return;
    // Untouched optional inputs hold '' — the API validates party_size/resource_id as
    // number/uuid, so sending '' fails the whole payload. Drop blanks instead.
    const payload: Record<string, unknown> = Object.fromEntries(
      Object.entries(draft).filter(([, v]) => String(v ?? '').trim() !== ''),
    );
    if (selected) {
      payload.line_user_pk = selected.id;
      payload.line_user_external_id = selected.line_user_id;
    }
    // Staff already received the money: the API creates the queue paid and sends the receipt.
    if (counter) payload.counter_payment = { method: counter.method, amount: counter.amount };

    setCreating(true);
    try {
      type CreateResponse = { data?: { id?: string; queue_number?: string; line_push_sent?: boolean; line_push_error?: string; counter_payment_recorded?: boolean | null; receipt_sent?: boolean }; error?: string; code?: string };
      const send = (body: Record<string, unknown>) =>
        fetch('/api/bookings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      let res = await send(payload);
      let j = (await res.json().catch(() => ({}))) as CreateResponse;

      if (res.status === 409 && j.code === SLOT_FULL_CODE) {
        const ok = await confirmOverbook(j.error, { date: draft.booking_date, time: draft.start_time });
        if (!ok) return;
        res = await send({ ...payload, allow_overbook: true });
        j = (await res.json().catch(() => ({}))) as CreateResponse;
      }

      const paywall = readPaywallDetail(res, j);
      if (paywall) { openPaywall(paywall); return; }
      if (!res.ok) { push(j.error ?? t('create_failed', 'เพิ่มคิวไม่สำเร็จ'), 'error'); return; }

      track('booking_created', { channel: 'portal', line_push_sent: Boolean(j.data?.line_push_sent) });
      const paid = j.data?.counter_payment_recorded === true;
      if (counter && !paid) push(t('create_ok_counter_failed', 'เพิ่มคิวสำเร็จ แต่บันทึกรับเงินไม่สำเร็จ กรุณากด "รับเงินแล้ว ส่งใบเสร็จ" ในรายละเอียดคิว'), 'error');
      else if (paid && j.data?.receipt_sent) push(t('create_ok_receipt', 'เพิ่มคิวสำเร็จ บันทึกรับเงินแล้ว และส่งใบเสร็จทาง LINE แล้ว'));
      else if (paid && selected) push(`${t('create_ok_receipt_failed', 'เพิ่มคิวและบันทึกรับเงินแล้ว แต่ส่ง LINE ไม่สำเร็จ')}: ${j.data?.line_push_error ?? '-'}`, 'error');
      else if (paid) push(t('create_ok_paid', 'เพิ่มคิวสำเร็จ และบันทึกรับเงินแล้ว'));
      else if (j.data?.line_push_sent) push(t('create_ok_line', 'เพิ่มคิวสำเร็จ และส่งข้อความ LINE แล้ว'));
      else if (selected) push(`${t('create_ok_line_failed', 'เพิ่มคิวสำเร็จ แต่ส่ง LINE ไม่สำเร็จ')}: ${j.data?.line_push_error ?? '-'}`, 'error');
      else push(t('create_ok', 'เพิ่มคิวสำเร็จ'));

      if (paid && counter?.slip && j.data?.id) {
        const slipOk = await uploadCounterSlip(j.data.id, counter.slip);
        if (!slipOk) push(t('counter_slip_failed', 'แนบสลิปไม่สำเร็จ การรับเงินบันทึกแล้ว'), 'error');
      }

      setCreateResult({
        queueNo: String(j.data?.queue_number ?? '-'),
        branch: branches.find((b) => b.id === draft.branch_id)?.branch_name ?? '-',
        service: services.find((s) => s.id === draft.service_id)?.service_name ?? '-',
        date: draft.booking_date,
        time: draft.start_time,
      });
      reload();
    } finally {
      setCreating(false);
    }
  }

  async function updateStatus(b: BookingRow, status: string) {
    if (saving) return;
    // "อนุมัติ" confirms the queue only — it never marks the money paid. Say so
    // before staff approve a queue whose invoice or slip is still open.
    if (b.status === 'pending_approval' && status === 'confirmed') {
      const warning = approvalPaymentWarning(b.payment_status, b.payment_amount);
      if (warning) {
        const amount = Number(b.payment_amount ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2 });
        const ok = await confirm({
          tone: 'warning',
          title: t('approve_unpaid_title', 'อนุมัติคิวที่ยังไม่ได้ยืนยันการชำระเงิน?'),
          description: warning === 'slip_pending'
            ? t('approve_slip_pending_desc', `มีสลิปรอตรวจอยู่ (ยอดที่ต้องชำระ ${amount} บาท) — การอนุมัติคิวไม่ได้อนุมัติสลิป สถานะชำระเงินจะยังค้าง ให้ไปตรวจและอนุมัติสลิปที่หน้า "ตรวจสอบการชำระเงิน" ด้วย`)
            : t('approve_unpaid_desc', `ลูกค้ายังไม่ได้ชำระ ${amount} บาทผ่านระบบ — อนุมัติเมื่อเก็บเงินที่หน้าร้านแล้ว หรือได้รับเงินช่องทางอื่น สถานะชำระเงินจะยังเป็น "ยังไม่ชำระ"`),
          context: {
            avatar: b.queue_number,
            avatarSquare: true,
            primary: [customerName(b), b.services?.service_name].filter(Boolean).join(' · '),
            secondary: [formatDateDMY(b.booking_date), hhmm(b.start_time), `${amount} บาท`].filter(Boolean).join(' · '),
          },
          confirmLabel: t('approve_unpaid_confirm', 'อนุมัติคิว'),
          cancelLabel: t('approve_unpaid_cancel', 'ยังไม่อนุมัติ'),
        });
        if (!ok) return;
      }
    }
    // Cancellation policy on + a paid / package queue: staff choose whether the
    // customer gets credit / minutes back (no dialog otherwise).
    let refund: boolean | undefined;
    let refundSummary: string | undefined;
    if (status === 'cancelled') {
      const choice = await cancelRefund.ask(b.id, b.queue_number ?? '');
      if (!choice.proceed) return;
      refund = choice.refund;
      refundSummary = choice.summary;
    }
    setSaving(true);
    try {
      const r = await patchBooking({ id: b.id, status, ...(refund !== undefined ? { refund } : {}) });
      if (!r.ok) { push(r.error ?? t('status_failed', 'เปลี่ยนสถานะไม่สำเร็จ'), 'error'); return; }
      if (status === 'cancelled' && refundSummary) {
        push(`ยกเลิกคิวแล้ว — ${refundSummary}`);
      } else if (status === 'cancelled') {
        push(r.lineNotified ? t('cancel_ok_line', 'ยกเลิกคิวแล้ว และแจ้งลูกค้าทาง LINE') : b.line_user_id ? t('cancel_ok_line_failed', 'ยกเลิกคิวแล้ว แต่ส่ง LINE ไม่สำเร็จ') : t('cancel_ok', 'ยกเลิกคิวแล้ว'));
      } else if (status === 'called') {
        // Staff need to know whether the customer's phone actually buzzed; a
        // walk-in without LINE means they have to shout the number themselves.
        if (r.lineNotified) push(t('call_ok_line', 'เรียกคิวแล้ว และแจ้งลูกค้าทาง LINE'));
        else if (b.line_user_id) push(t('call_ok_line_failed', 'เรียกคิวแล้ว แต่ส่ง LINE ไม่สำเร็จ — กรุณาเรียกลูกค้าเอง'), 'error');
        else push(t('call_ok_no_line', 'เรียกคิวแล้ว (คิวไม่ได้ผูก LINE กรุณาเรียกลูกค้าเอง)'));
      } else if (b.status === 'pending_approval' && status === 'confirmed') {
        push(r.lineNotified ? t('approve_ok_line', 'อนุมัติคิวแล้ว และแจ้งลูกค้าทาง LINE') : b.line_user_id ? t('approve_ok_line_failed', 'อนุมัติคิวแล้ว แต่ส่ง LINE ไม่สำเร็จ') : t('approve_ok', 'อนุมัติคิวแล้ว'));
      } else {
        push(t('status_ok', 'อัปเดตสถานะแล้ว'));
      }
      setEditTarget(null);
      reload();
    } finally {
      setSaving(false);
    }
  }

  /**
   * "กู้คิวกลับ": a cancelled booking (usually cancelled by the payment cron
   * because the customer paid late) back to `confirmed`. A full slot asks for
   * the overbook confirmation once, like create / move.
   */
  async function restoreBooking(b: BookingRow) {
    if (saving) return;
    const expired = isPaymentExpiredCancel(b.note);
    const paid = b.payment_status === 'paid';
    const payLabel = b.payment_status ? PAYMENT_META[b.payment_status]?.label : null;
    const ok = await confirm({
      tone: 'primary',
      title: t('restore_title', 'กู้คิวนี้กลับเป็น "ยืนยันแล้ว"?'),
      description: [
        expired ? t('restore_desc_expired', 'คิวนี้ถูกระบบยกเลิกเพราะเลยเวลาชำระเงิน') : t('restore_desc', 'คิวนี้ถูกยกเลิกไปแล้ว'),
        paid
          ? t('restore_desc_paid', 'ลูกค้าชำระเงินแล้ว')
          : `${t('restore_desc_unpaid', 'สถานะชำระเงิน')}: ${payLabel ?? '-'} — ${t('restore_desc_collect', 'ถ้ายังไม่ได้รับเงิน กรุณาเก็บเงินที่หน้าร้านหรือตรวจสลิป')}`,
        t('restore_desc_line', 'ลูกค้าที่ผูก LINE จะได้ข้อความ "ร้านยืนยันคิวของคุณแล้ว" · คิวอื่นในออเดอร์เดียวกันจะถูกกู้กลับด้วย'),
      ].join(' · '),
      context: {
        avatar: b.queue_number,
        avatarSquare: true,
        primary: [customerName(b), b.services?.service_name].filter(Boolean).join(' · '),
        secondary: [formatDateDMY(b.booking_date), hhmm(b.start_time), b.resource_name].filter(Boolean).join(' · '),
      },
      confirmLabel: t('restore_confirm', 'กู้คิวกลับ'),
      cancelLabel: t('restore_cancel', 'ไม่กู้คืน'),
    });
    if (!ok) return;

    setSaving(true);
    try {
      let r = await patchBooking({ id: b.id, restore: true });
      if (!r.ok && r.code === SLOT_FULL_CODE) {
        const over = await confirmOverbook(r.error, { date: b.booking_date, time: b.start_time });
        if (!over) return;
        r = await patchBooking({ id: b.id, restore: true, allow_overbook: true });
      }
      if (!r.ok) { push(r.error ?? t('restore_failed', 'กู้คิวกลับไม่สำเร็จ'), 'error'); return; }
      if (r.lineNotified) push(t('restore_ok_line', 'กู้คิวกลับแล้ว และแจ้งลูกค้าทาง LINE'));
      else if (b.line_user_id) push(t('restore_ok_line_failed', 'กู้คิวกลับแล้ว แต่ส่ง LINE ไม่สำเร็จ — กรุณาแจ้งลูกค้าเอง'), 'error');
      else push(t('restore_ok', 'กู้คิวกลับแล้ว'));
      setEditTarget(null);
      reload();
    } finally {
      setSaving(false);
    }
  }

  /**
   * Move = reschedule + reassign in one PATCH, so the API validates the target
   * once and the customer receives a single LINE notice.
   */
  /** "ต่อเวลา": confirm, then PATCH the new end time (the server checks the resource is free). */
  async function extendBooking(b: BookingRow, endTime: string) {
    if (saving) return;
    await confirm({
      tone: 'primary',
      title: t('extend_confirm_title', 'ต่อเวลาคิวนี้?'),
      description: `${t('extend_confirm_desc', 'เปลี่ยนเวลาสิ้นสุดเป็น')} ${hhmm(endTime)} · ${t('extend_pay_note', 'ค่าบริการส่วนที่ต่อเก็บที่หน้าร้าน')}`,
      context: { primary: `${t('queue_unit', 'คิว')} ${b.queue_number}`, secondary: b.resource_name ?? undefined },
      confirmLabel: t('extend_confirm', 'ต่อเวลา'),
      onConfirm: async () => {
        const r = await patchBooking({ id: b.id, end_time: endTime });
        if (!r.ok) throw new Error(r.error ?? t('extend_failed', 'ต่อเวลาไม่สำเร็จ'));
        push(`${t('extend_ok', 'ต่อเวลาแล้ว ถึง')} ${hhmm(endTime)}`);
        setEditTarget((cur) => (cur && cur.id === b.id ? { ...cur, end_time: endTime } : cur));
        reload();
      },
    });
  }

  async function submitMove(draft: MoveDraft) {
    const b = moveTarget;
    if (!b || saving) return;
    setSaving(true);
    try {
      const slotChanged = draft.date !== b.booking_date || draft.time !== hhmm(b.start_time);
      const resourceChanged = draft.resourceId !== (b.resource_id ?? '');
      const body: Record<string, unknown> = { id: b.id };
      if (slotChanged) { body.booking_date = draft.date; body.start_time = draft.time; }
      if (resourceChanged) body.resource_id = draft.resourceId || null;

      let r = await patchBooking(body);
      if (!r.ok && r.code === SLOT_FULL_CODE) {
        const ok = await confirmOverbook(r.error, { date: draft.date, time: draft.time });
        if (!ok) return;
        r = await patchBooking({ ...body, allow_overbook: true });
      }
      if (!r.ok) { push(r.error ?? t('move_failed', 'ย้ายคิวไม่สำเร็จ'), 'error'); return; }

      if (r.lineNotified) push(t('move_ok_line', 'ย้ายคิวแล้ว และแจ้งลูกค้าทาง LINE'));
      else if (b.line_user_id && slotChanged) push(t('move_ok_line_failed', 'ย้ายคิวแล้ว แต่ส่ง LINE ไม่สำเร็จ — กรุณาแจ้งลูกค้าเอง'), 'error');
      else if (!b.line_user_id) push(t('move_ok_no_line', 'ย้ายคิวแล้ว (คิวไม่ได้ผูก LINE กรุณาแจ้งลูกค้าเอง)'));
      else push(t('move_ok', 'ย้ายคิวแล้ว'));
      setMoveTarget(null);
      setEditTarget(null);
      reload();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack spacing={2}>
      {cancelRefund.dialog}
      <PageHeader
        title={t('title', 'จัดการคิว')}
        description={t('subtitle', 'รายการจองทั้งหมด เปลี่ยนสถานะ โยกย้ายคิว และเพิ่มคิวหน้าร้าน')}
        action={
          <Button
            variant="contained"
            startIcon={<AddRoundedIcon />}
            onClick={() => { setCreateResult(null); setCreateOpen(true); }}
            sx={{ width: { xs: '100%', sm: 'auto' }, minHeight: { xs: 44, sm: 'auto' } }} // phones: full-width thumb target
          >
            {t('add_queue', 'เพิ่มคิวใหม่')}
          </Button>
        }
      />

      <BookingsFilterBar
        value={filter}
        onChange={setFilter}
        onRefresh={reload}
        resources={resources}
        resourceLabel={resourceLabel}
        total={total}
        loading={loading}
      />

      {error ? (
        <Alert severity="error" action={<Button color="inherit" size="small" onClick={reload}>{t('retry', 'ลองใหม่')}</Button>}>
          {error}
        </Alert>
      ) : null}

      <BookingsTable
        rows={rows}
        total={total}
        page={page}
        pageSize={pageSize}
        loading={loading}
        busy={saving}
        resourceLabel={resourceLabel}
        sort={filter.sort}
        onSortChange={(sort) => setFilter((f) => ({ ...f, sort }))}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        onStatus={(b, s) => void updateStatus(b, s)}
        onRestore={(b) => void restoreBooking(b)}
        onMove={setMoveTarget}
        onEdit={setEditTarget}
        onCreate={() => { setCreateResult(null); setCreateOpen(true); }}
      />

      <BookingCreateDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        branches={branches}
        services={activeServices}
        resources={activeResources}
        resourceLabel={resourceLabel}
        creating={creating}
        result={createResult}
        onSubmit={(d, u, c) => void submitCreate(d, u, c)}
        onReset={() => setCreateResult(null)}
        multiSlotEnabled={multiSlotEnabled}
      />

      <BookingEditDrawer
        booking={editTarget}
        resourceLabel={resourceLabel}
        saving={saving}
        onClose={() => setEditTarget(null)}
        onStatus={(b, s) => void updateStatus(b, s)}
        onRestore={(b) => void restoreBooking(b)}
        onMove={setMoveTarget}
        slotMinutes={services.find((s) => s.id === editTarget?.service_id)?.duration_minutes ?? null}
        onExtend={multiSlotEnabled ? (b, end) => void extendBooking(b, end) : undefined}
        onCounterPaid={() => { setEditTarget(null); reload(); }}
      />

      <BookingMoveDialog
        booking={moveTarget}
        resources={resources}
        branches={branches}
        resourceLabel={resourceLabel}
        saving={saving}
        onClose={() => setMoveTarget(null)}
        onSubmit={(d) => void submitMove(d)}
      />
    </Stack>
  );
}
