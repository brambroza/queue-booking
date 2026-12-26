import { describe, expect, it } from 'vitest';
import { describePriceItem, priceCardFlex, priceRangeText, weekdaysLabel } from './messages-price';
import { buildPriceCardModel, type PriceCardInput } from './price-card';

const base: PriceCardInput = { services: [], resources: [], pricing: {}, showDuration: true, showPriceBands: true, showConsecutiveDiscount: true };
const bookingUrl = 'https://liff.line.me/1234567890-abcdefgh?shop_key=SHOP-ABC123&tab=booking';

const vspin: PriceCardInput = {
  ...base,
  services: [{ id: 'court', name: 'จองคอร์ท', durationMinutes: 60, price: 0, imageUrl: null, flexible: false }],
  resources: [
    { id: 'a', name: 'A', zone: 'Left Court', description: null, imageUrl: 'https://x.supabase.co/storage/v1/object/public/shop-assets/s/resources/a.jpg', unitPrice: 500, serviceIds: ['court'] },
    { id: 'c', name: 'C', zone: null, description: null, imageUrl: null, unitPrice: 390, serviceIds: ['court'] },
  ],
};

type Bubble = { type: string; size: string; hero?: { url: string }; header?: unknown; body: { contents: Array<{ text?: string; contents?: Array<{ text?: string }> }> }; footer?: { contents: Array<{ action: { type: string; uri?: string; label: string } }> } };
const texts = (b: Bubble) => b.body.contents.flatMap((c) => (c.contents ? c.contents.map((x) => x.text) : [c.text])).filter(Boolean) as string[];

describe('priceCardFlex: card message layout', () => {
  const flex = priceCardFlex(buildPriceCardModel(vspin), { shopName: 'vspin', bookingUrl });
  const bubbles = (flex.contents as { contents: Bubble[] }).contents;

  it('is a carousel with one card per court', () => {
    expect((flex.contents as { type: string }).type).toBe('carousel');
    expect(bubbles).toHaveLength(2);
    expect(flex.altText).toBe('ราคา · vspin');
  });

  it('shows the photo when there is one, a shop header otherwise', () => {
    expect(bubbles[0].hero?.url).toContain('/shop-assets/');
    expect(bubbles[0].header).toBeUndefined();
    expect(bubbles[1].hero).toBeUndefined();
    expect(bubbles[1].header).toBeDefined();
  });

  it('prints the name, the price and what it buys', () => {
    expect(texts(bubbles[0])).toEqual(['A', 'Left Court', '500 บาท', 'ต่อรอบ (60 นาที)']);
    expect(texts(bubbles[1])).toEqual(['C', '390 บาท', 'ต่อรอบ (60 นาที)']);
  });

  it('has one booking button that opens LIFF', () => {
    for (const b of bubbles) {
      expect(b.footer?.contents).toHaveLength(1);
      expect(b.footer?.contents[0].action).toMatchObject({ type: 'uri', uri: bookingUrl, label: 'จองคิว' });
    }
  });

  it('a single card is a plain bubble, and no link means no button', () => {
    const one = priceCardFlex(buildPriceCardModel({ ...base, services: [{ id: 'a', name: 'ตัดผม', durationMinutes: 30, price: 250, imageUrl: null, flexible: false }] }), { shopName: 'ร้าน' });
    expect((one.contents as Bubble).type).toBe('bubble');
    expect((one.contents as Bubble).footer).toBeUndefined();
    expect(texts(one.contents as Bubble)).toEqual(['ตัดผม', '250 บาท', '30 นาที']);
  });
});

describe('time ranges and languages', () => {
  const input: PriceCardInput = {
    ...base,
    services: [{ id: 'court', name: 'เช่าสนาม', durationMinutes: 60, price: 450, imageUrl: null, flexible: true }],
    pricing: {
      court: {
        rules: [1, 2, 3, 4, 5].map((d) => ({ resource_id: null, branch_id: null, weekday: d, time_from: '08:00:00', time_to: '17:00:00', price: 400 })),
        discount: { type: 'amount', value: 50 },
      },
    },
  };

  it('Thai card lists the ranges and the discount', () => {
    const b = priceCardFlex(buildPriceCardModel(input), { shopName: 'สนาม' }).contents as Bubble;
    expect(texts(b)).toEqual(['เช่าสนาม', 'ต่อรอบ (60 นาที)', 'จ–ศ 08:00–17:00', '400 บาท', 'เวลาอื่น', '450 บาท', 'จองรอบต่อเนื่อง ลด 50 บาท']);
  });

  it('English card has no Thai outside the names the shop typed, and never says deposit', () => {
    const flex = priceCardFlex(buildPriceCardModel(input), { shopName: 'Court', bookingUrl, lang: 'en' });
    const json = JSON.stringify(flex).replace('เช่าสนาม', '');
    expect(json).not.toMatch(/[฀-๿]/);
    expect(json.toLowerCase()).not.toContain('deposit');
    expect(texts(flex.contents as Bubble)).toContain('Mon–Fri 08:00–17:00');
    expect(texts(flex.contents as Bubble)).toContain('THB 400');
  });

  it('labels days and ranges', () => {
    expect(weekdaysLabel([1, 2, 3, 4, 5], 'th')).toBe('จ–ศ');
    expect(weekdaysLabel([6, 0], 'th')).toBe('ส–อา');
    expect(weekdaysLabel([1, 3, 5], 'th')).toBe('จ, พ, ศ');
    expect(weekdaysLabel(null, 'th')).toBe('ทุกวัน');
    expect(weekdaysLabel([2], 'en')).toBe('Tue');
    expect(priceRangeText(390, 500, 'th')).toBe('390–500 บาท');
    expect(priceRangeText(1500, 1500, 'en')).toBe('THB 1,500');
  });

  it('the portal preview reads the same texts as the card', () => {
    const view = describePriceItem(buildPriceCardModel(input).cards[0], 'th');
    expect(view).toEqual({ single: null, unit: 'ต่อรอบ (60 นาที)', rows: [{ label: 'จ–ศ 08:00–17:00', price: '400 บาท' }, { label: 'เวลาอื่น', price: '450 บาท' }], discount: 'จองรอบต่อเนื่อง ลด 50 บาท' });
  });
});

describe('LINE size limits', () => {
  const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');
  const longName = 'ก'.repeat(80);
  const rules = Array.from({ length: 10 }, (_, i) => ({ resource_id: null, branch_id: null, weekday: i % 7, time_from: `${String(8 + i).padStart(2, '0')}:00`, time_to: `${String(9 + i).padStart(2, '0')}:00`, price: 100 + i }));

  it('12 full cards stay under 30 KB a bubble and 50 KB a carousel', () => {
    const services = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: longName, durationMinutes: 60, price: 500, imageUrl: `https://x.supabase.co/storage/v1/object/public/shop-assets/shop/services/${'a'.repeat(60)}${i}.jpg`, flexible: true }));
    const pricing = Object.fromEntries(services.map((s) => [s.id, { rules, discount: { type: 'percent' as const, value: 10 } }]));
    const flex = priceCardFlex(buildPriceCardModel({ ...base, services, pricing }), { shopName: longName, bookingUrl });
    const carousel = flex.contents as { type: string; contents: unknown[] };
    expect(carousel.contents).toHaveLength(12);
    for (const b of carousel.contents) expect(size(b)).toBeLessThan(30_000);
    expect(size(carousel)).toBeLessThan(50_000);
  });

  it('the list layout drops bubbles that would pass 50 KB and counts them in the note', () => {
    const services = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, name: longName, durationMinutes: 60, price: 500, imageUrl: null, flexible: false }));
    const pricing = Object.fromEntries(services.map((s) => [s.id, { rules, discount: { type: 'amount' as const, value: 50 } }]));
    const model = buildPriceCardModel({ ...base, services, pricing });
    expect(model.layout).toBe('list');
    const flex = priceCardFlex(model, { shopName: longName, bookingUrl });
    const carousel = flex.contents as { contents: unknown[] };
    expect(carousel.contents.length).toBeGreaterThan(1);
    expect(carousel.contents.length).toBeLessThan(5);
    for (const b of carousel.contents) expect(size(b)).toBeLessThan(30_000);
    expect(size(carousel)).toBeLessThan(50_000);
    const shown = carousel.contents.length * 6;
    expect(JSON.stringify(flex)).toContain(`และอีก ${40 - shown} รายการ`);
  });

  it('an ordinary list of 30 short services keeps all five bubbles', () => {
    const services = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, name: `บริการ ${i}`, durationMinutes: 60, price: 100 + i, imageUrl: null, flexible: false }));
    const flex = priceCardFlex(buildPriceCardModel({ ...base, services }), { shopName: 'ร้าน', bookingUrl });
    expect((flex.contents as { contents: unknown[] }).contents).toHaveLength(5);
    expect(JSON.stringify(flex)).not.toContain('และอีก');
  });
});
