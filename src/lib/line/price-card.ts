/**
 * Price card of a shop's LINE bot (pure rules, no DB).
 *
 * The bot answers "ราคา" (typed, or the rich menu button of type `price_card`)
 * with a card-message style carousel: one card per priced court / room, or per
 * service when the price sits on the service. Prices come from the same data
 * the booking flow charges (`quoteOrder`): a time-range rule beats the resource
 * `unit_price`, which beats `services.price`. Nothing is typed in twice.
 *
 * Spec: docs/specs/QB-PRICE-P1-line-price-card.md
 */

import { resourceServesService } from '@/lib/booking/resource-service-link';
import { END_OF_DAY_MINUTES, timeToMinutes } from '@/lib/booking/multi-slot';
import type { ConsecutiveDiscount, PriceRule } from '@/lib/pricing/quote';

/** Postback `action` of the rich menu button "การ์ดราคา". */
export const PRICE_CARD_ACTION = 'price_card';

/** Postback `data` of the rich menu button; a constant, it carries no id. */
export const PRICE_CARD_POSTBACK = `action=${PRICE_CARD_ACTION}`;

/** LINE accepts at most 12 bubbles in one carousel. */
export const MAX_PRICE_CARDS = 12;

/** Time-range lines shown on one card; more than this is cut and flagged. */
export const MAX_LINES_PER_CARD = 6;

/** List layout (fallback): services per bubble and bubbles per message. */
export const LIST_SERVICES_PER_BUBBLE = 6;
export const LIST_MAX_BUBBLES = 5;

/** Longest name / subtitle printed on a card. */
export const PRICE_CARD_TEXT_MAX = 60;

/** Raw data the loader hands to the model builder. */
export interface PriceCardInput {
  /** Active services, in the order LIFF lists them. */
  services: Array<{ id: string; name: string; durationMinutes: number; price: number; imageUrl: string | null; flexible: boolean }>;
  /** Active resources (courts, rooms, staff), in the order LIFF lists them. */
  resources: Array<{
    id: string;
    name: string;
    zone: string | null;
    description: string | null;
    imageUrl: string | null;
    unitPrice: number;
    serviceIds: string[] | null;
  }>;
  /** Result of `loadShopPricingForMeta`: `{}` = the shop does not use time-range prices. */
  pricing: Record<string, { rules: readonly PriceRule[]; discount: ConsecutiveDiscount | null }>;
  showDuration: boolean;
  showPriceBands: boolean;
  showConsecutiveDiscount: boolean;
}

/** One price line of a card. */
export interface PriceCardLine {
  /**
   * `flat` = the one price of the item, `band` = a time range, `other` = every
   * time no band covers, `from` = lowest price (the shop hides its bands).
   */
  kind: 'flat' | 'band' | 'other' | 'from';
  /** 0 = Sunday … 6 = Saturday; null = every day. Bands only. */
  weekdays: number[] | null;
  /** `HH:MM`; bands only. */
  timeFrom: string | null;
  /** `HH:MM`, `24:00` = end of day; bands only. */
  timeTo: string | null;
  priceMin: number;
  /** Above `priceMin` only in the list layout, when courts differ in price. */
  priceMax: number;
}

/** One card of the card-message layout: a court / room, or a service. */
export interface PriceCardItem {
  kind: 'resource' | 'service';
  title: string;
  /** Resource: zone / description. Service: null. */
  subtitle: string | null;
  /** Resource: the service it belongs to, when the shop has more than one service. */
  serviceName: string | null;
  imageUrl: string | null;
  /** null when the shop hides service durations. */
  durationMinutes: number | null;
  /** The price is for one round (a court / room, or a flexible-duration service). */
  perRound: boolean;
  lines: PriceCardLine[];
  discount: ConsecutiveDiscount | null;
  /** Prices exist that the card does not spell out (branch rules, cut lines). */
  hasMoreDetail: boolean;
}

/** One service of the list layout. */
export interface PriceCardService {
  name: string;
  durationMinutes: number | null;
  perRound: boolean;
  /** Empty = the service has no price in the system: name only. */
  lines: PriceCardLine[];
  discount: ConsecutiveDiscount | null;
  hasMoreDetail: boolean;
}

export interface PriceCardModel {
  /** `cards` = card message (the default); `list` = fallback above `MAX_PRICE_CARDS` items. */
  layout: 'cards' | 'list';
  cards: PriceCardItem[];
  services: PriceCardService[];
  /** Services left out of the list layout because of its size limit. */
  hiddenCount: number;
}

type Rule = PriceRule;

function clip(text: string | null | undefined, max = PRICE_CARD_TEXT_MAX): string {
  const t = (text ?? '').trim().replace(/\s+/g, ' ');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function hhmm(time: string): string {
  return String(time).slice(0, 5);
}

/** Minutes since midnight of a `HH:MM` text (0 when unreadable). */
function minutes(time: string): number {
  return timeToMinutes(hhmm(time)) ?? 0;
}

/** `time_to` as minutes; `00:00` means the end of the day. */
function endMinutes(timeTo: string): number {
  const m = minutes(timeTo);
  return m === 0 ? END_OF_DAY_MINUTES : m;
}

function isActive(rule: Rule): boolean {
  return rule.active !== false && Number(rule.price) >= 0;
}

/** Monday-first position of a weekday, so "จ–ศ" reads before "ส–อา". */
function mondayFirst(weekday: number): number {
  return (weekday + 6) % 7;
}

/**
 * Whether a set of rules prices every minute of every weekday.
 *
 * @param rules - Rules that apply to the item.
 */
export function rulesCoverWholeWeek(rules: readonly Rule[]): boolean {
  for (let day = 0; day < 7; day += 1) {
    const spans = rules
      .filter((r) => r.weekday === null || r.weekday === undefined || r.weekday === day)
      .map((r) => [minutes(r.time_from), endMinutes(r.time_to)] as const)
      .sort((a, b) => a[0] - b[0]);
    let reached = 0;
    for (const [from, to] of spans) {
      if (from > reached) return false;
      reached = Math.max(reached, to);
    }
    if (reached < END_OF_DAY_MINUTES) return false;
  }
  return true;
}

/**
 * Turn time-range rules into card lines: rules with the same time and price on
 * several days become one line ("จ–ศ 08:00–17:00").
 *
 * @param rules - Rules that apply to the item.
 */
export function bandLines(rules: readonly Rule[]): PriceCardLine[] {
  const groups = new Map<string, { from: string; to: string; price: number; days: Set<number> | null }>();
  for (const rule of rules) {
    const from = hhmm(rule.time_from);
    const toMin = endMinutes(rule.time_to);
    const to = toMin >= END_OF_DAY_MINUTES ? '24:00' : hhmm(rule.time_to);
    const price = Number(rule.price);
    const key = `${from}|${to}|${price}`;
    const everyDay = rule.weekday === null || rule.weekday === undefined;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { from, to, price, days: everyDay ? null : new Set([rule.weekday as number]) });
    } else if (everyDay) {
      group.days = null;
    } else if (group.days) {
      group.days.add(rule.weekday as number);
    }
  }
  const lines = [...groups.values()].map<PriceCardLine>((g) => {
    const days = g.days && g.days.size < 7 ? [...g.days].sort((a, b) => mondayFirst(a) - mondayFirst(b)) : null;
    return { kind: 'band', weekdays: days, timeFrom: g.from, timeTo: g.to, priceMin: g.price, priceMax: g.price };
  });
  const firstDay = (line: PriceCardLine) => (line.weekdays ? mondayFirst(line.weekdays[0]) : -1);
  return lines.sort((a, b) => firstDay(a) - firstDay(b) || String(a.timeFrom).localeCompare(String(b.timeFrom)));
}

function flat(min: number, max = min): PriceCardLine {
  return { kind: 'flat', weekdays: null, timeFrom: null, timeTo: null, priceMin: min, priceMax: max };
}

/**
 * Price lines of one item.
 *
 * @param rules - Rules that apply to the item (already narrowed to it).
 * @param baseMin - Lowest price without a rule (0 = none).
 * @param baseMax - Highest price without a rule.
 * @param showBands - Shop shows its time ranges to customers.
 * @returns The lines and whether some were cut.
 */
function priceLines(rules: readonly Rule[], baseMin: number, baseMax: number, showBands: boolean): { lines: PriceCardLine[]; cut: boolean } {
  if (rules.length === 0) return { lines: baseMin > 0 ? [flat(baseMin, baseMax)] : [], cut: false };

  if (!showBands) {
    // Never the base alone: it would not match what a ruled slot really costs.
    const lowest = Math.min(...rules.map((r) => Number(r.price)), ...(baseMin > 0 && !rulesCoverWholeWeek(rules) ? [baseMin] : []));
    return { lines: [{ kind: 'from', weekdays: null, timeFrom: null, timeTo: null, priceMin: lowest, priceMax: lowest }], cut: false };
  }

  const lines = bandLines(rules);
  if (baseMin > 0 && !rulesCoverWholeWeek(rules)) {
    lines.push({ kind: 'other', weekdays: null, timeFrom: null, timeTo: null, priceMin: baseMin, priceMax: baseMax });
  }
  if (lines.length <= MAX_LINES_PER_CARD) return { lines, cut: false };
  return { lines: lines.slice(0, MAX_LINES_PER_CARD), cut: true };
}

/**
 * Build what the price card shows from the shop's services, resources and
 * price rules.
 *
 * Card layout: a service whose courts / rooms carry a price gives one card per
 * court (its real price, never a range); any other service with a price gives
 * one card. A resource that serves several services gets one card. Services
 * with no price at all give no card. More than `MAX_PRICE_CARDS` items fall
 * back to the list layout, where courts of one service show as a range.
 *
 * @param input - Data from `loadPriceCardData`.
 * @returns The model for `priceCardFlex` and the portal preview.
 */
export function buildPriceCardModel(input: PriceCardInput): PriceCardModel {
  const several = input.services.length > 1;
  const cards: PriceCardItem[] = [];
  const services: PriceCardService[] = [];
  const seenResources = new Set<string>();

  for (const service of input.services) {
    const pricing = input.pricing[service.id];
    const rules = (pricing?.rules ?? []).filter(isActive);
    const general = rules.filter((r) => !r.resource_id && !r.branch_id);
    const hasBranchRules = rules.some((r) => !r.resource_id && Boolean(r.branch_id));
    const discount = input.showConsecutiveDiscount ? (pricing?.discount ?? null) : null;
    const duration = input.showDuration && service.durationMinutes > 0 ? service.durationMinutes : null;
    const priced = input.resources.filter((r) => r.unitPrice > 0 && resourceServesService({ service_ids: r.serviceIds }, service.id));

    // ---- list layout row (built for every service; used only above the card limit)
    const serving = input.resources.filter((r) => resourceServesService({ service_ids: r.serviceIds }, service.id));
    const listPrices = priced.map((r) => r.unitPrice);
    if (priced.length > 0 && serving.some((r) => !(r.unitPrice > 0)) && service.price > 0) listPrices.push(service.price);
    const listMin = listPrices.length > 0 ? Math.min(...listPrices) : service.price > 0 ? service.price : 0;
    const listMax = listPrices.length > 0 ? Math.max(...listPrices) : listMin;
    const listed = priceLines(general, listMin, listMax, input.showPriceBands);
    services.push({
      name: clip(service.name),
      durationMinutes: duration,
      perRound: priced.length > 0 || service.flexible,
      lines: listed.lines,
      discount: listed.lines.length > 0 ? discount : null,
      hasMoreDetail: listed.cut || rules.some((r) => Boolean(r.resource_id) || Boolean(r.branch_id)),
    });

    // ---- card layout
    if (priced.length > 0) {
      for (const resource of priced) {
        if (seenResources.has(resource.id)) continue;
        seenResources.add(resource.id);
        const own = rules.filter((r) => r.resource_id === resource.id);
        const built = priceLines(own.length > 0 ? own : general, resource.unitPrice, resource.unitPrice, input.showPriceBands);
        cards.push({
          kind: 'resource',
          title: clip(resource.name),
          subtitle: clip([resource.zone, resource.description].map((x) => (x ?? '').trim()).filter(Boolean).join(' · ')) || null,
          serviceName: several ? clip(service.name) : null,
          imageUrl: resource.imageUrl,
          durationMinutes: duration,
          perRound: true,
          lines: built.lines,
          discount,
          hasMoreDetail: built.cut || hasBranchRules,
        });
      }
      continue;
    }

    const built = priceLines(general, service.price > 0 ? service.price : 0, service.price > 0 ? service.price : 0, input.showPriceBands);
    if (built.lines.length === 0) continue;
    cards.push({
      kind: 'service',
      title: clip(service.name),
      subtitle: null,
      serviceName: null,
      imageUrl: service.imageUrl,
      durationMinutes: duration,
      perRound: service.flexible,
      lines: built.lines,
      discount,
      hasMoreDetail: built.cut || rules.some((r) => Boolean(r.resource_id) || Boolean(r.branch_id)),
    });
  }

  if (cards.length <= MAX_PRICE_CARDS) return { layout: 'cards', cards, services: [], hiddenCount: 0 };

  const limit = LIST_SERVICES_PER_BUBBLE * LIST_MAX_BUBBLES;
  return { layout: 'list', cards: [], services: services.slice(0, limit), hiddenCount: Math.max(0, services.length - limit) };
}

/**
 * True when there is no price to show: the bot then behaves as it did before
 * the price card existed.
 *
 * @param model - Result of `buildPriceCardModel`.
 */
export function isPriceCardEmpty(model: PriceCardModel): boolean {
  if (model.layout === 'cards') return model.cards.length === 0;
  return !model.services.some((s) => s.lines.length > 0);
}
