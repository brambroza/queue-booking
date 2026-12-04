import { describe, expect, it } from 'vitest';
import { EMENU_SIGN_DEFAULT_COLOR, emenuSignColor, emenuSignFileName, emenuSignUsesWhiteText } from './emenu-sign';

describe('e-menu table sign', () => {
  it('uses the shop colour only when it is a 6-digit hex', () => {
    expect(emenuSignColor('#ffb5f1')).toBe('#FFB5F1');
    expect(emenuSignColor(' #C2187F ')).toBe('#C2187F');
    for (const bad of [null, undefined, '', 'pink', '#fff', '#12345g', 42]) expect(emenuSignColor(bad)).toBe(EMENU_SIGN_DEFAULT_COLOR);
  });

  it('puts dark text on a pale colour and white text on a deep one', () => {
    expect(emenuSignUsesWhiteText('#FFB5F1')).toBe(false);
    expect(emenuSignUsesWhiteText('#FFFFFF')).toBe(false);
    expect(emenuSignUsesWhiteText('#C2187F')).toBe(true);
    expect(emenuSignUsesWhiteText('#12A862')).toBe(true);
    expect(emenuSignUsesWhiteText('not-a-colour')).toBe(true);
  });

  it('names the file after the shop key, without unsafe characters', () => {
    expect(emenuSignFileName('SHOP-RU78PL')).toBe('emenu-sign-shop-ru78pl.png');
    expect(emenuSignFileName('../a b/c')).toBe('emenu-sign-a-b-c.png');
    expect(emenuSignFileName(null)).toBe('emenu-sign.png');
    expect(emenuSignFileName('///')).toBe('emenu-sign.png');
  });
});
