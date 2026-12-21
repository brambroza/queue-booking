import { formatDateTime } from '@/lib/i18n/format';
import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

/**
 * Text of a payment card in the customer's language.
 * @param lang Language of the card.
 * @param key Key inside the `linePay` namespace.
 * @param params Values for `{name}` placeholders.
 */
function tx(lang: Lang, key: string, params?: Record<string, string | number>): string {
  return serverT(lang, `linePay.${key}`, params);
}

/**
 * Amount with two decimals, digits grouped the way the language reads them.
 * @param amount Baht.
 * @param lang Language of the card.
 */
function formatTHB(amount: number, lang: Lang = 'th') {
  return amount.toLocaleString(lang === 'th' ? 'th-TH' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Date and time of a deadline / payment, Bangkok time (Thai: Buddhist year, as before).
 * @param iso ISO timestamp.
 * @param lang Language of the card.
 */
function whenLabel(iso: string, lang: Lang): string {
  if (lang !== 'th') return formatDateTime(iso, lang);
  return new Date(iso).toLocaleString('th-TH', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok',
  });
}

/** Flex Message ส่ง QR PromptPay ให้ลูกค้าสแกนชำระ */
export function qrPaymentFlex(payload: {
  shopName: string;
  queueNumber: string;
  service: string;
  branch: string;
  date: string;
  time: string;
  amountTHB: number;
  qrImageUrl: string;
  expiresAt?: string | null;
  isTest?: boolean;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const expireLabel = payload.expiresAt ? whenLabel(payload.expiresAt, lang) : null;

  const noteContents: Array<Record<string, unknown>> = [
    { type: 'text', text: tx(lang, 'qr_note'), size: 'xs', color: '#4b5563', wrap: true },
  ];
  if (expireLabel) {
    noteContents.push({ type: 'text', text: tx(lang, 'qr_expires', { when: expireLabel }), size: 'xs', color: '#ef4444', margin: 'sm', wrap: true });
  }
  if (payload.isTest) {
    noteContents.push({ type: 'text', text: '[TEST MODE]', size: 'xs', color: '#6b7280', margin: 'sm' });
  }

  return {
    type: 'flex',
    altText: tx(lang, 'qr_alt', { amount: formatTHB(payload.amountTHB, lang), queue: payload.queueNumber }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#1d4ed8',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffff99', size: 'xs' },
          { type: 'text', text: tx(lang, 'qr_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          {
            type: 'box',
            layout: 'vertical',
            spacing: 'xs',
            contents: [
              { type: 'text', text: tx(lang, 'queue_title', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
              { type: 'text', text: tx(lang, 'service_row', { service: payload.service }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: tx(lang, 'branch_row', { branch: payload.branch }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: `${payload.date}  ${payload.time}`, size: 'sm', color: '#374151' },
            ],
          },
          {
            type: 'separator',
          },
          {
            type: 'box',
            layout: 'vertical',
            alignItems: 'center',
            contents: [
              {
                type: 'text',
                text: tx(lang, 'amount', { amount: formatTHB(payload.amountTHB, lang) }),
                weight: 'bold',
                size: 'xxl',
                color: '#1d4ed8',
              },
              {
                type: 'image',
                url: payload.qrImageUrl,
                size: 'full',
                aspectMode: 'fit',
                aspectRatio: '1:1',
                margin: 'md',
              },
            ],
          },
          {
            type: 'box',
            layout: 'vertical',
            backgroundColor: '#f0fdf4',
            cornerRadius: '8px',
            paddingAll: '10px',
            contents: noteContents,
          },
        ],
      },
    },
  };
}

/** Flex Message ส่ง QR PromptPay ของร้านเอง พร้อมปุ่มอัปโหลดสลิป (ช่องทางโอนเงิน) */
export function transferPaymentFlex(payload: {
  shopName: string;
  queueNumber: string;
  service: string;
  branch: string;
  date: string;
  time: string;
  amountTHB: number;
  qrImageUrl: string;
  payeeName?: string | null;
  promptpayMasked?: string | null;
  bankName?: string | null;
  bankAccountNo?: string | null;
  expiresAt?: string | null;
  uploadUrl?: string | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const expireLabel = payload.expiresAt ? whenLabel(payload.expiresAt, lang) : null;

  const payeeLines: Array<Record<string, unknown>> = [];
  if (payload.payeeName) {
    payeeLines.push({ type: 'text', text: tx(lang, 'transfer_payee', { name: payload.payeeName }), size: 'xs', color: '#374151', wrap: true });
  }
  if (payload.promptpayMasked) {
    payeeLines.push({ type: 'text', text: `PromptPay: ${payload.promptpayMasked}`, size: 'xs', color: '#374151' });
  }
  if (payload.bankName && payload.bankAccountNo) {
    payeeLines.push({ type: 'text', text: `${payload.bankName} ${payload.bankAccountNo}`, size: 'xs', color: '#374151', wrap: true });
  }

  const noteContents: Array<Record<string, unknown>> = [
    { type: 'text', text: tx(lang, 'transfer_note'), size: 'xs', color: '#4b5563', wrap: true },
  ];
  if (expireLabel) {
    noteContents.push({ type: 'text', text: tx(lang, 'pay_within', { when: expireLabel }), size: 'xs', color: '#ef4444', margin: 'sm', wrap: true });
  }

  const bubble: Record<string, unknown> = {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#1d4ed8',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: payload.shopName, color: '#ffffff99', size: 'xs' },
        { type: 'text', text: tx(lang, 'transfer_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      contents: [
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: tx(lang, 'queue_title', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
            { type: 'text', text: tx(lang, 'service_row', { service: payload.service }), size: 'sm', color: '#374151', wrap: true },
            { type: 'text', text: tx(lang, 'branch_row', { branch: payload.branch }), size: 'sm', color: '#374151', wrap: true },
            { type: 'text', text: `${payload.date}  ${payload.time}`, size: 'sm', color: '#374151' },
          ],
        },
        { type: 'separator' },
        {
          type: 'box',
          layout: 'vertical',
          alignItems: 'center',
          contents: [
            { type: 'text', text: tx(lang, 'amount', { amount: formatTHB(payload.amountTHB, lang) }), weight: 'bold', size: 'xxl', color: '#1d4ed8' },
            { type: 'image', url: payload.qrImageUrl, size: 'full', aspectMode: 'fit', aspectRatio: '1:1', margin: 'md' },
          ],
        },
        ...(payeeLines.length ? [{ type: 'box', layout: 'vertical', spacing: 'xs', contents: payeeLines }] : []),
        {
          type: 'box',
          layout: 'vertical',
          backgroundColor: '#eff6ff',
          cornerRadius: '8px',
          paddingAll: '10px',
          contents: noteContents,
        },
      ],
    },
  };

  if (payload.uploadUrl) {
    bubble.footer = {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#1d4ed8',
          action: { type: 'uri', label: tx(lang, 'upload_slip'), uri: payload.uploadUrl },
        },
      ],
    };
  }

  return {
    type: 'flex',
    altText: tx(lang, 'transfer_alt', { amount: formatTHB(payload.amountTHB, lang), queue: payload.queueNumber }),
    contents: bubble,
  };
}

/**
 * Flex Message สำหรับชำระผ่านแอปธนาคาร (deeplink) — ปุ่มหลักเปิดแอปธนาคาร
 * ปุ่มรองกลับเข้า LIFF เพื่อออกลิงก์ใหม่ถ้าหมดอายุ
 *
 * LINE accepts only http(s)/line/tel URIs in Flex actions, so a bank scheme
 * link (`scbeasy://…`) is routed through `fallbackUrl` (our return page, which
 * re-opens the deeplink in the system browser) instead of being put in the
 * button directly.
 */
export function deeplinkPaymentFlex(payload: {
  shopName: string;
  queueNumber: string;
  service: string;
  branch: string;
  date: string;
  time: string;
  amountTHB: number;
  bankName: string;
  deeplinkUrl: string;
  /** https page that can relaunch the bank app when the deeplink itself is not https. */
  fallbackUrl: string;
  expiresAt?: string | null;
  accountUrl?: string | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const expireLabel = payload.expiresAt ? whenLabel(payload.expiresAt, lang) : null;

  const buttonUri = /^https:\/\//i.test(payload.deeplinkUrl) ? payload.deeplinkUrl : payload.fallbackUrl;

  const noteContents: Array<Record<string, unknown>> = [
    { type: 'text', text: tx(lang, 'deeplink_note', { bank: payload.bankName }), size: 'xs', color: '#4b5563', wrap: true },
  ];
  if (expireLabel) {
    noteContents.push({ type: 'text', text: tx(lang, 'pay_within', { when: expireLabel }), size: 'xs', color: '#ef4444', margin: 'sm', wrap: true });
  }

  const footerButtons: Array<Record<string, unknown>> = [
    {
      type: 'button',
      style: 'primary',
      color: '#1d4ed8',
      action: { type: 'uri', label: tx(lang, 'deeplink_open', { bank: payload.bankName }), uri: buttonUri },
    },
  ];
  if (payload.accountUrl) {
    footerButtons.push({
      type: 'button',
      style: 'link',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'deeplink_status'), uri: payload.accountUrl },
    });
  }

  return {
    type: 'flex',
    altText: tx(lang, 'deeplink_alt', { amount: formatTHB(payload.amountTHB, lang), bank: payload.bankName, queue: payload.queueNumber }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#1d4ed8',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffff99', size: 'xs' },
          { type: 'text', text: tx(lang, 'deeplink_title', { bank: payload.bankName }), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          {
            type: 'box',
            layout: 'vertical',
            spacing: 'xs',
            contents: [
              { type: 'text', text: tx(lang, 'queue_title', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
              { type: 'text', text: tx(lang, 'service_row', { service: payload.service }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: tx(lang, 'branch_row', { branch: payload.branch }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: `${payload.date}  ${payload.time}`, size: 'sm', color: '#374151' },
            ],
          },
          { type: 'separator' },
          {
            type: 'box',
            layout: 'vertical',
            alignItems: 'center',
            contents: [
              { type: 'text', text: tx(lang, 'amount', { amount: formatTHB(payload.amountTHB, lang) }), weight: 'bold', size: 'xxl', color: '#1d4ed8' },
            ],
          },
          {
            type: 'box',
            layout: 'vertical',
            backgroundColor: '#eff6ff',
            cornerRadius: '8px',
            paddingAll: '10px',
            contents: noteContents,
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Text under "ได้รับสลิปแล้ว" — differs when the slip came after the queue was
 * cancelled for non-payment (see `/payment/slip` late outcomes).
 * @param late Outcome of a late slip, if any.
 * @param lang Language of the text; Thai when omitted.
 */
export function slipReceivedHint(late?: 'restored' | 'slot_taken' | 'not_restored' | null, lang: Lang = 'th'): string {
  switch (late) {
    case 'restored':
      return tx(lang, 'slip_hint_restored');
    case 'slot_taken':
      return tx(lang, 'slip_hint_slot_taken');
    case 'not_restored':
      return tx(lang, 'slip_hint_not_restored');
    default:
      return tx(lang, 'slip_hint_default');
  }
}

/** Flex Message ยืนยันว่าได้รับสลิปแล้ว กำลังรอร้านตรวจสอบ */
export function slipReceivedFlex(payload: {
  shopName: string;
  queueNumber: string;
  amountTHB: number;
  /** Set when the slip arrived after the queue was cancelled for non-payment. */
  late?: 'restored' | 'slot_taken' | 'not_restored' | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const lateBad = payload.late === 'slot_taken' || payload.late === 'not_restored';
  return {
    type: 'flex',
    altText: tx(lang, 'slip_received_alt', { queue: payload.queueNumber }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: payload.shopName, size: 'xs', color: '#9ca3af' },
          { type: 'text', text: tx(lang, 'slip_received_title'), weight: 'bold', size: 'lg', color: '#111827', margin: 'sm' },
          { type: 'separator', margin: 'md' },
          { type: 'text', text: tx(lang, 'queue_row', { queue: payload.queueNumber }), size: 'sm', color: '#374151', margin: 'md' },
          { type: 'text', text: tx(lang, 'amount_row', { amount: formatTHB(payload.amountTHB, lang) }), size: 'sm', color: '#374151' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: lateBad ? '#fff1f2' : '#fffbeb',
            cornerRadius: '8px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: slipReceivedHint(payload.late, lang), size: 'xs', color: lateBad ? '#9f1239' : '#b45309', wrap: true },
            ],
          },
        ],
      },
    },
  };
}

/** Flex Message แจ้งลูกค้าว่าสลิปไม่ผ่าน พร้อมเหตุผลและลิงก์อัปใหม่ */
export function slipRejectedFlex(payload: {
  shopName: string;
  queueNumber: string;
  amountTHB: number;
  reason: string;
  uploadUrl?: string | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const bubble: Record<string, unknown> = {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#e11d48',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: payload.shopName, color: '#ffffff99', size: 'xs' },
        { type: 'text', text: tx(lang, 'slip_rejected_title'), color: '#ffffff', weight: 'bold', size: 'lg', margin: 'sm', wrap: true },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        { type: 'text', text: tx(lang, 'queue_row', { queue: payload.queueNumber }), size: 'sm', color: '#374151', weight: 'bold' },
        { type: 'text', text: tx(lang, 'amount_row', { amount: formatTHB(payload.amountTHB, lang) }), size: 'sm', color: '#374151' },
        { type: 'separator', margin: 'md' },
        {
          type: 'box',
          layout: 'vertical',
          margin: 'md',
          backgroundColor: '#fff1f2',
          cornerRadius: '8px',
          paddingAll: '10px',
          contents: [
            { type: 'text', text: tx(lang, 'slip_rejected_reason'), size: 'xs', color: '#9f1239', weight: 'bold' },
            { type: 'text', text: payload.reason, size: 'xs', color: '#9f1239', wrap: true, margin: 'sm' },
          ],
        },
        { type: 'text', text: tx(lang, 'slip_rejected_retry'), size: 'xs', color: '#6b7280', margin: 'md', wrap: true },
      ],
    },
  };

  if (payload.uploadUrl) {
    bubble.footer = {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#e11d48',
          action: { type: 'uri', label: tx(lang, 'slip_rejected_upload'), uri: payload.uploadUrl },
        },
      ],
    };
  }

  return {
    type: 'flex',
    altText: tx(lang, 'slip_rejected_alt', { queue: payload.queueNumber }),
    contents: bubble,
  };
}

/** Flex Message ใบเสร็จรับเงิน หลังชำระสำเร็จ */
export function paymentReceiptFlex(payload: {
  shopName: string;
  queueNumber: string;
  service: string;
  branch: string;
  date: string;
  time: string;
  amountTHB: number;
  receiptRef: string;
  paidAt: string;
  /** How the shop received the money ("เงินสด", "โอนเงิน"); set only for payments staff recorded. */
  paidBy?: string | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const paidLabel = whenLabel(payload.paidAt, lang);

  return {
    type: 'flex',
    altText: tx(lang, 'receipt_alt', { amount: formatTHB(payload.amountTHB, lang), queue: payload.queueNumber }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#16a34a',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffff99', size: 'xs' },
          { type: 'text', text: tx(lang, 'receipt_paid_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            justifyContent: 'center',
            contents: [
              { type: 'text', text: '✓', size: 'xxl', color: '#16a34a', weight: 'bold' },
            ],
          },
          { type: 'separator', margin: 'md' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'md',
            spacing: 'sm',
            contents: [
              { type: 'text', text: tx(lang, 'receipt_heading'), weight: 'bold', size: 'md', color: '#111827' },
              { type: 'text', text: tx(lang, 'receipt_no', { ref: payload.receiptRef }), size: 'xs', color: '#6b7280' },
              { type: 'text', text: tx(lang, 'receipt_paid_at', { when: paidLabel }), size: 'xs', color: '#6b7280', margin: 'sm' },
              ...(payload.paidBy ? [{ type: 'text', text: tx(lang, 'receipt_paid_by', { method: payload.paidBy }), size: 'xs', color: '#6b7280' }] : []),
            ],
          },
          { type: 'separator' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'md',
            spacing: 'xs',
            contents: [
              { type: 'text', text: tx(lang, 'queue_row', { queue: payload.queueNumber }), size: 'sm', color: '#374151', weight: 'bold' },
              { type: 'text', text: tx(lang, 'service_row', { service: payload.service }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: tx(lang, 'branch_row', { branch: payload.branch }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: tx(lang, 'receipt_date_row', { date: payload.date, time: payload.time }), size: 'sm', color: '#374151' },
            ],
          },
          { type: 'separator' },
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'md',
            justifyContent: 'space-between',
            contents: [
              { type: 'text', text: tx(lang, 'receipt_total'), weight: 'bold', size: 'md', color: '#111827' },
              { type: 'text', text: tx(lang, 'amount', { amount: formatTHB(payload.amountTHB, lang) }), weight: 'bold', size: 'md', color: '#16a34a' },
            ],
          },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#f0fdf4',
            cornerRadius: '8px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: tx(lang, 'receipt_thanks'), size: 'xs', color: '#15803d', align: 'center' },
            ],
          },
        ],
      },
    },
  };
}
