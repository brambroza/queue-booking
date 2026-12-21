import { createAdminClient } from '@/lib/supabase/admin';
import type { Lang } from '@/lib/i18n/types';
import { deeplinkPaymentFlex, qrPaymentFlex, transferPaymentFlex } from '@/lib/line/messages-payment';
import { resolveCustomerLiffUrl } from '@/lib/line/liff-url';
import type { BankCode, PaymentMethod } from '@/types/db';
import { getShopPaymentConfig } from './settings';
import { createBookingQrPayment } from './qr';
import { createBookingTransferPayment } from './transfer';
import { createBookingDeeplinkPayment } from './deeplink';
import { createBookingMobileBankingPayment } from './mobile-banking';
import { isMobileBankingAmountOk, type OmisePlatformType } from './mobile-banking/banks';

export interface PaymentBankInfo {
  payeeName: string | null;
  promptpayMasked: string | null;
  bankName: string | null;
  bankAccountNo: string | null;
  bankAccountName: string | null;
}

export interface PaymentDeeplinkInfo {
  /** Bank app that opens — `scb`/`kbank` for direct bank APIs, any BankCode for Omise Mobile Banking. */
  provider: BankCode;
  provider_name: string;
  /** Bank deeplink or Omise `authorize_uri`. */
  deeplink_url: string;
  return_url: string;
}

export interface PaymentSetupResult {
  method: PaymentMethod;
  amountTHB: number;
  /** Empty string on the bank-app paths — there is nothing to scan. */
  qrImageUrl: string;
  expiresAt: string | null;
  isTest: boolean;
  /** Ready-to-push LINE Flex message for this method. */
  flex: object;
  /** Payee details — only present on the bank-transfer path. */
  bank: PaymentBankInfo | null;
  /** Bank-app link — present on the bank_deeplink and omise_mobile_banking paths. */
  deeplink: PaymentDeeplinkInfo | null;
}

/** Statuses where re-issuing an invoice would destroy state the customer already advanced. */
const LOCKED_STATUSES = new Set(['awaiting_verification', 'paid']);

/**
 * Customer "my queues" link for payment Flex buttons (upload slip, check status),
 * carrying `booking_id` so LIFF opens that queue's payment panel directly.
 * Must be a `liff.line.me` link: a plain app URL opens outside the LIFF context,
 * so the page cannot log the customer in and the upload never happens.
 */
async function accountLiffUrl(
  admin: ReturnType<typeof createAdminClient>,
  shopId: string,
  shopKey: string | null | undefined,
  bookingId: string,
): Promise<string | null> {
  if (!shopKey) return null;
  const { data } = await admin
    .from('shops')
    .select('liff_id,liff_id_login_shop')
    .eq('id', shopId)
    .maybeSingle();
  const row = (data ?? {}) as { liff_id?: string | null; liff_id_login_shop?: string | null };
  return (
    resolveCustomerLiffUrl({
      shopKey,
      liffId: row.liff_id ?? null,
      liffIdLoginShop: row.liff_id_login_shop ?? null,
      tab: 'account',
      bookingId,
      appUrl: process.env.NEXT_PUBLIC_APP_URL ?? null,
    }) ?? null
  );
}

/**
 * Decide how a booking gets paid for, set it up, and return everything the
 * caller needs to tell the customer.
 *
 * Both booking routes call this instead of reaching into a specific provider,
 * so the enable/price/idempotency rules live in exactly one place.
 * Returns null when no payment is due or possible — that is not an error.
 */
export async function resolvePaymentForBooking(opts: {
  bookingId: string;
  shopId: string;
  companyId: string;
  shopKey?: string | null;
  amountTHB: number;
  shopName: string;
  queueNumber: string;
  serviceName: string;
  branchName: string;
  dateLabel: string;
  timeLabel: string;
  requestedMethod?: PaymentMethod | null;
  /** Which bank the customer tapped; only meaningful with a bank-app method. */
  requestedBankProvider?: BankCode | null;
  /** Omise platform hint (from the user agent) for mobile banking. */
  platformType?: OmisePlatformType | null;
  /** Bank transfer only: keep this deadline (re-issue after a partial cancel) instead of a new window. */
  keepExpiresAt?: string | null;
  /** Language of the payment card (`flex`); Thai when omitted. `dateLabel` must already be in it. */
  lang?: Lang;
}): Promise<PaymentSetupResult | null> {
  if (!(opts.amountTHB > 0)) return null;

  const admin = createAdminClient();
  const config = await getShopPaymentConfig(admin, opts.shopId);
  // Omise refuses mobile banking outside its limits — drop it so the booking
  // falls through to the next usable method instead of ending up unpayable.
  const enabledMethods = config.enabledMethods.filter(
    (m) => m !== 'omise_mobile_banking' || isMobileBankingAmountOk(opts.amountTHB),
  );
  if (enabledMethods.length === 0) return null;

  // Never clobber a booking the customer has already paid or submitted a slip for.
  const { data: current } = await admin
    .from('bookings')
    .select('payment_status')
    .eq('id', opts.bookingId)
    .maybeSingle();
  if (current && LOCKED_STATUSES.has(String(current.payment_status))) return null;

  const method: PaymentMethod =
    opts.requestedMethod && enabledMethods.includes(opts.requestedMethod)
      ? opts.requestedMethod
      : enabledMethods[0];

  const accountUrl = await accountLiffUrl(admin, opts.shopId, opts.shopKey, opts.bookingId);

  const common = {
    shopName: opts.shopName,
    queueNumber: opts.queueNumber,
    service: opts.serviceName,
    branch: opts.branchName,
    date: opts.dateLabel,
    time: opts.timeLabel,
    lang: opts.lang ?? 'th',
  };

  if (method === 'bank_deeplink') {
    // A deeplink needs a public return URL, which needs the shop key.
    if (!opts.shopKey) return null;
    const providerConfig =
      config.deeplinkProviders.find((p) => p.provider === opts.requestedBankProvider) ?? config.deeplinkProviders[0];
    if (!providerConfig) return null;

    const result = await createBookingDeeplinkPayment({
      bookingId: opts.bookingId,
      shopId: opts.shopId,
      companyId: opts.companyId,
      shopKey: opts.shopKey,
      shopName: opts.shopName,
      queueNumber: opts.queueNumber,
      amountTHB: opts.amountTHB,
      providerConfig,
    });
    if (!result) return null;

    return {
      method,
      amountTHB: result.amountTHB,
      qrImageUrl: '',
      expiresAt: result.expiresAt,
      isTest: providerConfig.environment === 'sandbox',
      bank: null,
      deeplink: {
        provider: result.provider,
        provider_name: result.providerName,
        deeplink_url: result.deeplinkUrl,
        return_url: result.returnUrl,
      },
      flex: deeplinkPaymentFlex({
        ...common,
        amountTHB: result.amountTHB,
        bankName: result.providerName,
        deeplinkUrl: result.deeplinkUrl,
        fallbackUrl: result.returnUrl,
        expiresAt: result.expiresAt,
        accountUrl,
      }),
    };
  }

  if (method === 'omise_mobile_banking') {
    // Omise needs an https return_uri, which needs the shop key.
    if (!opts.shopKey) return null;
    const bank =
      config.mobileBankingBanks.find((b) => b === opts.requestedBankProvider) ?? config.mobileBankingBanks[0];
    if (!bank) return null;

    const result = await createBookingMobileBankingPayment({
      bookingId: opts.bookingId,
      shopId: opts.shopId,
      companyId: opts.companyId,
      shopKey: opts.shopKey,
      shopName: opts.shopName,
      queueNumber: opts.queueNumber,
      amountTHB: opts.amountTHB,
      bank,
      platformType: opts.platformType ?? null,
      config,
    });
    if (!result) return null;

    return {
      method,
      amountTHB: result.amountTHB,
      qrImageUrl: '',
      expiresAt: result.expiresAt,
      isTest: result.isTest,
      bank: null,
      deeplink: {
        provider: result.bank,
        provider_name: result.bankName,
        deeplink_url: result.authorizeUri,
        return_url: result.returnUrl,
      },
      flex: deeplinkPaymentFlex({
        ...common,
        amountTHB: result.amountTHB,
        bankName: result.bankName,
        deeplinkUrl: result.authorizeUri,
        fallbackUrl: result.returnUrl,
        expiresAt: result.expiresAt,
        accountUrl,
      }),
    };
  }

  if (method === 'bank_transfer') {
    const result = await createBookingTransferPayment({
      bookingId: opts.bookingId,
      shopId: opts.shopId,
      companyId: opts.companyId,
      amountTHB: opts.amountTHB,
      config,
      keepExpiresAt: opts.keepExpiresAt ?? null,
    });
    if (!result) return null;

    return {
      method,
      amountTHB: result.amountTHB,
      qrImageUrl: result.qrImageUrl,
      expiresAt: result.expiresAt,
      isTest: false,
      bank: {
        payeeName: result.payeeName,
        promptpayMasked: result.promptpayMasked,
        bankName: result.bankName,
        bankAccountNo: result.bankAccountNo,
        bankAccountName: result.bankAccountName,
      },
      deeplink: null,
      flex: transferPaymentFlex({
        ...common,
        amountTHB: result.amountTHB,
        qrImageUrl: result.qrImageUrl,
        payeeName: result.payeeName,
        promptpayMasked: result.promptpayMasked,
        bankName: result.bankName,
        bankAccountNo: result.bankAccountNo,
        expiresAt: result.expiresAt,
        uploadUrl: accountUrl,
      }),
    };
  }

  const result = await createBookingQrPayment({
    bookingId: opts.bookingId,
    shopId: opts.shopId,
    companyId: opts.companyId,
    amountTHB: opts.amountTHB,
    shopName: opts.shopName,
    queueNumber: opts.queueNumber,
    config,
  });
  if (!result) return null;

  return {
    method: 'omise_promptpay',
    amountTHB: result.amountTHB,
    qrImageUrl: result.qrImageUrl,
    expiresAt: result.expiresAt,
    isTest: result.isTest,
    bank: null,
    deeplink: null,
    flex: qrPaymentFlex({
      ...common,
      amountTHB: result.amountTHB,
      qrImageUrl: result.qrImageUrl,
      expiresAt: result.expiresAt,
      isTest: result.isTest,
    }),
  };
}
