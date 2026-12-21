'use client';

import { SimpleCrud } from '@/components/forms/simple-crud';
import { ADVANCE_WINDOW_OPTIONS } from '@/lib/booking/booking-window';
import { useTranslation } from '@/lib/i18n/useTranslation';

/**
 * Branch list + form of `/portal/branches`: `SimpleCrud` with the column
 * labels in the portal language.
 */
export function BranchesCrud() {
  const { t: tr } = useTranslation('portalCatalog');
  /** Presets of "จองล่วงหน้าได้"; values come from the shared list, labels from the dictionary. */
  const windowOptions = ADVANCE_WINDOW_OPTIONS.map((o) => ({ value: o.value, label: tr(`br_window_${o.value || 'none'}`, o.label) }));
  return (
    <SimpleCrud
      endpoint="/api/branches"
      title={tr('branch')}
      // '' on both booking-window fields = unlimited (stored as NULL).
      defaults={{ active: true, open_time: '09:00', close_time: '18:00', booking_advance_window: '', booking_open_until: '', booking_open_from: '', booking_release_at: '' }}
      columns={[
        { key: 'branch_name', label: tr('br_name') },
        { key: 'address', label: tr('address') },
        { key: 'phone', label: tr('phone') },
        { key: 'open_time', label: tr('open_time'), type: 'time' },
        { key: 'close_time', label: tr('close_time'), type: 'time' },
        { key: 'active', label: tr('active'), type: 'checkbox' },
        {
          key: 'booking_advance_window',
          label: tr('br_window'),
          type: 'select',
          options: windowOptions,
          optional: true,
          hint: tr('br_window_hint'),
        },
        {
          key: 'booking_open_from',
          label: tr('br_open_from'),
          type: 'date',
          optional: true,
          hint: tr('br_open_from_hint'),
        },
        {
          key: 'booking_open_until',
          label: tr('br_open_until'),
          type: 'date',
          optional: true,
          hint: tr('br_open_until_hint'),
        },
        {
          key: 'booking_release_at',
          label: tr('br_release'),
          type: 'datetime',
          optional: true,
          hint: tr('br_release_hint'),
        },
        {
          key: 'layout_image_url',
          label: tr('br_layout'),
          type: 'image',
          imageKind: 'branches',
          hint: tr('br_layout_hint'),
        },
      ]}
    />
  );
}
