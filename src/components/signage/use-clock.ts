'use client';

import { useEffect, useState } from 'react';

/**
 * Hydration-safe wall clock. Returns `null` until mounted so server and first
 * client render match, then ticks every second while `enabled`.
 * Always Bangkok time, whatever time zone the TV is set to.
 * @param enabled False stops the tick and returns null.
 * @param lang Language of the board (digits and separators of its locale).
 */
export function useClock(enabled: boolean, lang: 'th' | 'en' = 'th'): string | null {
  const [value, setValue] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setValue(null);
      return;
    }
    const locale = lang === 'en' ? 'en-GB' : 'th-TH';
    const tick = () => setValue(new Date().toLocaleTimeString(locale, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Bangkok' }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [enabled, lang]);

  return value;
}
