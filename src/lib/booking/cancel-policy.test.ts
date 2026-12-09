import { describe, expect, it } from 'vitest';
import {
  allocateCredit,
  bookingStartMs,
  cancelDeadlineMs,
  cancelLateMessage,
  cancelPolicyNotice,
  cancelQueueValue,
  classifyCancelPayment,
  decideCancelOutcome,
  formatCancelDeadline,
  normalizeCutoffHours,
  policyAppliesToBooking,
  type CancelPolicy,
} from './cancel-policy';

const ON: CancelPolicy = { enabled: true, cutoffHours: 4, enabledAt: '2026-12-01T00:00:00Z' };
const OFF: CancelPolicy = { enabled: false, cutoffHours: 4, enabledAt: null };
const DATE = '2026-12-09';
const START = '18:00:00';
/** Bangkok wall time on DATE as epoch ms. */
const at = (hhmm: string) => bookingStartMs(DATE, hhmm);

function decide(over: Partial<Parameters<typeof decideCancelOutcome>[0]> = {}) {
  return decideCancelOutcome({
    policy: ON,
    bookingDate: DATE,
    startTime: START,
    bookingCreatedAt: '2026-12-08T03:00:00Z',
    nowMs: at('12:00'),
    paymentKind: 'paid',
    queueValue: 500,
    creditUsed: 0,
    actor: 'customer',
    ...over,
  });
}

describe('time helpers', () => {
  it('reads booking date + time as Bangkok wall time', () => {
    expect(new Date(bookingStartMs(DATE, START)).toISOString()).toBe('2026-12-09T11:00:00.000Z');
    expect(Number.isNaN(bookingStartMs('bad', START))).toBe(true);
  });

  it('puts the deadline the cutoff before the start', () => {
    expect(cancelDeadlineMs(DATE, START, 4)).toBe(at('14:00'));
    expect(cancelDeadlineMs(DATE, START, 0)).toBe(at('18:00'));
  });

  it('clamps cutoff hours', () => {
    expect(normalizeCutoffHours(4)).toBe(4);
    expect(normalizeCutoffHours('12')).toBe(12);
    expect(normalizeCutoffHours(-3)).toBe(0);
    expect(normalizeCutoffHours(999)).toBe(168);
    expect(normalizeCutoffHours(null)).toBe(4);
    expect(normalizeCutoffHours('abc')).toBe(4);
  });

  it('formats the deadline, with the date when it is another day', () => {
    expect(formatCancelDeadline(at('14:00'), DATE)).toBe('14:00');
    expect(formatCancelDeadline(cancelDeadlineMs(DATE, '02:00', 4), DATE)).toBe('22:00 ของวันที่ 8 ธ.ค.');
  });
});

describe('policyAppliesToBooking', () => {
  it('is false when the switch is off', () => {
    expect(policyAppliesToBooking(OFF, '2026-12-08T00:00:00Z')).toBe(false);
  });
  it('skips queues created before the switch was turned on', () => {
    expect(policyAppliesToBooking(ON, '2026-11-30T23:00:00Z')).toBe(false);
    expect(policyAppliesToBooking(ON, '2026-12-01T00:00:00Z')).toBe(true);
  });
  it('covers the queue when a timestamp is unknown', () => {
    expect(policyAppliesToBooking({ ...ON, enabledAt: null }, null)).toBe(true);
  });
});

describe('decideCancelOutcome — customer', () => {
  it('gives the queue value as credit when cancelled in time', () => {
    expect(decide()).toMatchObject({ outcome: 'credit', creditAmount: 500, inTime: true, needsConfirm: false });
  });

  it('counts a cancel exactly at the deadline as in time', () => {
    expect(decide({ nowMs: at('14:00') }).outcome).toBe('credit');
    expect(decide({ nowMs: at('14:00') + 1 }).outcome).toBe('forfeit');
  });

  it('forfeits a late cancel and asks the customer to confirm', () => {
    expect(decide({ nowMs: at('16:00') })).toMatchObject({ outcome: 'forfeit', creditAmount: 0, needsConfirm: true });
  });

  it('gives package minutes back in time, not late', () => {
    expect(decide({ paymentKind: 'package' }).outcome).toBe('package_refund');
    expect(decide({ paymentKind: 'package', nowMs: at('17:00') })).toMatchObject({ outcome: 'forfeit', needsConfirm: true });
  });

  it('waits for the slip approval', () => {
    expect(decide({ paymentKind: 'slip' })).toMatchObject({ outcome: 'credit_pending', creditAmount: 500 });
    expect(decide({ paymentKind: 'slip', nowMs: at('17:00') }).outcome).toBe('forfeit');
  });

  it('has nothing to give for an unpaid queue, at any time', () => {
    expect(decide({ paymentKind: 'unpaid' }).outcome).toBe('none');
    expect(decide({ paymentKind: 'unpaid', nowMs: at('17:30') })).toMatchObject({ outcome: 'none', needsConfirm: false });
  });

  it('returns credit that paid part of an order whose money part was never paid', () => {
    expect(decide({ paymentKind: 'unpaid', creditUsed: 200, nowMs: at('17:30') })).toMatchObject({ outcome: 'credit', creditAmount: 200 });
  });

  it('keeps the old behaviour with the switch off', () => {
    expect(decide({ policy: OFF }).outcome).toBe('none');
    expect(decide({ policy: OFF, nowMs: at('17:59') })).toMatchObject({ outcome: 'none', needsConfirm: false });
    expect(decide({ policy: OFF, paymentKind: 'package', nowMs: at('17:59') }).outcome).toBe('package_refund');
    expect(decide({ policy: OFF, creditUsed: 300 })).toMatchObject({ outcome: 'credit', creditAmount: 300 });
  });

  it('keeps the old behaviour for queues booked before the switch was on', () => {
    expect(decide({ bookingCreatedAt: '2026-11-20T00:00:00Z', nowMs: at('17:00') }).outcome).toBe('none');
    expect(decide({ bookingCreatedAt: '2026-11-20T00:00:00Z', paymentKind: 'package', nowMs: at('17:00') }).outcome).toBe('package_refund');
  });

  it('never gives less than the credit that paid the queue', () => {
    expect(decide({ queueValue: 0, creditUsed: 450 })).toMatchObject({ outcome: 'credit', creditAmount: 450 });
  });

  it('does not punish a malformed date', () => {
    expect(decide({ bookingDate: 'x' })).toMatchObject({ outcome: 'credit', inTime: true });
  });
});

describe('decideCancelOutcome — staff', () => {
  it('gives credit whatever the time unless staff untick it', () => {
    expect(decide({ actor: 'staff', nowMs: at('17:50') })).toMatchObject({ outcome: 'credit', creditAmount: 500, needsConfirm: false });
    expect(decide({ actor: 'staff', staffRefund: false })).toMatchObject({ outcome: 'forfeit', needsConfirm: false });
  });
  it('handles packages and slips', () => {
    expect(decide({ actor: 'staff', paymentKind: 'package', nowMs: at('17:50') }).outcome).toBe('package_refund');
    expect(decide({ actor: 'staff', paymentKind: 'package', staffRefund: false }).outcome).toBe('forfeit');
    expect(decide({ actor: 'staff', paymentKind: 'slip' }).outcome).toBe('credit_pending');
  });
  it('gives no money credit while the switch is off', () => {
    expect(decide({ actor: 'staff', policy: OFF }).outcome).toBe('none');
    expect(decide({ actor: 'staff', policy: OFF, paymentKind: 'package' }).outcome).toBe('package_refund');
    expect(decide({ actor: 'staff', policy: OFF, creditUsed: 100 })).toMatchObject({ outcome: 'credit', creditAmount: 100 });
  });
  it('has nothing to do for an unpaid queue', () => {
    expect(decide({ actor: 'staff', paymentKind: 'unpaid' }).outcome).toBe('none');
  });
});

describe('classifyCancelPayment', () => {
  it('reads the paying queue', () => {
    expect(classifyCancelPayment({}, { payment_status: 'paid', payment_amount: 500 })).toBe('paid');
    expect(classifyCancelPayment({}, { payment_status: 'awaiting_verification', payment_amount: 500 })).toBe('slip');
    expect(classifyCancelPayment({}, { payment_status: 'pending_payment', payment_amount: 500 })).toBe('unpaid');
    expect(classifyCancelPayment({}, null)).toBe('unpaid');
  });
  it('prefers a package that was not refunded yet', () => {
    expect(classifyCancelPayment({ package_id: 'p', package_minutes: 60 }, { payment_status: 'paid' })).toBe('package');
    expect(classifyCancelPayment({ package_id: 'p', package_minutes: 60, package_refunded_at: '2026-12-01' }, null)).toBe('unpaid');
  });
  it('treats a queue fully covered by credit as paid', () => {
    expect(classifyCancelPayment({ credit_amount: 500 }, { payment_status: null, payment_amount: null })).toBe('paid');
    expect(classifyCancelPayment({ credit_amount: 200 }, { payment_status: 'pending_payment', payment_amount: 300 })).toBe('unpaid');
  });
});

describe('cancelQueueValue', () => {
  it('uses the stored price', () => {
    expect(cancelQueueValue({ priceAmount: 450, orderPaidAmount: 950, orderQueueCount: 2, creditUsed: 0 })).toBe(450);
  });
  it('falls back to an equal share of what the order paid', () => {
    expect(cancelQueueValue({ priceAmount: null, orderPaidAmount: 1000, orderQueueCount: 2, creditUsed: 0 })).toBe(500);
    expect(cancelQueueValue({ priceAmount: null, orderPaidAmount: 300, orderQueueCount: 1, creditUsed: 200 })).toBe(500);
    expect(cancelQueueValue({ priceAmount: null, orderPaidAmount: null, orderQueueCount: 0, creditUsed: 0 })).toBe(0);
  });
});

describe('allocateCredit', () => {
  it('spends credit queue by queue', () => {
    expect(allocateCredit(700, [500, 450])).toEqual({ perQueue: [500, 200], total: 700 });
    expect(allocateCredit(2000, [500, 450])).toEqual({ perQueue: [500, 450], total: 950 });
    expect(allocateCredit(0, [500])).toEqual({ perQueue: [0], total: 0 });
    expect(allocateCredit(-5, [500])).toEqual({ perQueue: [0], total: 0 });
  });
});

describe('customer texts', () => {
  const base = { policy: ON, bookingDate: DATE, startTime: START, nowMs: at('09:00') };
  it('shows nothing without a policy', () => {
    expect(cancelPolicyNotice({ ...base, policy: OFF, kind: 'money' })).toBeNull();
    expect(cancelPolicyNotice({ ...base, policy: null, kind: 'money' })).toBeNull();
  });
  it('states the deadline and what comes back', () => {
    expect(cancelPolicyNotice({ ...base, kind: 'money' })).toBe('ยกเลิกก่อน 14:00 (4 ชม. ก่อนถึงคิว) ได้เครดิตไว้ใช้ครั้งถัดไป หลังจากนั้นไม่ได้เครดิตคืน');
    expect(cancelPolicyNotice({ ...base, kind: 'package' })).toBe('ยกเลิกก่อน 14:00 (4 ชม. ก่อนถึงคิว) ได้นาทีคืนเข้าแพ็กเกจ หลังจากนั้นไม่คืนนาที');
  });
  it('says so when the queue was booked inside the cutoff', () => {
    expect(cancelPolicyNotice({ ...base, nowMs: at('16:00'), kind: 'money' })).toBe('คิวนี้จองภายใน 4 ชม. ก่อนถึงคิว ยกเลิกแล้วไม่ได้เครดิตคืน');
  });
  it('words a multi-queue order per queue', () => {
    expect(cancelPolicyNotice({ ...base, kind: 'money', multi: true })).toBe('แต่ละคิวยกเลิกก่อนเวลาเริ่ม 4 ชม. ได้เครดิตไว้ใช้ครั้งถัดไป หลังจากนั้นไม่ได้เครดิตคืน');
  });
  it('warns before a late cancel', () => {
    expect(cancelLateMessage(at('14:00'), DATE, 'money')).toBe('เลยเวลายกเลิกแล้ว (ต้องก่อน 14:00) ยกเลิกตอนนี้จะไม่ได้เครดิตคืน');
    expect(cancelLateMessage(at('14:00'), DATE, 'package')).toBe('เลยเวลายกเลิกแล้ว (ต้องก่อน 14:00) ยกเลิกตอนนี้จะไม่ได้นาทีคืนเข้าแพ็กเกจ');
  });
});
