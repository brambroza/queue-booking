import { describe, expect, it } from 'vitest';
import { receiptPaidByLabel, receiptRefForBooking, receiptResendBlock } from './receipt-resend';

const paid = { id: 'abcdef12-0000-0000-0000-000000000000', queue_number: 'A002', payment_status: 'paid', payment_amount: 250, line_user_id: 'u1', paid_at: '2026-12-20T12:42:00Z' };

describe('receiptResendBlock', () => {
  it('allows a paid booking with an amount and a LINE user', () => {
    expect(receiptResendBlock({ ...paid, payment_method: 'bank_transfer' })).toBeNull();
  });

  it('refuses unpaid, zero amount and no LINE', () => {
    expect(receiptResendBlock({ ...paid, payment_status: 'pending_payment' })).toBe('not_paid');
    expect(receiptResendBlock({ ...paid, payment_status: 'awaiting_verification' })).toBe('not_paid');
    expect(receiptResendBlock({ ...paid, payment_amount: 0 })).toBe('no_amount');
    expect(receiptResendBlock({ ...paid, payment_amount: null })).toBe('no_amount');
    expect(receiptResendBlock({ ...paid, line_user_id: null })).toBe('no_line');
  });
});

describe('receiptRefForBooking', () => {
  it('rebuilds the slip receipt number from the approval date (UTC)', () => {
    expect(receiptRefForBooking({ ...paid, payment_method: 'bank_transfer' })).toBe('RCP-A002-20261220');
  });

  it('uses the Bangkok date for a counter payment', () => {
    expect(receiptRefForBooking({ ...paid, payment_method: 'cash', paid_at: '2026-12-20T18:30:00Z' })).toBe('RCP-A002-20261221');
  });

  it('uses the charge id for Omise and the bank reference for a bank app', () => {
    expect(receiptRefForBooking({ ...paid, payment_method: 'omise_promptpay', omise_charge_id: 'chrg_test_5abc' })).toBe('RCP-TEST_5ABC');
    expect(receiptRefForBooking({ ...paid, payment_method: 'bank_deeplink', bank_provider: 'scb', bank_txn_ref: 'tx9' })).toBe('RCP-SCB-TX9');
    expect(receiptRefForBooking({ ...paid, payment_method: 'bank_deeplink', bank_provider: 'scb' })).toBe('RCP-SCB-ABCDEF12');
  });

  it('falls back to the given time when paid_at is missing', () => {
    expect(receiptRefForBooking({ ...paid, payment_method: 'bank_transfer', paid_at: null }, new Date('2026-12-21T03:00:00Z'))).toBe('RCP-A002-20261221');
  });
});

describe('receiptPaidByLabel', () => {
  it('labels only counter payments', () => {
    expect(receiptPaidByLabel({ ...paid, payment_method: 'counter_transfer' })).toBe('โอนเงิน');
    expect(receiptPaidByLabel({ ...paid, payment_method: 'bank_transfer' })).toBeNull();
  });
});
