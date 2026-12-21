import { describe, expect, it } from 'vitest';
import { parseSignageLang, resolveSignageLang } from './lang';

describe('resolveSignageLang', () => {
  it('defaults to Thai, never the device language', () => {
    expect(resolveSignageLang()).toBe('th');
    expect(resolveSignageLang({ query: null, saved: null })).toBe('th');
  });

  it('uses the saved choice of the shop', () => {
    expect(resolveSignageLang({ saved: 'en' })).toBe('en');
    expect(resolveSignageLang({ saved: 'th' })).toBe('th');
  });

  it('lets ?lang= win over the saved choice', () => {
    expect(resolveSignageLang({ query: 'en', saved: 'th' })).toBe('en');
    expect(resolveSignageLang({ query: 'th', saved: 'en' })).toBe('th');
  });

  it('ignores an invalid query and falls back to the saved choice', () => {
    expect(resolveSignageLang({ query: 'jp', saved: 'en' })).toBe('en');
    expect(resolveSignageLang({ query: '', saved: 'en' })).toBe('en');
    expect(resolveSignageLang({ query: 'xx', saved: 'yy' })).toBe('th');
  });
});

describe('parseSignageLang', () => {
  it('accepts th / en in any case with spaces', () => {
    expect(parseSignageLang(' EN ')).toBe('en');
    expect(parseSignageLang('th')).toBe('th');
  });

  it('rejects everything else', () => {
    expect(parseSignageLang('en-US')).toBeNull();
    expect(parseSignageLang(null)).toBeNull();
    expect(parseSignageLang(1)).toBeNull();
  });
});
