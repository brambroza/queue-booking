import { describe, expect, it } from 'vitest';
import { DICTIONARIES } from '@/lib/i18n/dictionaries';
import { composeDictionary, defineDictionary, interpolate } from '@/lib/i18n/dictionary';
import { fallbackEn, fallbackTh, getCodeTexts, getFallbackByLang } from '@/lib/i18n/fallback';

const THAI = /[฀-๿]/;

describe('defineDictionary', () => {
  it('prefixes every key with the namespace', () => {
    const dict = defineDictionary('demo', { hello: 'สวัสดี' }, { hello: 'Hello' });
    expect(dict.th).toEqual({ 'demo.hello': 'สวัสดี' });
    expect(dict.en).toEqual({ 'demo.hello': 'Hello' });
  });
});

describe('composeDictionary', () => {
  const code = { th: { a: 'ก', b: 'ข' }, en: { a: 'A', c: 'C' } };

  it('lets the displayed language win over the other one', () => {
    expect(composeDictionary('en', { code }).a).toBe('A');
    expect(composeDictionary('th', { code }).a).toBe('ก');
  });

  it('fills a missing text from the other language', () => {
    expect(composeDictionary('en', { code }).b).toBe('ข');
    expect(composeDictionary('th', { code }).c).toBe('C');
  });

  it('puts database overrides above code, per language', () => {
    const db = { th: { a: 'ก (แก้)' }, en: { a: 'A (edited)' } };
    expect(composeDictionary('en', { code, db }).a).toBe('A (edited)');
    expect(composeDictionary('th', { code, db }).a).toBe('ก (แก้)');
  });

  it('never lets a Thai database row hide an English code text', () => {
    // The old merge order did exactly this: English showed Thai for every seeded key.
    expect(composeDictionary('en', { code, db: { th: { a: 'ก (แก้)' } } }).a).toBe('A');
  });
});

describe('interpolate', () => {
  it('fills placeholders and leaves unknown ones', () => {
    expect(interpolate('Up to {max} slots', { max: 4 })).toBe('Up to 4 slots');
    expect(interpolate('{a} and {b}', { a: 'x' })).toBe('x and {b}');
    expect(interpolate('plain')).toBe('plain');
  });
});

describe('shipped texts', () => {
  it('have the same keys in Thai and English (legacy maps)', () => {
    expect(Object.keys(fallbackEn).sort()).toEqual(Object.keys(fallbackTh).sort());
  });

  it('have the same keys in every declared namespace', () => {
    for (const dict of DICTIONARIES) {
      expect(Object.keys(dict.en).sort(), dict.namespace).toEqual(Object.keys(dict.th).sort());
      for (const key of Object.keys(dict.th)) expect(key.startsWith(`${dict.namespace}.`), key).toBe(true);
    }
  });

  it('keep Thai out of the English texts of declared namespaces', () => {
    // Names of the languages themselves are written in their own script.
    const allowed = new Set(['lang.th', 'liff.switch_lang']);
    for (const dict of DICTIONARIES) {
      for (const [key, value] of Object.entries(dict.en)) {
        if (!allowed.has(key)) expect(THAI.test(value), key).toBe(false);
      }
    }
  });

  it('never call the advance payment a deposit, or store credit a refund', () => {
    for (const dict of DICTIONARIES) {
      for (const [key, value] of Object.entries(dict.en)) expect(/deposit|refund/i.test(value), key).toBe(false);
    }
    // The legacy English map follows the same wording rule.
    for (const [key, value] of Object.entries(fallbackEn)) expect(/deposit|refund/i.test(value), key).toBe(false);
  });

  it('have no empty text', () => {
    for (const lang of ['th', 'en'] as const) {
      for (const [key, value] of Object.entries(getCodeTexts(lang))) expect(value.trim().length, `${lang}:${key}`).toBeGreaterThan(0);
    }
  });

  it('do not declare a key twice across namespaces and legacy maps', () => {
    for (const dict of DICTIONARIES) {
      for (const key of Object.keys(dict.th)) expect(key in fallbackTh, key).toBe(false);
    }
  });

  it('serve English for English', () => {
    expect(getFallbackByLang('en')['common.save']).toBe('Save');
    expect(getFallbackByLang('th')['common.save']).toBe('บันทึก');
    expect(getFallbackByLang('en')['lang.switch']).toBe('Change language');
  });

  it('list English texts that still contain Thai (to translate)', () => {
    const untranslated = Object.entries(fallbackEn).filter(([, value]) => THAI.test(value)).map(([key]) => key);
    // Not a failure by itself: brand words such as "ไทย" are fine. Keep the list short.
    expect(untranslated.length).toBeLessThanOrEqual(UNTRANSLATED_BUDGET);
  });
});

/** English legacy texts that still hold Thai characters today. Lower it as they are translated; never raise it. */
const UNTRANSLATED_BUDGET = 0;
