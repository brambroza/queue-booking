'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { formatDateDMY } from '@/lib/utils/date-format';
import { FNB_OPTIONS_OFF, type FnbOptions } from '@/lib/fnb/options';
import { kitchenStartTime } from '@/lib/fnb/preorder';

/** `scheduled` = a pre-order not in the kitchen yet; only shops that take pre-orders ever have one. */
type OrderStatus = 'scheduled' | 'new' | 'preparing' | 'served' | 'cancelled';

type Order = {
  id: string;
  booking_id: string;
  status: OrderStatus;
  total_amount: number;
  note: string | null;
  created_at: string;
  /** Set when the order was paid in the system; absent before migration 202611300001. */
  paid_at?: string | null;
  fnb_order_items: Array<{ id: string; item_name: string; unit_price: number; quantity: number; note: string | null }> | null;
  bookings: {
    queue_number: string | null;
    resource_name: string | null;
    booking_date?: string | null;
    start_time?: string | null;
    service_id?: string | null;
    customers: { full_name?: string | null; nickname?: string | null } | { full_name?: string | null; nickname?: string | null }[] | null;
  } | null;
  booking_resources: { resource_name: string | null; resource_code: string | null } | null;
};

/** A food payment waiting for staff: a slip to check, or a QR opened and not paid yet. */
type Payment = {
  id: string;
  booking_id: string;
  amount: number;
  status: 'awaiting_verification' | 'pending_payment' | 'rejected';
  reject_reason: string | null;
  updated_at: string;
  slip_url: string | null;
  bookings: Order['bookings'];
};

type ServiceRequest = {
  id: string;
  request_type: 'call_staff' | 'bill';
  status: 'open' | 'acknowledged';
  booking_amount: number | null;
  fnb_amount: number | null;
  total_amount: number | null;
  created_at: string;
  bookings: Order['bookings'];
  booking_resources: Order['booking_resources'];
};

const STATUS_LABEL: Record<OrderStatus, string> = { scheduled: 'สั่งล่วงหน้า', new: 'ใหม่', preparing: 'กำลังทำ', served: 'เสิร์ฟแล้ว', cancelled: 'ยกเลิก' };
const STATUS_COLOR: Record<OrderStatus, 'warning' | 'info' | 'success' | 'default'> = { scheduled: 'default', new: 'warning', preparing: 'info', served: 'success', cancelled: 'default' };
/** The board refreshes itself so a new order shows up without staff reloading. */
const POLL_MS = 10_000;

function customerLabel(o: Pick<Order, 'bookings'>): string {
  const c = Array.isArray(o.bookings?.customers) ? o.bookings?.customers[0] : o.bookings?.customers;
  return c?.nickname || c?.full_name || '';
}

function whereLabel(o: Pick<Order, 'bookings'> & { booking_resources?: Order['booking_resources'] }): string {
  return o.booking_resources?.resource_name || o.bookings?.resource_name || o.bookings?.queue_number || '—';
}

/** Portal: live order board for staff (new → preparing → served). */
export function FnbOrdersBoard() {
  const { push } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [filter, setFilter] = useState<'open' | 'scheduled' | 'all'>('open');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fnbOff, setFnbOff] = useState(false);
  // Optional switches in effect. All off (the default) = the standard board:
  // no pre-order tab, no payment cards, no extra request.
  const [options, setOptions] = useState<FnbOptions>(FNB_OPTIONS_OFF);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  const confirm = useConfirm();
  const takesPreorders = options.preorderEnabled || options.pickupEnabled;
  const tracksPayment = takesPreorders || options.payEnabled;

  const load = useCallback(async () => {
    const [res, resReq, resPay] = await Promise.all([
      fetch(`/api/fnb-orders?status=${filter === 'all' ? 'all' : filter === 'scheduled' ? 'scheduled' : 'open'}`, { cache: 'no-store' }),
      fetch('/api/fnb-requests', { cache: 'no-store' }),
      tracksPayment ? fetch('/api/fnb-payments', { cache: 'no-store' }) : Promise.resolve(null),
    ]);
    const json = await res.json();
    if (res.ok) setOrders((json.data ?? []) as Order[]);
    // Requests are secondary: a failure here must not hide the orders.
    if (resReq.ok) setRequests(((await resReq.json()).data ?? []) as ServiceRequest[]);
    if (resPay?.ok) setPayments(((await resPay.json()).data ?? []) as Payment[]);
    setLoading(false);
  }, [filter, tracksPayment]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    void fetch('/api/fnb-settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        setFnbOff(j?.data ? j.data.enabled === false : false);
        if (j?.data?.effective) setOptions(j.data.effective as FnbOptions);
      })
      .catch(() => undefined);
  }, []);

  async function move(order: Order, status: OrderStatus) {
    setBusyId(order.id);
    const res = await fetch('/api/fnb-orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: order.id, status }),
    });
    const json = await res.json();
    setBusyId(null);
    if (!res.ok) {
      push(json.error ?? 'อัปเดตสถานะไม่สำเร็จ', 'error');
      return void load();
    }
    if (json.data?.notified === false && status !== 'cancelled') push('อัปเดตแล้ว (ส่ง LINE ถึงลูกค้าไม่ได้)', 'info');
    await load();
  }

  /** Staff decision on a food payment, or cash taken at the counter for a booking. */
  async function payAction(body: { action: 'approve'; id: string } | { action: 'reject'; id: string; reason: string } | { action: 'counter_paid'; booking_id: string }, busyKey: string) {
    setBusyId(busyKey);
    const res = await fetch('/api/fnb-payments', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok) {
      push((json as { error?: string }).error ?? 'บันทึกไม่สำเร็จ', 'error');
      return void load();
    }
    if (body.action === 'reject') setRejecting(null);
    push(body.action === 'approve' ? 'ยืนยันการชำระแล้ว' : body.action === 'reject' ? 'แจ้งลูกค้าให้ส่งสลิปใหม่แล้ว' : 'บันทึกรับเงินแล้ว');
    await load();
  }

  async function counterPaid(order: Order) {
    const ok = await confirm({
      tone: 'warning',
      title: `รับเงินค่าอาหารของ ${whereLabel(order)} แล้ว?`,
      description: 'ออเดอร์ที่ยังไม่ชำระทั้งหมดของคิวนี้จะถูกบันทึกว่าชำระแล้ว (เงินสด/บัตรที่ร้าน) และ QR ที่ลูกค้าเปิดค้างไว้จะถูกยกเลิก',
      confirmLabel: 'บันทึกรับเงิน',
    });
    if (ok) await payAction({ action: 'counter_paid', booking_id: order.booking_id }, order.id);
  }

  async function moveRequest(request: ServiceRequest, status: 'acknowledged' | 'closed') {
    setBusyId(request.id);
    const res = await fetch('/api/fnb-requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: request.id, status }),
    });
    const json = await res.json();
    setBusyId(null);
    if (!res.ok) {
      push(json.error ?? 'อัปเดตคำขอไม่สำเร็จ', 'error');
      return void load();
    }
    if (status === 'acknowledged' && json.data?.notified === false) push('รับทราบแล้ว (ส่ง LINE ถึงลูกค้าไม่ได้)', 'info');
    await load();
  }

  return (
    <Stack spacing={2}>
      {requests.map((r) => (
        <Card key={r.id} sx={{ borderLeft: 4, borderLeftColor: r.status === 'open' ? 'error.main' : 'info.main' }}>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
              <Box>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Typography variant="h6" fontWeight={700}>{whereLabel(r)}</Typography>
                  <Chip size="small" color={r.request_type === 'bill' ? 'secondary' : 'error'} label={r.request_type === 'bill' ? 'ขอเช็คบิล' : 'เรียกพนักงาน'} />
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  {[customerLabel(r), new Date(r.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
              <Chip size="small" color={r.status === 'open' ? 'warning' : 'info'} label={r.status === 'open' ? 'รอรับทราบ' : 'รับทราบแล้ว'} />
            </Stack>
            {r.request_type === 'bill' && r.total_amount !== null ? (
              <Typography sx={{ mt: 1.5 }}>
                ค่าบูทที่ยังไม่จ่าย {Number(r.booking_amount ?? 0).toLocaleString('th-TH')} + อาหาร {Number(r.fnb_amount ?? 0).toLocaleString('th-TH')} ={' '}
                <b>{Number(r.total_amount).toLocaleString('th-TH')} บาท</b>
                <Typography component="span" variant="caption" color="text.secondary" display="block">ยอดโดยประมาณ ณ ตอนที่ลูกค้ากด กรุณายืนยันยอดจริงที่บูท (ยังไม่รวมเวลาที่ใช้เกิน)</Typography>
              </Typography>
            ) : null}
            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              {r.status === 'open' ? (
                <Button variant="contained" disabled={busyId === r.id} onClick={() => void moveRequest(r, 'acknowledged')} sx={{ minHeight: 44 }}>รับทราบ</Button>
              ) : null}
              <Button variant={r.status === 'open' ? 'text' : 'contained'} color="success" disabled={busyId === r.id} onClick={() => void moveRequest(r, 'closed')} sx={{ minHeight: 44 }}>เสร็จแล้ว</Button>
            </Stack>
          </CardContent>
        </Card>
      ))}
      {payments
        .filter((p) => p.status === 'awaiting_verification')
        .map((p) => (
          <Card key={p.id} sx={{ borderLeft: 4, borderLeftColor: 'warning.main' }}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
                <Box>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Typography variant="h6" fontWeight={700}>{whereLabel(p)}</Typography>
                    <Chip size="small" color="warning" label="สลิปค่าอาหารรอตรวจ" />
                  </Stack>
                  <Typography variant="caption" color="text.secondary">
                    {[customerLabel(p), new Date(p.updated_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Typography variant="h6" fontWeight={800}>{Number(p.amount).toLocaleString('th-TH')} บาท</Typography>
              </Stack>
              {p.slip_url ? (
                <Button component="a" href={p.slip_url} target="_blank" rel="noopener noreferrer" variant="outlined" size="small" sx={{ mt: 1.5 }}>เปิดดูสลิป</Button>
              ) : (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>เปิดรูปสลิปไม่ได้ กรุณารีเฟรช</Typography>
              )}
              {rejecting?.id === p.id ? (
                <Stack spacing={1} sx={{ mt: 2 }}>
                  <TextField
                    label="เหตุผลที่ไม่ผ่าน (ลูกค้าจะเห็น)"
                    size="small"
                    value={rejecting.reason}
                    onChange={(e) => setRejecting({ id: p.id, reason: e.target.value })}
                    inputProps={{ maxLength: 300 }}
                    autoFocus
                  />
                  <Stack direction="row" spacing={1}>
                    <Button variant="contained" color="error" disabled={busyId === p.id || !rejecting.reason.trim()} onClick={() => void payAction({ action: 'reject', id: p.id, reason: rejecting.reason.trim() }, p.id)} sx={{ minHeight: 44 }}>ยืนยันไม่ผ่าน</Button>
                    <Button onClick={() => setRejecting(null)} sx={{ minHeight: 44 }}>กลับ</Button>
                  </Stack>
                </Stack>
              ) : (
                <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                  <Button variant="contained" color="success" disabled={busyId === p.id} onClick={() => void payAction({ action: 'approve', id: p.id }, p.id)} sx={{ minHeight: 44 }}>ยืนยันเงินเข้า</Button>
                  <Button color="error" disabled={busyId === p.id} onClick={() => setRejecting({ id: p.id, reason: '' })} sx={{ minHeight: 44 }}>สลิปไม่ผ่าน</Button>
                </Stack>
              )}
            </CardContent>
          </Card>
        ))}
      {fnbOff ? <Alert severity="warning">ตอนนี้ปิดการสั่งอาหารผ่าน LINE อยู่ — ออเดอร์เก่ายังจัดการได้ตามปกติ เปิดได้ที่หน้า “เมนูอาหาร”</Alert> : null}
      <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v: 'open' | 'scheduled' | 'all' | null) => v && setFilter(v)}>
        <ToggleButton value="open">ที่ต้องทำ</ToggleButton>
        {takesPreorders ? <ToggleButton value="scheduled">สั่งล่วงหน้า</ToggleButton> : null}
        <ToggleButton value="all">ย้อนหลัง 24 ชม.</ToggleButton>
      </ToggleButtonGroup>

      {loading ? (
        <Typography color="text.secondary">กำลังโหลด…</Typography>
      ) : orders.length === 0 ? (
        <EmptyState
          title={filter === 'scheduled' ? 'ยังไม่มีออเดอร์ล่วงหน้า' : 'ยังไม่มีออเดอร์'}
          description={filter === 'scheduled' ? 'ออเดอร์ที่ลูกค้าสั่งไว้ก่อนมาถึงจะรออยู่ที่นี่ และย้ายไป "ที่ต้องทำ" เองเมื่อถึงเวลา' : 'ออเดอร์จากลูกค้าจะขึ้นที่นี่อัตโนมัติ'}
        />
      ) : (
        orders.map((o) => (
          <Card key={o.id}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
                <Box>
                  <Typography variant="h6" fontWeight={700}>{whereLabel(o)}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[customerLabel(o), new Date(o.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Stack direction="row" spacing={0.5} alignItems="center">
                  {tracksPayment && o.status !== 'cancelled' ? (
                    <Chip size="small" variant="outlined" color={o.paid_at ? 'success' : 'default'} label={o.paid_at ? 'ชำระแล้ว' : 'ยังไม่ชำระ'} />
                  ) : null}
                  <Chip size="small" color={STATUS_COLOR[o.status] ?? 'default'} label={STATUS_LABEL[o.status] ?? o.status} />
                </Stack>
              </Stack>
              {o.status === 'scheduled' && o.bookings?.start_time ? (
                <Alert severity={o.paid_at ? 'success' : 'warning'} sx={{ mt: 1.5 }}>
                  นัด {formatDateDMY(o.bookings.booking_date)} {String(o.bookings.start_time).slice(0, 5)} น.
                  {options.pickupEnabled && o.bookings.service_id === options.pickupServiceId ? ' · ลูกค้ามารับเอง' : ''}
                  {o.paid_at
                    ? ` · เข้าครัวอัตโนมัติ ${kitchenStartTime(String(o.bookings.start_time), options.leadMinutes)} น.`
                    : options.requirePrepay
                      ? ' · รอลูกค้าชำระเงิน ยังไม่เข้าครัว'
                      : ' · ยังไม่ชำระ จะเข้าครัวเมื่อลูกค้าเช็คอิน'}
                </Alert>
              ) : null}

              <Stack sx={{ mt: 1.5 }} spacing={0.5}>
                {(o.fnb_order_items ?? []).map((i) => (
                  <Stack key={i.id} direction="row" justifyContent="space-between">
                    <Typography>{i.quantity} × {i.item_name}{i.note ? ` (${i.note})` : ''}</Typography>
                    <Typography color="text.secondary">{(i.unit_price * i.quantity).toLocaleString('th-TH')}</Typography>
                  </Stack>
                ))}
              </Stack>
              {o.note ? <Alert severity="info" sx={{ mt: 1.5 }}>{o.note}</Alert> : null}
              <Typography fontWeight={700} sx={{ mt: 1.5 }}>รวม {Number(o.total_amount).toLocaleString('th-TH')} บาท</Typography>

              {o.status === 'new' || o.status === 'preparing' ? (
                <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                  {o.status === 'new' ? (
                    <Button variant="contained" disabled={busyId === o.id} onClick={() => void move(o, 'preparing')} sx={{ minHeight: 44 }}>รับออเดอร์</Button>
                  ) : null}
                  <Button variant="contained" color="success" disabled={busyId === o.id} onClick={() => void move(o, 'served')} sx={{ minHeight: 44 }}>เสิร์ฟแล้ว</Button>
                  <Button color="error" disabled={busyId === o.id} onClick={() => void move(o, 'cancelled')} sx={{ minHeight: 44 }}>ยกเลิก</Button>
                </Stack>
              ) : null}
              {o.status === 'scheduled' ? (
                <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                  <Button variant="contained" disabled={busyId === o.id} onClick={() => void move(o, 'preparing')} sx={{ minHeight: 44 }}>เริ่มทำตอนนี้</Button>
                  <Button color="error" disabled={busyId === o.id} onClick={() => void move(o, 'cancelled')} sx={{ minHeight: 44 }}>ยกเลิก</Button>
                </Stack>
              ) : null}
              {tracksPayment && !o.paid_at && o.status !== 'cancelled' ? (
                <Button variant="outlined" size="small" disabled={busyId === o.id} onClick={() => void counterPaid(o)} sx={{ mt: 1.5 }}>รับเงินที่ร้านแล้ว</Button>
              ) : null}
            </CardContent>
          </Card>
        ))
      )}
    </Stack>
  );
}
