import { describe, expect, it } from 'vitest';
import {
  counterPaymentBlock,
  counterPaymentLabel,
  counterReceiptRef,
  isCounterPaymentMethod,
  parseCounterAmount,
} from './counter-payment';

describe('parseCounterAmount', () => {
  it('accepts plain, grouped and decimal amounts', () => {
    expect(parseCounterAmount('250')).toBe(250);
    expect(parseCounterAmount('1,250')).toBe(1250);
    expect(parseCounterAmount(' 250.50 ')).toBe(250.5);
    expect(parseCounterAmount(99)).toBe(99);
  });

  it('refuses zero, negatives, text, too many decimals and amounts over the limit', () => {
    for (const bad of ['', '0', '-5', 'abc', '10.555', '1e3', '1000001', null, undefined]) {
      expect(parseCounterAmount(bad)).toBeNull();
    }
  });
});

describe('counterPaymentBlock', () => {
  const base = { id: 'b1', status: 'confirmed', payment_status: 'unpaid' };

  it('allows unpaid, pending, failed and rejected payments', () => {
    for (const payment_status of ['unpaid', 'pending_payment', 'failed', 'rejected', null]) {
      expect(counterPaymentBlock({ ...base, payment_status })).toBeNull();
    }
  });

  it('allows the queue that holds its own order payment', () => {
    expect(counterPaymentBlock({ ...base, status: 'pending_approval', payment_hold_booking_id: 'b1' })).toBeNull();
  });

  it('refuses closed queues, recorded money, slips in review, packages and sibling queues', () => {
    expect(counterPaymentBlock({ ...base, status: 'cancelled' })).toBe('cancelled');
    expect(counterPaymentBlock({ ...base, status: 'no_show' })).toBe('cancelled');
    expect(counterPaymentBlock({ ...base, payment_status: 'paid' })).toBe('already_paid');
    expect(counterPaymentBlock({ ...base, payment_status: 'refunded' })).toBe('already_paid');
    expect(counterPaymentBlock({ ...base, payment_status: 'awaiting_verification' })).toBe('slip_in_review');
    expect(counterPaymentBlock({ ...base, package_id: 'p1' })).toBe('package');
    expect(counterPaymentBlock({ ...base, payment_hold_booking_id: 'b2' })).toBe('paid_by_other_queue');
  });
});

describe('labels and receipt number', () => {
  it('knows its own methods only', () => {
    expect(isCounterPaymentMethod('cash')).toBe(true);
    expect(isCounterPaymentMethod('counter_transfer')).toBe(true);
    expect(isCounterPaymentMethod('bank_transfer')).toBe(false);
    expect(isCounterPaymentMethod(null)).toBe(false);
    expect(counterPaymentLabel('cash')).toBe('เงินสด');
    expect(counterPaymentLabel('counter_transfer')).toBe('โอนเงิน');
  });

  it('uses the Bangkok date', () => {
    // 21 Dec 18:30 UTC is already 22 Dec in Bangkok.
    expect(counterReceiptRef('A012', new Date('2026-12-21T18:30:00Z'))).toBe('RCP-A012-20261222');
    expect(counterReceiptRef('A012', new Date('2026-12-21T05:00:00Z'))).toBe('RCP-A012-20261221');
  });
});
