import { describe, expect, it } from 'vitest';
import {
  MAX_PRICE_CARDS,
  PRICE_CARD_POSTBACK,
  bandLines,
  buildPriceCardModel,
  isPriceCardEmpty,
  rulesCoverWholeWeek,
  type PriceCardInput,
} from './price-card';
import type { PriceRule } from '@/lib/pricing/quote';

const base: PriceCardInput = { services: [], resources: [], pricing: {}, showDuration: true, showPriceBands: true, showConsecutiveDiscount: true };
const svc = (id: string, price: number, extra: Partial<PriceCardInput['services'][number]> = {}) => ({ id, name: `บริการ ${id}`, durationMinutes: 60, price, imageUrl: null, flexible: false, ...extra });
const res = (id: string, unitPrice: number, serviceIds: string[] | null = null, extra: Partial<PriceCardInput['resources'][number]> = {}) => ({ id, name: id, zone: null, description: null, imageUrl: null, unitPrice, serviceIds, ...extra });
const rule = (from: string, to: string, price: number, extra: Partial<PriceRule> = {}): PriceRule => ({ resource_id: null, branch_id: null, weekday: null, time_from: from, time_to: to, price, ...extra });

describe('buildPriceCardModel: card layout', () => {
  it('gives one card per service when the price is on the service', () => {
    const model = buildPriceCardModel({ ...base, services: [svc('a', 250), svc('b', 300)] });
    expect(model.layout).toBe('cards');
    expect(model.cards.map((c) => [c.kind, c.lines[0].priceMin])).toEqual([['service', 250], ['service', 300]]);
    expect(model.cards[0].perRound).toBe(false);
    expect(model.cards[0].durationMinutes).toBe(60);
  });

  it('vspin: service price 0 and three priced courts give three cards with the real price', () => {
    const model = buildPriceCardModel({
      ...base,
      services: [svc('court', 0, { name: 'จองคอร์ท' })],
      resources: [
        res('A', 500, ['court'], { zone: 'Left Court (5.6*11)' }),
        res('C', 390, ['court'], { zone: 'ห้องprivate (4.4*8)', description: 'แนะนำสำหรับเด็ก' }),
        res('b', 500, ['court']),
      ],
    });
    expect(model.cards).toHaveLength(3);
    expect(model.cards.map((c) => [c.title, c.lines[0].priceMin, c.lines[0].priceMax])).toEqual([['A', 500, 500], ['C', 390, 390], ['b', 500, 500]]);
    expect(model.cards.every((c) => c.kind === 'resource' && c.perRound)).toBe(true);
    expect(model.cards[1].subtitle).toBe('ห้องprivate (4.4*8) · แนะนำสำหรับเด็ก');
    // One service only: its name is not repeated on every card.
    expect(model.cards[0].serviceName).toBeNull();
  });

  it('a resource that serves several services gets one card', () => {
    const model = buildPriceCardModel({ ...base, services: [svc('a', 0), svc('b', 0)], resources: [res('room', 400, null)] });
    expect(model.cards).toHaveLength(1);
    expect(model.cards[0].serviceName).toBe('บริการ a');
  });

  it('leaves out a service with no price at all', () => {
    const model = buildPriceCardModel({ ...base, services: [svc('a', 0), svc('b', 200)] });
    expect(model.cards.map((c) => c.title)).toEqual(['บริการ b']);
    expect(isPriceCardEmpty(buildPriceCardModel({ ...base, services: [svc('a', 0)] }))).toBe(true);
    expect(isPriceCardEmpty(buildPriceCardModel(base))).toBe(true);
  });

  it('hides the duration when the shop hides it', () => {
    expect(buildPriceCardModel({ ...base, showDuration: false, services: [svc('a', 100)] }).cards[0].durationMinutes).toBeNull();
  });

  it('pricing {} (below Professional) keeps the plain price', () => {
    const model = buildPriceCardModel({ ...base, services: [svc('a', 100)], pricing: {} });
    expect(model.cards[0].lines).toEqual([{ kind: 'flat', weekdays: null, timeFrom: null, timeTo: null, priceMin: 100, priceMax: 100 }]);
  });
});

describe('time-range prices', () => {
  const weekdayRules = [1, 2, 3, 4, 5].flatMap((d) => [rule('08:00', '17:00', 400, { weekday: d }), rule('17:00', '00:00', 500, { weekday: d })]);
  const weekendRules = [6, 0].map((d) => rule('08:00', '00:00', 550, { weekday: d }));

  it('groups the same time and price across days, Monday first, and shows 24:00', () => {
    const lines = bandLines([...weekendRules, ...weekdayRules]);
    expect(lines.map((l) => [l.weekdays, l.timeFrom, l.timeTo, l.priceMin])).toEqual([
      [[1, 2, 3, 4, 5], '08:00', '17:00', 400],
      [[1, 2, 3, 4, 5], '17:00', '24:00', 500],
      [[6, 0], '08:00', '24:00', 550],
    ]);
  });

  it('adds "other times" at the base price when the rules leave gaps', () => {
    const model = buildPriceCardModel({
      ...base,
      services: [svc('court', 0)],
      resources: [res('A', 450, ['court'])],
      pricing: { court: { rules: weekdayRules, discount: { type: 'amount', value: 50 } } },
    });
    const card = model.cards[0];
    expect(card.lines.map((l) => l.kind)).toEqual(['band', 'band', 'other']);
    expect(card.lines[2].priceMin).toBe(450);
    expect(card.discount).toEqual({ type: 'amount', value: 50 });
    expect(card.hasMoreDetail).toBe(false);
  });

  it('knows when rules cover every minute of the week', () => {
    expect(rulesCoverWholeWeek([rule('00:00', '00:00', 300)])).toBe(true);
    expect(rulesCoverWholeWeek([rule('00:00', '12:00', 300), rule('12:00', '00:00', 400)])).toBe(true);
    expect(rulesCoverWholeWeek(weekdayRules)).toBe(false);
    const model = buildPriceCardModel({ ...base, services: [svc('a', 999)], pricing: { a: { rules: [rule('00:00', '00:00', 300)], discount: null } } });
    expect(model.cards[0].lines.map((l) => l.kind)).toEqual(['band']);
  });

  it('a rule of one court shows on that court only', () => {
    const model = buildPriceCardModel({
      ...base,
      services: [svc('court', 0)],
      resources: [res('A', 500, ['court']), res('B', 500, ['court'])],
      pricing: { court: { rules: [rule('18:00', '22:00', 700, { resource_id: 'A' })], discount: null } },
    });
    expect(model.cards[0].lines.map((l) => [l.kind, l.priceMin])).toEqual([['band', 700], ['other', 500]]);
    expect(model.cards[1].lines.map((l) => [l.kind, l.priceMin])).toEqual([['flat', 500]]);
    expect(model.cards.every((c) => !c.hasMoreDetail)).toBe(true);
  });

  it('flags branch rules it does not spell out', () => {
    const model = buildPriceCardModel({ ...base, services: [svc('a', 200)], pricing: { a: { rules: [rule('08:00', '12:00', 150, { branch_id: 'x' })], discount: null } } });
    expect(model.cards[0].hasMoreDetail).toBe(true);
    expect(model.cards[0].lines.map((l) => l.kind)).toEqual(['flat']);
  });

  it('shows "from" the lowest price when the shop hides its time ranges', () => {
    const model = buildPriceCardModel({ ...base, showPriceBands: false, services: [svc('a', 300)], pricing: { a: { rules: [rule('08:00', '12:00', 250), rule('12:00', '18:00', 400)], discount: null } } });
    expect(model.cards[0].lines).toEqual([{ kind: 'from', weekdays: null, timeFrom: null, timeTo: null, priceMin: 250, priceMax: 250 }]);
  });

  it('drops the discount when the shop hides it, and inactive rules always', () => {
    const model = buildPriceCardModel({
      ...base,
      showConsecutiveDiscount: false,
      services: [svc('a', 300)],
      pricing: { a: { rules: [rule('08:00', '12:00', 250, { active: false })], discount: { type: 'percent', value: 10 } } },
    });
    expect(model.cards[0].discount).toBeNull();
    expect(model.cards[0].lines.map((l) => l.kind)).toEqual(['flat']);
  });

  it('cuts a card at six lines and says so', () => {
    const many = Array.from({ length: 8 }, (_, i) => rule(`${String(8 + i).padStart(2, '0')}:00`, `${String(9 + i).padStart(2, '0')}:00`, 100 + i));
    const card = buildPriceCardModel({ ...base, services: [svc('a', 0)], pricing: { a: { rules: many, discount: null } } }).cards[0];
    expect(card.lines).toHaveLength(6);
    expect(card.hasMoreDetail).toBe(true);
  });
});

describe('list layout (more items than a carousel holds)', () => {
  it(`uses cards up to ${MAX_PRICE_CARDS} items and the list above`, () => {
    const services = (n: number) => Array.from({ length: n }, (_, i) => svc(`s${i}`, 100 + i));
    expect(buildPriceCardModel({ ...base, services: services(12) }).layout).toBe('cards');
    const list = buildPriceCardModel({ ...base, services: services(13) });
    expect(list.layout).toBe('list');
    expect(list.services).toHaveLength(13);
    expect(list.hiddenCount).toBe(0);
    expect(buildPriceCardModel({ ...base, services: services(34) }).hiddenCount).toBe(4);
  });

  it('shows courts of one service as a range', () => {
    const resources = Array.from({ length: 13 }, (_, i) => res(`c${i}`, i === 0 ? 390 : 500, ['court']));
    const model = buildPriceCardModel({ ...base, services: [svc('court', 0)], resources });
    expect(model.layout).toBe('list');
    expect(model.services[0].lines[0]).toMatchObject({ kind: 'flat', priceMin: 390, priceMax: 500 });
    expect(isPriceCardEmpty(model)).toBe(false);
  });
});

it('the postback carries no id', () => {
  expect(PRICE_CARD_POSTBACK).toBe('action=price_card');
});
