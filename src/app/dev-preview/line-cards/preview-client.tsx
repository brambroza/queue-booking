'use client';

import { FlexBubbleCanvas } from '@/components/public/landing/flex-bubble-canvas';
import type { FlexNode } from '@/lib/line/flex-canvas';
import type { Lang } from '@/lib/i18n/types';
import { bookingCalledFlex, bookingConfirmFlex, bookingReminderFlex, bookingSelfCancelledFlex } from '@/lib/line/messages';
import { cardDateLabel } from '@/lib/line/messages-date';
import { paymentReceiptFlex, slipReceivedFlex } from '@/lib/line/messages-payment';

/** Fictional shop and queue shown on every card. */
const SHOP = { shopName: 'Baan Suay Salon', branch: 'Sukhumvit', service: 'Haircut', queueNumber: 'A012' };
const DAY = '2026-12-24';

/**
 * Six customer cards (confirm, reminder, called, slip received, receipt,
 * self-cancel) built by the real builders in the given language.
 *
 * @param props.lang - Language of the cards.
 */
export function LineCardsPreview({ lang }: { lang: Lang }) {
  const date = cardDateLabel(DAY, lang);
  const base = { ...SHOP, date, time: '14:30', lang };
  const cards = [
    bookingConfirmFlex({ ...base, bookingId: 'sample' }),
    bookingReminderFlex({ ...base, minutesBefore: 60, bookingId: 'sample' }),
    bookingCalledFlex({ ...SHOP, callCount: 1, lang }),
    slipReceivedFlex({ shopName: SHOP.shopName, queueNumber: SHOP.queueNumber, amountTHB: 350, lang }),
    paymentReceiptFlex({ ...base, amountTHB: 350, receiptRef: 'RCP-A012-20261224', paidAt: lang === 'en' ? '24 Dec 2026, 13:05' : '24 ธ.ค. 2569 13:05' }),
    bookingSelfCancelledFlex({ shopName: SHOP.shopName, queueNumber: SHOP.queueNumber, date, time: '14:30', lang }),
  ];
  return (
    <div id="cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 300px)', gap: 20, padding: 24, background: '#8fa5c4', width: 'fit-content', alignItems: 'start' }}>
      {cards.map((card, index) => (
        <FlexBubbleCanvas key={index} bubble={(card as { contents: FlexNode }).contents} width={300} alt={(card as { altText: string }).altText} />
      ))}
    </div>
  );
}
