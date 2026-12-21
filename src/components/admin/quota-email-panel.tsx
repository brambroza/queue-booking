'use client';

import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useTranslation } from '@/lib/i18n/useTranslation';

/**
 * super_admin drawer section on /portal/shop-subscriptions: preview the
 * booking-quota emails for this shop and send one for real (to yourself as a
 * test, to the owner, or to the team) through `/api/admin/shop-subscriptions/quota-email`.
 */

type Threshold = 80 | 90 | 100;
type Audience = 'owner' | 'team';
type Recipient = 'me' | 'owner' | 'team';

type Preview = {
  subject: string;
  html: string;
  real_usage: number;
  real_limit: number | null;
  plan_code: string | null;
  sample_numbers: { used: number; limit: number };
  recipients: Record<Recipient, string | null>;
};

const THRESHOLDS: Threshold[] = [80, 90, 100];

/** Segmented control built from buttons; the active one is filled. */
function Segmented<T extends string | number>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
}) {
  return (
    <div id={id} role="radiogroup" className="inline-flex overflow-hidden rounded-lg border" style={{ borderColor: 'var(--line)' }}>
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={v === value}
          className="px-3 py-1.5 text-sm"
          style={v === value ? { background: 'var(--brand)', color: '#fff' } : { color: 'var(--text)' }}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Preview and hand-send of the booking-quota emails of one shop. The email itself stays Thai (it goes to a Thai shop owner). */
export function QuotaEmailPanel({ shopId, shopName }: { shopId: string; shopName: string }) {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t } = useTranslation('portalAdmin');
  const tRef = useRef(t);
  tRef.current = t;
  const [threshold, setThreshold] = useState<Threshold>(80);
  const [audience, setAudience] = useState<Audience>('owner');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const res = await fetch('/api/admin/shop-subscriptions/quota-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shop_id: shopId, threshold, audience, mode: 'preview' }),
        });
        const json = (await res.json().catch(() => ({}))) as { data?: Preview; error?: string };
        if (cancelled) return;
        if (!res.ok || !json.data) setError(json.error ?? tRef.current('qmail.load_failed'));
        else setPreview(json.data);
      } catch {
        if (!cancelled) setError(tRef.current('qmail.network'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shopId, threshold, audience]);

  async function send(recipient: Recipient) {
    const to = preview?.recipients[recipient];
    const label = recipient === 'me' ? t('qmail.send_me') : recipient === 'owner' ? t('qmail.send_owner') : t('qmail.send_team');
    await confirm({
      tone: recipient === 'owner' ? 'warning' : 'primary',
      title: recipient === 'owner' ? t('qmail.owner_title') : `${label}?`,
      description:
        recipient === 'owner'
          ? t('qmail.owner_desc')
          : t('qmail.test_desc'),
      context: { primary: shopName, secondary: `${audience === 'owner' ? t('qmail.aud_owner') : t('qmail.aud_team_short')} · ${threshold}% → ${to ?? '-'}` },
      acknowledge: recipient === 'owner' ? t('qmail.owner_ack') : undefined,
      confirmLabel: label,
      onConfirm: async () => {
        const res = await fetch('/api/admin/shop-subscriptions/quota-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shop_id: shopId, threshold, audience, mode: 'send', recipient }),
        });
        const json = (await res.json().catch(() => ({}))) as { data?: { to?: string }; error?: string };
        if (!res.ok) throw new Error(json.error ?? t('qmail.send_failed'));
        push(t('qmail.sent', undefined, { to: json.data?.to ?? to ?? t('qmail.recipient') }));
      },
    });
  }

  const r = preview?.recipients;
  return (
    <div className="mb-4 rounded-xl border p-3" style={{ borderColor: 'var(--line)', background: 'var(--surface-soft)' }}>
      <p className="mb-1 text-xs font-medium" style={{ color: 'var(--muted)' }}>
        {t('qmail.title')}
      </p>
      <p className="mb-3 text-xs" style={{ color: 'var(--muted)' }}>
        {t('qmail.intro')}
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented id="quota-email-threshold" value={threshold} options={THRESHOLDS.map((n) => [n, `${n}%`])} onChange={setThreshold} />
        <Segmented
          id="quota-email-audience"
          value={audience}
          options={[
            ['owner', t('qmail.aud_owner')],
            ['team', t('qmail.aud_team')],
          ]}
          onChange={setAudience}
        />
      </div>

      {preview ? (
        <p className="mb-2 text-xs" style={{ color: 'var(--muted)' }}>
          {t('qmail.numbers', undefined, {
            sample: `${preview.sample_numbers.used}/${preview.sample_numbers.limit}`,
            real: `${preview.real_usage}/${preview.real_limit ?? t('plan.unlimited')}`,
          })}
          {preview.real_limit === null ? t('qmail.sample_100') : ''}
        </p>
      ) : null}

      <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <div className="border-b px-3 py-2 text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
          <div>{t('qmail.from')} QueueBooking &lt;info@goalong.co.th&gt;</div>
          <div className="mt-0.5 text-sm font-medium" style={{ color: 'var(--text)' }}>
            {loading ? t('qmail.loading') : error || preview?.subject}
          </div>
        </div>
        {preview && !error ? (
          <iframe title={t('qmail.preview')} srcDoc={preview.html} sandbox="" className="block w-full" style={{ height: 520, border: 0, opacity: loading ? 0.5 : 1 }} />
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={!preview || loading || !r?.me} onClick={() => void send('me')}>
          {t('qmail.send_me')}{r?.me ? ` (${r.me})` : ''}
        </button>
        {audience === 'owner' ? (
          <button type="button" className="btn-outline" disabled={!preview || loading || !r?.owner} onClick={() => void send('owner')}>
            {r?.owner ? `${t('qmail.send_owner')} (${r.owner})` : t('qmail.no_owner_email')}
          </button>
        ) : (
          <button type="button" className="btn-outline" disabled={!preview || loading || !r?.team} onClick={() => void send('team')}>
            {r?.team ? `${t('qmail.send_team')} (${r.team})` : t('qmail.no_team_email')}
          </button>
        )}
      </div>
    </div>
  );
}
