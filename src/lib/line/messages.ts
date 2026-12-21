import { reminderLeadLabel } from '@/lib/line/booking-reminder';
import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

export { cardDateLabel } from '@/lib/line/messages-date';

/**
 * Text of one `line.*` key (`src/lib/i18n/dictionaries/line.ts`).
 * @param lang Language of the card; Thai when the caller passes none.
 * @param key Key without the namespace.
 * @param params Values for `{name}` placeholders.
 */
function tx(lang: Lang | undefined, key: string, params?: Record<string, string | number>): string {
  return serverT(lang ?? 'th', `line.${key}`, params);
}

/**
 * Word for the assigned person / place inside a sentence: lower case in
 * English ("Your trainer has changed"), unchanged in Thai.
 * @param label Resource label, already in the card language.
 * @param lang Language of the card.
 */
function inSentence(label: string, lang: Lang | undefined): string {
  return lang === 'en' ? label.toLowerCase() : label;
}

/** Postback `action` value of the one-tap "ยกเลิกคิว" button; parsed by the LINE webhook. */
export const CANCEL_BOOKING_ACTION = 'cancel_booking';

/**
 * Postback payload for the "ยกเลิกคิว" button. Same shape as `ack_change` so
 * the webhook parses both with `URLSearchParams`.
 *
 * @param bookingId - Booking the customer may cancel (ownership is re-checked server side).
 * @param opts.confirm - The customer saw the late-cancel warning (cancellation policy) and accepts getting nothing back.
 */
export function cancelBookingPostbackData(bookingId: string, opts?: { confirm?: boolean }) {
  return `action=${CANCEL_BOOKING_ACTION}&booking_id=${encodeURIComponent(bookingId)}${opts?.confirm ? '&confirm=1' : ''}`;
}

/**
 * Footer button that cancels `bookingId` in one tap (postback, no typing).
 * @param lang Language of the label and of the text shown in the chat; the postback data is the same.
 */
function cancelBookingButton(bookingId: string, queueNumber: string, style: 'primary' | 'secondary' = 'secondary', lang: Lang = 'th'): Record<string, unknown> {
  return {
    type: 'button',
    style,
    ...(style === 'primary' ? { color: '#dc2626' } : {}),
    height: 'sm',
    action: {
      type: 'postback',
      label: tx(lang, 'btn_cancel_queue'),
      data: cancelBookingPostbackData(bookingId),
      displayText: tx(lang, 'cancel_queue_display', { queue: queueNumber }),
    },
  };
}

export function quickReply(items: Array<{ label: string; text: string }>) {
  return {
    items: items.slice(0, 13).map((x) => ({
      type: 'action',
      action: { type: 'message', label: x.label.slice(0, 20), text: x.text },
    })),
  };
}

/**
 * Bot reply listing the open times of a day, with quick replies that book one.
 * @param lang Language of the reply and of the texts the quick replies send.
 */
export function slotMessage(dateLabel: string, slots: string[], lang: Lang = 'th') {
  const times = slots.length ? slots.join(', ') : '-';
  return {
    type: 'text',
    text: tx(lang, 'slots_text', { times, date: dateLabel }),
    quickReply: quickReply([
      ...slots.slice(0, 4).map((s) => ({ label: s, text: tx(lang, 'say_book_slot', { date: dateLabel, time: s }) })),
      { label: tx(lang, 'slots_tomorrow'), text: tx(lang, 'say_slots_tomorrow') },
    ]),
  };
}

/**
 * Bot reply when the message matched nothing: a short menu.
 * @param lang Language of the reply and of the texts the quick replies send.
 */
export function fallbackMessage(lang: Lang = 'th') {
  return {
    type: 'text',
    text: tx(lang, 'fallback_text'),
    quickReply: quickReply([
      { label: tx(lang, 'fallback_slots'), text: tx(lang, 'say_slots_today') },
      { label: tx(lang, 'fallback_book'), text: tx(lang, 'say_book_queue') },
      { label: tx(lang, 'fallback_check'), text: tx(lang, 'say_check_queue') },
      { label: tx(lang, 'btn_contact_staff'), text: tx(lang, 'say_contact_staff') },
    ]),
  };
}

/**
 * Plain-text booking confirmation (bot reply).
 * @param payload.lang Language of the text; Thai when omitted.
 */
export function bookingConfirmMessage(payload: {
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  assignedTo?: string | null;
  assignedLabel?: string | null;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const assignedLine = payload.assignedTo ? `\n${payload.assignedLabel || tx(lang, 'provider')}: ${payload.assignedTo}` : '';
  return {
    type: 'text',
    text: `${tx(lang, 'text_booked')}\n${tx(lang, 'row_queue', { v: payload.queueNumber })}\n${tx(lang, 'row_branch', { v: payload.branch })}\n${tx(lang, 'row_service', { v: payload.service })}${assignedLine}\n${tx(lang, 'row_date', { v: payload.date })}\n${tx(lang, 'row_time', { v: payload.time })}\n\n${tx(lang, 'arrive_early_polite')}`,
  };
}

/** Customer-facing wording of a booking status in the "เช็คคิวของฉัน" reply. */
const MY_BOOKING_STATUS_KEY: Record<string, string> = {
  pending: 'status_pending',
  pending_approval: 'status_pending',
  confirmed: 'status_confirmed',
  checked_in: 'status_checked_in',
  waiting: 'status_waiting',
  called: 'status_called',
  serving: 'status_serving',
};

/**
 * Reply to "เช็คคิวของฉัน": the queue, its real status and — when the order
 * still owes money — the amount, deadline and a quick-reply button that opens
 * the LIFF payment panel (QR + slip upload). Before this the bot always said
 * "จองคิวสำเร็จค่ะ" even for a queue still waiting for payment, and gave no way
 * to pay (vspin, 2026-11-07).
 *
 * @param payload.payment - What the order owes; `payQueue` is the queue that carries the invoice.
 * @param payload.lang - Language of the reply; Thai when omitted.
 */
export function myBookingStatusMessage(payload: {
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  status: string;
  assignedTo?: string | null;
  payment?: {
    state: 'owed' | 'in_review' | 'paid';
    amountTHB: number;
    payQueue: string;
    expiresLabel?: string | null;
    /** LIFF link to the payment panel; without it no button is shown. */
    payUrl?: string | null;
    /** True for a bank transfer (button says "อัปโหลดสลิป"). */
    slip?: boolean;
  } | null;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const owed = payload.payment?.state === 'owed';
  const statusKey = MY_BOOKING_STATUS_KEY[payload.status];
  const statusLabel = owed ? tx(lang, 'status_awaiting_payment') : (statusKey ? tx(lang, statusKey) : payload.status);
  const lines = [
    tx(lang, 'my_queue_title'),
    tx(lang, 'row_queue', { v: payload.queueNumber }),
    tx(lang, 'row_status', { v: statusLabel }),
    tx(lang, 'row_branch', { v: payload.branch }),
    tx(lang, 'row_service', { v: payload.service }),
    ...(payload.assignedTo ? [tx(lang, 'row_provider_any', { v: payload.assignedTo })] : []),
    tx(lang, 'row_date', { v: payload.date }),
    tx(lang, 'row_time', { v: payload.time }),
  ];
  const p = payload.payment;
  if (p) {
    const amount = p.amountTHB.toLocaleString(lang === 'en' ? 'en-US' : 'th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const via = p.payQueue !== payload.queueNumber ? ` ${tx(lang, 'pay_via', { queue: p.payQueue })}` : '';
    if (p.state === 'owed') {
      lines.push('', tx(lang, 'pay_owed', { amount, via }));
      if (p.expiresLabel) lines.push(tx(lang, 'pay_within', { when: p.expiresLabel }));
      lines.push(p.payUrl
        ? tx(lang, p.slip ? 'pay_hint_slip' : 'pay_hint_pay')
        : tx(lang, 'pay_hint_qr'));
    } else if (p.state === 'in_review') {
      lines.push('', tx(lang, 'pay_in_review', { amount, via }));
    } else {
      lines.push('', tx(lang, 'pay_paid', { amount, via }));
    }
  } else if (payload.status === 'confirmed') {
    lines.push('', tx(lang, 'arrive_early_polite'));
  }

  const message: Record<string, unknown> = { type: 'text', text: lines.join('\n') };
  if (owed && p?.payUrl) {
    message.quickReply = {
      items: [{ type: 'action', action: { type: 'uri', label: tx(lang, p.slip ? 'btn_upload_slip' : 'btn_pay'), uri: p.payUrl } }],
    };
  }
  return message;
}

/**
 * Card sent when a queue is booked (also the base of the approved card).
 * @param payload.lang Language of the card; Thai when omitted. Shop-entered names are shown as they are.
 */
export function bookingConfirmFlex(payload: {
  shopName: string;
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  /** Trainer / stylist / table assigned to this booking, when the shop uses resources. */
  assignedTo?: string | null;
  /** Thai label matching the resource type, e.g. "เทรนเนอร์". */
  assignedLabel?: string | null;
  liffUrl?: string;
  /** True when the service needs shop approval: header + note say "รอร้านยืนยัน" instead of "สำเร็จ". */
  pendingApproval?: boolean;
  /** When set, "ยกเลิกคิว" is a one-tap postback; otherwise it falls back to the legacy text message. */
  bookingId?: string;
  /** True when the queue is held until paid (payment hold): says "รอชำระเงิน" and that it lapses. Wins over `pendingApproval`. */
  awaitingPayment?: boolean;
  /** Cancellation policy line (`cancelPolicyNotice`), shown under the note; omitted when the shop has no policy. */
  cancelNotice?: string | null;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const title = tx(lang, payload.awaitingPayment ? 'confirm_title_awaiting_payment' : payload.pendingApproval ? 'confirm_title_request' : 'confirm_title_booked');
  const headerColor = payload.awaitingPayment || payload.pendingApproval ? '#d97706' : '#12a862';
  const note = tx(lang, payload.awaitingPayment
    ? 'confirm_note_awaiting_payment'
    : payload.pendingApproval
      ? 'confirm_note_request'
      : 'confirm_note_arrive_early');
  const footerButtons: Array<Record<string, unknown>> = [
    {
      type: 'button',
      style: 'secondary',
      height: 'sm',
      action: { type: 'message', label: tx(lang, 'btn_my_queue'), text: tx(lang, 'say_check_queue') },
    },
    payload.bookingId
      ? cancelBookingButton(payload.bookingId, payload.queueNumber, 'secondary', lang)
      : {
          type: 'button',
          style: 'secondary',
          height: 'sm',
          action: { type: 'message', label: tx(lang, 'btn_cancel_queue'), text: tx(lang, 'say_cancel_queue') },
        },
  ];

  return {
    type: 'flex',
    altText: tx(lang, 'confirm_alt', { title, queue: payload.queueNumber }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: headerColor,
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: title, color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'md',
            spacing: 'sm',
            contents: [
              { type: 'text', text: tx(lang, 'row_branch', { v: payload.branch }), size: 'sm', color: '#374151', wrap: true },
              { type: 'text', text: tx(lang, 'row_service', { v: payload.service }), size: 'sm', color: '#374151', wrap: true },
              ...(payload.assignedTo
                ? [{
                    type: 'text',
                    text: `${payload.assignedLabel || tx(lang, 'provider')}: ${payload.assignedTo}`,
                    size: 'sm',
                    color: '#374151',
                    wrap: true,
                  }]
                : []),
              { type: 'text', text: tx(lang, 'row_date', { v: payload.date }), size: 'sm', color: '#374151' },
              { type: 'text', text: tx(lang, 'row_time', { v: payload.time }), size: 'sm', color: '#374151' },
            ],
          },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#f3f4f6',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: note, size: 'xs', color: '#4b5563', wrap: true },
              ...(payload.cancelNotice
                ? [{ type: 'text', text: tx(lang, 'cancel_notice', { v: payload.cancelNotice }), size: 'xs', color: '#4b5563', wrap: true, margin: 'sm' }]
                : []),
            ],
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: footerButtons,
      },
    },
  };
}

/**
 * Flex pushed when staff approve a booking that was waiting for approval
 * (`pending_approval` → `confirmed`). Same shape as the confirmation so the
 * customer sees one familiar card.
 */
export function bookingApprovedFlex(payload: {
  shopName: string;
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  assignedTo?: string | null;
  assignedLabel?: string | null;
  liffUrl?: string;
  bookingId?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const flex = bookingConfirmFlex(payload);
  const header = flex.contents.header.contents[1] as { text: string };
  header.text = tx(lang, 'approved_title');
  flex.altText = tx(lang, 'approved_alt', { queue: payload.queueNumber, date: payload.date, time: payload.time });
  return flex;
}

/**
 * Flex pushed when staff press "เรียกคิว": it is the customer's turn now.
 * `callCount` > 1 marks a repeat call so the customer knows the shop is waiting.
 */
export function bookingCalledFlex(payload: {
  shopName: string;
  queueNumber: string;
  branch: string;
  service: string;
  /** Person / room / table to go to, when assigned. */
  assignedTo?: string | null;
  assignedLabel?: string | null;
  callCount: number;
  liffUrl?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const repeat = payload.callCount > 1;
  const title = repeat ? tx(lang, 'called_title_repeat', { n: payload.callCount }) : tx(lang, 'called_title');
  const bodyRows: Array<Record<string, unknown>> = [
    { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'xxl', color: '#111827' },
    { type: 'text', text: `${payload.service} · ${payload.branch}`, size: 'sm', color: '#374151', wrap: true },
  ];
  if (payload.assignedTo) {
    bodyRows.push({
      type: 'text',
      text: tx(lang, 'called_go_to', { label: inSentence(payload.assignedLabel || tx(lang, 'provider'), lang), v: payload.assignedTo }),
      size: 'md',
      weight: 'bold',
      color: '#111827',
      wrap: true,
      margin: 'md',
    });
  }

  const footerButtons: Array<Record<string, unknown>> = [];
  if (payload.liffUrl) {
    footerButtons.push({
      type: 'button',
      style: 'secondary',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'btn_my_queue'), uri: payload.liffUrl },
    });
  }
  footerButtons.push({
    type: 'button',
    style: 'secondary',
    height: 'sm',
    action: { type: 'message', label: tx(lang, 'btn_contact_staff'), text: tx(lang, 'say_contact_staff') },
  });

  return {
    type: 'flex',
    altText: tx(lang, 'confirm_alt', { title, queue: payload.queueNumber }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: repeat ? '#d97706' : '#2563eb',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: title, color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          ...bodyRows,
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: repeat ? '#fef3c7' : '#dbeafe',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              {
                type: 'text',
                text: tx(lang, repeat ? 'called_note_repeat' : 'called_note'),
                size: 'xs',
                color: repeat ? '#92400e' : '#1e3a8a',
                wrap: true,
              },
            ],
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Bot reply with a quick-reply link to the LIFF booking page.
 * @param lang Language of the reply.
 */
export function liffEntryMessage(url: string, lang: Lang = 'th') {
  return {
    type: 'text',
    text: tx(lang, 'liff_entry_text'),
    quickReply: {
      items: [
        {
          type: 'action',
          action: {
            type: 'uri',
            label: tx(lang, 'liff_entry_btn'),
            uri: url,
          },
        },
      ],
    },
  };
}

/**
 * Flex pushed when the shop moves a booking to another slot and/or hands it to
 * another person (trainer, stylist). "รับทราบ" is a postback so the tap needs no
 * typing; cancelling goes through LIFF where the existing confirm step lives.
 */
export function bookingChangedFlex(payload: {
  shopName: string;
  queueNumber: string;
  bookingId: string;
  branch: string;
  service: string;
  prevDate: string;
  prevTime: string;
  newDate: string;
  newTime: string;
  /** True when only the assigned person changed, not the slot. */
  reassignedOnly?: boolean;
  prevAssignedTo?: string | null;
  assignedTo?: string | null;
  assignedLabel?: string | null;
  liffUrl?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const label = payload.assignedLabel || tx(lang, 'provider');
  const title = payload.reassignedOnly ? tx(lang, 'changed_title_reassigned', { label: inSentence(label, lang) }) : tx(lang, 'changed_title_moved');
  const slotChanged = payload.prevDate !== payload.newDate || payload.prevTime !== payload.newTime;
  const assignedChanged = (payload.prevAssignedTo ?? null) !== (payload.assignedTo ?? null);

  const changeRows: Array<Record<string, unknown>> = [];
  if (slotChanged) {
    changeRows.push(
      { type: 'text', text: tx(lang, 'changed_prev', { date: payload.prevDate, time: payload.prevTime }), size: 'sm', color: '#9ca3af', wrap: true },
      { type: 'text', text: tx(lang, 'changed_new', { date: payload.newDate, time: payload.newTime }), size: 'md', weight: 'bold', color: '#111827', wrap: true },
    );
  }
  if (assignedChanged) {
    changeRows.push(
      { type: 'text', text: tx(lang, 'changed_prev_assigned', { label: inSentence(label, lang), v: payload.prevAssignedTo ?? tx(lang, 'not_specified') }), size: 'sm', color: '#9ca3af', wrap: true, margin: slotChanged ? 'md' : 'none' },
      { type: 'text', text: tx(lang, 'changed_new_assigned', { label: inSentence(label, lang), v: payload.assignedTo ?? tx(lang, 'not_specified') }), size: 'md', weight: 'bold', color: '#111827', wrap: true },
    );
  }

  const footerButtons: Array<Record<string, unknown>> = [
    {
      type: 'button',
      style: 'primary',
      color: '#12a862',
      height: 'sm',
      action: {
        type: 'postback',
        label: tx(lang, 'changed_ack'),
        data: `action=ack_change&booking_id=${encodeURIComponent(payload.bookingId)}`,
        displayText: tx(lang, 'changed_ack_display', { queue: payload.queueNumber }),
      },
    },
  ];
  if (payload.liffUrl) {
    footerButtons.push({
      type: 'button',
      style: 'secondary',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'changed_cannot'), uri: payload.liffUrl },
    });
  }

  return {
    type: 'flex',
    altText: tx(lang, 'changed_alt', { title, queue: payload.queueNumber, date: payload.newDate, time: payload.newTime }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#d97706',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: title, color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
          { type: 'text', text: `${payload.service} · ${payload.branch}`, size: 'sm', color: '#374151', wrap: true },
          { type: 'separator', margin: 'md' },
          { type: 'box', layout: 'vertical', margin: 'md', spacing: 'xs', contents: changeRows },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#fef3c7',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: tx(lang, 'changed_note'), size: 'xs', color: '#92400e', wrap: true },
            ],
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Flex pushed by the booking-reminders cron shortly before the booking starts.
 * Nothing to acknowledge; "ยกเลิกคิว" cancels in one tap when `bookingId` is given.
 */
export function bookingReminderFlex(payload: {
  shopName: string;
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  assignedTo?: string | null;
  /** Shop's configured lead time, used for the "อีก X" line. */
  minutesBefore: number;
  liffUrl?: string;
  /** When set, adds the one-tap "ยกเลิกคิว" postback button. */
  bookingId?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const lead = reminderLeadLabel(payload.minutesBefore, lang ?? 'th');
  const bodyRows: Array<Record<string, unknown>> = [
    { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
    { type: 'text', text: `${payload.service} · ${payload.branch}`, size: 'sm', color: '#374151', wrap: true },
    { type: 'text', text: `${payload.date} ${payload.time}`, size: 'md', weight: 'bold', color: '#111827' },
  ];
  if (payload.assignedTo) {
    bodyRows.push({ type: 'text', text: tx(lang, 'row_provider', { v: payload.assignedTo }), size: 'sm', color: '#374151', wrap: true });
  }

  const footerButtons: Array<Record<string, unknown>> = [];
  if (payload.liffUrl) {
    footerButtons.push({
      type: 'button',
      style: 'primary',
      color: '#12a862',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'btn_my_queue'), uri: payload.liffUrl },
    });
  }
  if (payload.bookingId) {
    footerButtons.push(cancelBookingButton(payload.bookingId, payload.queueNumber, 'secondary', lang));
  }
  footerButtons.push({
    type: 'button',
    style: 'secondary',
    height: 'sm',
    action: { type: 'message', label: tx(lang, 'btn_contact_staff'), text: tx(lang, 'say_contact_staff') },
  });

  return {
    type: 'flex',
    altText: tx(lang, 'reminder_alt', { queue: payload.queueNumber, lead, date: payload.date, time: payload.time }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#12a862',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: tx(lang, 'reminder_title', { lead }), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          ...bodyRows,
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#dcfce7',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: tx(lang, 'reminder_note'), size: 'xs', color: '#166534', wrap: true },
            ],
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Flex pushed when staff cancel a booking from the portal.
 */
export function bookingCancelledFlex(payload: {
  shopName: string;
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  liffUrl?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const footerButtons: Array<Record<string, unknown>> = [];
  if (payload.liffUrl) {
    footerButtons.push({
      type: 'button',
      style: 'primary',
      color: '#12a862',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'btn_book_again'), uri: payload.liffUrl },
    });
  }
  footerButtons.push({
    type: 'button',
    style: 'secondary',
    height: 'sm',
    action: { type: 'message', label: tx(lang, 'btn_contact_staff'), text: tx(lang, 'say_contact_staff') },
  });

  return {
    type: 'flex',
    altText: tx(lang, 'shop_cancelled_alt', { queue: payload.queueNumber, date: payload.date, time: payload.time }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#dc2626',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: tx(lang, 'shop_cancelled_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
          { type: 'text', text: `${payload.service} · ${payload.branch}`, size: 'sm', color: '#374151', wrap: true },
          { type: 'text', text: `${payload.date} ${payload.time}`, size: 'sm', color: '#374151' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#fee2e2',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: tx(lang, 'shop_cancelled_note'), size: 'xs', color: '#991b1b', wrap: true },
            ],
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Reply when the customer types "ยกเลิก…" (or taps a legacy message-type
 * "ยกเลิกคิว" button). Text carries no booking id, so the bot shows the soonest
 * cancellable booking and asks for one more tap — the postback then cancels.
 */
export function bookingCancelPromptFlex(payload: {
  shopName: string;
  bookingId: string;
  queueNumber: string;
  branch: string;
  service: string;
  date: string;
  time: string;
  liffUrl?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const footerButtons: Array<Record<string, unknown>> = [cancelBookingButton(payload.bookingId, payload.queueNumber, 'primary', lang)];
  if (payload.liffUrl) {
    footerButtons.push({
      type: 'button',
      style: 'secondary',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'btn_my_queue'), uri: payload.liffUrl },
    });
  }

  return {
    type: 'flex',
    altText: tx(lang, 'cancel_prompt_alt', { queue: payload.queueNumber, date: payload.date, time: payload.time }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#d97706',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: tx(lang, 'cancel_prompt_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
          { type: 'text', text: `${payload.service} · ${payload.branch}`, size: 'sm', color: '#374151', wrap: true },
          { type: 'text', text: `${payload.date} ${payload.time}`, size: 'md', weight: 'bold', color: '#111827' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#fef3c7',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: tx(lang, 'cancel_prompt_note'), size: 'xs', color: '#92400e', wrap: true },
            ],
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Reply after the customer cancelled their own booking from LINE. Distinct
 * from `bookingCancelledFlex`, which says the *shop* cancelled.
 */
export function bookingSelfCancelledFlex(payload: {
  shopName: string;
  queueNumber: string;
  date: string;
  time: string;
  liffUrl?: string;
  /** What the cancel gave back under the shop's cancellation policy, e.g. "ได้เครดิต 500 บาท ใช้จองครั้งถัดไปได้". */
  outcomeText?: string | null;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const footerButtons: Array<Record<string, unknown>> = [];
  if (payload.liffUrl) {
    footerButtons.push({
      type: 'button',
      style: 'primary',
      color: '#12a862',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'btn_book_again'), uri: payload.liffUrl },
    });
  }
  footerButtons.push({
    type: 'button',
    style: 'secondary',
    height: 'sm',
    action: { type: 'message', label: tx(lang, 'btn_contact_staff'), text: tx(lang, 'say_contact_staff') },
  });

  return {
    type: 'flex',
    altText: tx(lang, 'self_cancelled_alt', { queue: payload.queueNumber, date: payload.date, time: payload.time }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#6b7280',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: tx(lang, 'self_cancelled_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
          { type: 'text', text: `${payload.date} ${payload.time}`, size: 'md', color: '#374151' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#f3f4f6',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: tx(lang, 'self_cancelled_note', { queue: payload.queueNumber, date: payload.date, time: payload.time }), size: 'xs', color: '#4b5563', wrap: true },
              ...(payload.outcomeText
                ? [{ type: 'text', text: payload.outcomeText, size: 'xs', color: '#111827', weight: 'bold', wrap: true, margin: 'sm' }]
                : []),
            ],
          },
        ],
      },
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footerButtons },
    },
  };
}

/**
 * Flex pushed when the payment deadline passed and the system released the
 * queue (`/api/cron/payment-expiry`). Same card as the self-cancel reply, with
 * the reason spelled out so the customer does not think the shop cancelled.
 */
export function bookingPaymentExpiredFlex(payload: {
  shopName: string;
  queueNumber: string;
  date: string;
  time: string;
  liffUrl?: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  const flex = bookingSelfCancelledFlex(payload);
  const header = flex.contents.header.contents[1] as { text: string; wrap?: boolean };
  header.text = tx(lang, 'expired_title');
  // Longer than the self-cancel title: wrap instead of LINE's ellipsis.
  header.wrap = true;
  const noteBox = flex.contents.body.contents[2] as unknown as { contents: Array<{ text: string }> };
  noteBox.contents[0].text = tx(lang, 'expired_note', { queue: payload.queueNumber, date: payload.date, time: payload.time });
  flex.altText = tx(lang, 'expired_alt', { queue: payload.queueNumber });
  return flex;
}

/**
 * Reply to a late "ยกเลิกคิว" tap under the shop's cancellation policy: the
 * queue is NOT cancelled yet. The card says what is lost and carries one
 * button that cancels for real (postback with `confirm=1`).
 *
 * @param payload.warning - From `cancelLateMessage`.
 */
export function bookingCancelLateFlex(payload: {
  shopName: string;
  queueNumber: string;
  date: string;
  time: string;
  bookingId: string;
  warning: string;
  /** Button label: what the customer gives up. */
  confirmLabel: string;
  lang?: Lang;
}) {
  const lang = payload.lang;
  return {
    type: 'flex',
    altText: tx(lang, 'late_alt', { queue: payload.queueNumber, warning: payload.warning }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#d97706',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: tx(lang, 'late_title'), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'queue_no', { queue: payload.queueNumber }), weight: 'bold', size: 'lg', color: '#111827' },
          { type: 'text', text: `${payload.date} ${payload.time}`, size: 'md', color: '#374151' },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            backgroundColor: '#fef3c7',
            cornerRadius: '10px',
            paddingAll: '10px',
            contents: [
              { type: 'text', text: payload.warning, size: 'xs', color: '#92400e', wrap: true },
              { type: 'text', text: tx(lang, 'late_note'), size: 'xs', color: '#92400e', wrap: true, margin: 'sm' },
            ],
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#dc2626',
            height: 'sm',
            action: {
              type: 'postback',
              label: payload.confirmLabel.slice(0, 20),
              data: cancelBookingPostbackData(payload.bookingId, { confirm: true }),
              displayText: tx(lang, 'late_confirm_display', { queue: payload.queueNumber }),
            },
          },
        ],
      },
    },
  };
}
