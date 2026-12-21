'use client';

import { SignageBoard } from '@/components/signage/signage-board';
import { MOCK_SIGNAGE_BARBER, SIGNAGE_SHOWCASE_PRESETS, presetConfig } from '@/components/signage/mock-data';
import type { Lang } from '@/lib/i18n/types';

/**
 * The real board, full screen, fed with the barber sample.
 * @param props.lang - Display language of the board.
 */
export function SignagePreview({ lang }: { lang: Lang }) {
  const config = presetConfig(SIGNAGE_SHOWCASE_PRESETS[0]);
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <SignageBoard data={MOCK_SIGNAGE_BARBER} config={config} mode="live" lang={lang} />
    </div>
  );
}
