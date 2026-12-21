'use client';

import { useEffect } from 'react';
import { useI18n } from '@/lib/i18n/provider';

/** `sessionStorage` key of the language last reported for this tab session. */
const SENT_KEY = 'portal_lang_reported';

/**
 * Reports the language the portal is showing to `POST /api/me-language`, so
 * emails the system sends this user follow it. One request per language per
 * tab session: nothing is sent when the value was already reported, and a
 * failed request is retried on the next language change or the next session.
 *
 * Renders nothing. Mount once inside the portal layout (signed-in pages only).
 */
export function PortalLanguageSync() {
  const { lang } = useI18n();

  useEffect(() => {
    let sent: string | null = null;
    try {
      sent = window.sessionStorage.getItem(SENT_KEY);
    } catch {
      // Storage blocked: fall through and report once per mount.
    }
    if (sent === lang) return;

    const controller = new AbortController();
    void fetch('/api/me-language', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: lang }),
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) return;
        try {
          window.sessionStorage.setItem(SENT_KEY, lang);
        } catch {
          // Ignore: the next mount reports again.
        }
      })
      .catch(() => {
        // Offline or aborted: the language is reported on a later visit.
      });
    return () => controller.abort();
  }, [lang]);

  return null;
}
