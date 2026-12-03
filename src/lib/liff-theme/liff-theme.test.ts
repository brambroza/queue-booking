import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIFF_THEME,
  PALE_COLOR_THRESHOLD,
  buildLiffPalette,
  isDefaultLiffTheme,
  isHexColor,
  normalizeLiffTheme,
  relativeLuminance,
} from './liff-theme';

describe('isHexColor', () => {
  it('accepts only #RRGGBB', () => {
    expect(isHexColor('#12A862')).toBe(true);
    expect(isHexColor('#12a862')).toBe(true);
    expect(isHexColor('#fff')).toBe(false);
    expect(isHexColor('12A862')).toBe(false);
    expect(isHexColor('#12A86G')).toBe(false);
    expect(isHexColor('#12A862;background:url(x)')).toBe(false);
    expect(isHexColor('red')).toBe(false);
    expect(isHexColor(null)).toBe(false);
    expect(isHexColor(0x12a862)).toBe(false);
  });
});

describe('normalizeLiffTheme', () => {
  it('returns the default for null, non-objects and arrays', () => {
    expect(normalizeLiffTheme(null)).toEqual(DEFAULT_LIFF_THEME);
    expect(normalizeLiffTheme(undefined)).toEqual(DEFAULT_LIFF_THEME);
    expect(normalizeLiffTheme('blue')).toEqual(DEFAULT_LIFF_THEME);
    expect(normalizeLiffTheme([1, 2])).toEqual(DEFAULT_LIFF_THEME);
  });

  it('returns a fresh object, never the shared default', () => {
    expect(normalizeLiffTheme(null)).not.toBe(DEFAULT_LIFF_THEME);
  });

  it('keeps a valid theme and upper-cases the colour', () => {
    expect(
      normalizeLiffTheme({ color: '#1f6feb', font: 'mitr', show_logo: true, logo_shape: 'circle', header: 'brand' }),
    ).toEqual({ color: '#1F6FEB', font: 'mitr', show_logo: true, logo_shape: 'circle', header: 'brand' });
  });

  it('falls back field by field on bad values', () => {
    expect(
      normalizeLiffTheme({
        color: 'javascript:alert(1)',
        font: 'Comic Sans; } body { display:none',
        show_logo: 'true',
        logo_shape: 'star',
        header: 'rainbow',
      }),
    ).toEqual(DEFAULT_LIFF_THEME);
  });

  it('keeps good fields when others are bad', () => {
    const theme = normalizeLiffTheme({ color: '#F26A1B', font: 'unknown' });
    expect(theme.color).toBe('#F26A1B');
    expect(theme.font).toBe('kanit');
  });

  it('drops unknown keys', () => {
    expect(Object.keys(normalizeLiffTheme({ color: '#F26A1B', extra: 1 })).sort()).toEqual(
      ['color', 'font', 'header', 'logo_shape', 'show_logo'].sort(),
    );
  });
});

describe('isDefaultLiffTheme', () => {
  it('is true only for the untouched default', () => {
    expect(isDefaultLiffTheme({ ...DEFAULT_LIFF_THEME })).toBe(true);
    expect(isDefaultLiffTheme({ ...DEFAULT_LIFF_THEME, show_logo: true })).toBe(false);
    expect(isDefaultLiffTheme({ ...DEFAULT_LIFF_THEME, color: '#12A862' })).toBe(false);
    expect(isDefaultLiffTheme({ ...DEFAULT_LIFF_THEME, font: 'mali' })).toBe(false);
  });
});

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
  });
});

describe('buildLiffPalette', () => {
  it('uses white text on a dark colour and dark text on a pale one', () => {
    expect(buildLiffPalette('#202939').contrastText).toBe('#ffffff');
    expect(buildLiffPalette('#1F6FEB').contrastText).toBe('#ffffff');
    expect(buildLiffPalette('#FFE45C').contrastText).toBe('#121926');
  });

  it('derives a lighter and a darker shade around the main colour', () => {
    const palette = buildLiffPalette('#1F6FEB');
    expect(palette.main).toBe('#1F6FEB');
    expect(relativeLuminance(palette.light)).toBeGreaterThan(relativeLuminance(palette.main));
    expect(relativeLuminance(palette.dark)).toBeLessThan(relativeLuminance(palette.main));
    expect(palette.light).toMatch(/^#[0-9a-f]{6}$/);
    expect(palette.dark).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('stays inside the colour range at the extremes', () => {
    expect(buildLiffPalette('#FFFFFF').light).toBe('#ffffff');
    expect(buildLiffPalette('#000000').dark).toBe('#000000');
  });

  it('flags pale colours for the portal warning', () => {
    expect(relativeLuminance('#FFE45C')).toBeGreaterThan(PALE_COLOR_THRESHOLD);
    expect(relativeLuminance('#12A862')).toBeLessThan(PALE_COLOR_THRESHOLD);
  });
});
