import { describe, expect, it } from 'vitest';
import { parsePlatformPostback } from './intents';
import { PLATFORM_CHAT_BAR_TEXT, PLATFORM_RICH_MENU_BUTTONS, buildPlatformRichMenuRequest } from './rich-menu';

describe('platform rich menu', () => {
  const request = buildPlatformRichMenuRequest();

  it('covers 2500×1686 with four areas that do not overlap', () => {
    expect(request.size).toEqual({ width: 2500, height: 1686 });
    expect(request.areas).toHaveLength(4);
    const area = request.areas.reduce((sum, a) => sum + a.bounds.width * a.bounds.height, 0);
    expect(area).toBe(2500 * 1686);
    for (const [i, a] of request.areas.entries()) {
      for (const b of request.areas.slice(i + 1)) {
        const apart =
          a.bounds.x + a.bounds.width <= b.bounds.x ||
          b.bounds.x + b.bounds.width <= a.bounds.x ||
          a.bounds.y + a.bounds.height <= b.bounds.y ||
          b.bounds.y + b.bounds.height <= a.bounds.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('sends postbacks the bot parser reads as rich menu taps', () => {
    const intents = request.areas.map((a) => {
      expect(a.action.type).toBe('postback');
      const parsed = parsePlatformPostback(a.action.type === 'postback' ? a.action.data : '');
      expect(parsed.source).toBe('rich_menu');
      return parsed.intent;
    });
    expect(intents).toEqual(['pricing', 'trial', 'line_setup', 'human']);
  });

  it('stays within LINE text limits', () => {
    expect(PLATFORM_CHAT_BAR_TEXT.length).toBeLessThanOrEqual(14);
    for (const b of PLATFORM_RICH_MENU_BUTTONS) expect(b.label.length).toBeLessThanOrEqual(20);
    expect(request.name.length).toBeLessThanOrEqual(300);
  });
});
