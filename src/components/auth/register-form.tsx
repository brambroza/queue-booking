'use client';

import { FormEvent, useCallback, useRef, useState } from 'react';
import Script from 'next/script';
import { useRouter, useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { getStoredUtm, track } from '@/lib/analytics/track';
import { formatThaiPhone, isCompleteThaiPhone, normalizeThaiPhoneDigits } from '@/lib/utils/thai-phone';

/** Values must match service_templates.business_category so seeding finds templates. */
const BUSINESS_CATEGORIES = [
  { value: 'ร้านตัดผม', labelKey: 'cat_barber' },
  { value: 'ร้านทำเล็บ', labelKey: 'cat_nail' },
  { value: 'spa', labelKey: 'cat_spa' },
  { value: 'คลินิก', labelKey: 'cat_clinic' },
  { value: 'beauty_clinic', labelKey: 'cat_beauty_clinic' },
  { value: 'pet', labelKey: 'cat_pet' },
  { value: 'ร้านอาหาร', labelKey: 'cat_restaurant' },
  { value: 'buffet', labelKey: 'cat_buffet' },
  { value: 'fitness', labelKey: 'cat_fitness' },
  { value: 'sports_court', labelKey: 'cat_sports_court' },
  { value: 'outdoor', labelKey: 'cat_outdoor' },
  { value: 'tutoring', labelKey: 'cat_tutoring' },
  { value: 'photo_studio', labelKey: 'cat_photo_studio' },
  { value: 'event', labelKey: 'cat_event' },
  { value: 'meeting_room', labelKey: 'cat_meeting_room' },
  { value: 'ร้านซ่อมรถ', labelKey: 'cat_car_service' },
  { value: 'car_care', labelKey: 'cat_car_care' },
  { value: 'ร้านซ่อมมือถือ', labelKey: 'cat_mobile_repair' },
  { value: 'ทีมช่างติดตั้ง', labelKey: 'cat_installation' },
  { value: 'งานราชการ', labelKey: 'cat_government' },
  { value: 'Consult', labelKey: 'cat_consult' },
];

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (widgetId?: string) => void;
};

/** Without a site key (local dev) the widget is skipped and the server skips the check too. */
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

/**
 * Shop signup form.
 *
 * @param props.formToken - Server-signed issue time (bot "filled too fast" check).
 */
export function RegisterForm({ formToken }: { formToken: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { push } = useToast();
  const { t } = useTranslation('portalShell');
  const [loading, setLoading] = useState(false);
  const [phone, setPhone] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const captchaBox = useRef<HTMLDivElement>(null);
  const captchaWidget = useRef<string | null>(null);
  const selectedPlan = searchParams.get('plan') ?? '';

  const renderCaptcha = useCallback(() => {
    const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    if (!api || !captchaBox.current || captchaWidget.current) return;
    captchaWidget.current = api.render(captchaBox.current, {
      sitekey: TURNSTILE_SITE_KEY,
      action: 'register',
      appearance: 'interaction-only',
      callback: (token: string) => setCaptchaToken(token),
      'expired-callback': () => setCaptchaToken(''),
      'error-callback': () => setCaptchaToken(''),
    });
  }, []);

  /** Turnstile tokens are single-use: get a new one after every server answer that was not a success. */
  function resetCaptcha() {
    setCaptchaToken('');
    const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    if (api && captchaWidget.current) api.reset(captchaWidget.current);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!isCompleteThaiPhone(phone)) {
      push(t('phone_invalid'), 'error');
      return;
    }
    setLoading(true);
    const formData = new FormData(e.currentTarget);
    const payload = {
      ...Object.fromEntries(formData.entries()),
      phone: normalizeThaiPhoneDigits(phone),
      utm: getStoredUtm(),
      showcase_consent: formData.get('showcase_consent') === 'on',
      turnstile_token: captchaToken,
    };
    track('signup_started', { plan: selectedPlan || 'starter' });

    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const json = await res.json();
    setLoading(false);

    if (!res.ok) {
      resetCaptcha();
      push(json.error ?? t('register_failed'), 'error');
      return;
    }

    track('signup_completed', { plan: selectedPlan || 'starter', seeded: Boolean(json.data?.seeded) });
    push(json.message ?? t('register_ok'));
    const email = String(formData.get('email') ?? '');
    sessionStorage.setItem('verify_email', email);
    router.push('/verify-email');
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input className="input" name="company_name" placeholder={t('ph_company')} required />
      <input className="input" name="shop_name" placeholder={t('ph_shop')} required />
      <input className="input" name="owner_name" placeholder={t('ph_owner')} required />
      <input
        className="input"
        name="phone"
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        maxLength={12}
        placeholder={t('ph_phone')}
        value={formatThaiPhone(phone)}
        onChange={(e) => setPhone(normalizeThaiPhoneDigits(e.target.value))}
        required
      />
      <input className="input" type="email" name="email" placeholder={t('field_email')} required />
      <input className="input" type="password" name="password" placeholder={t('field_password')} required />
      <select className="input" name="business_category" defaultValue="">
        <option value="">{t('category_placeholder')}</option>
        {BUSINESS_CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {t(c.labelKey)}
          </option>
        ))}
      </select>
      <label className="flex items-start gap-2 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/60 px-3 py-2 text-xs text-slate-600">
        <input type="checkbox" name="showcase_consent" className="mt-0.5" />
        <span>
          {t('showcase_consent')}
        </span>
      </label>
      <input type="hidden" name="plan_name" value={selectedPlan} />
      <input type="hidden" name="form_token" value={formToken} />
      {/* Honeypot: off-screen, skipped by keyboard, screen readers and autofill. A filled value = bot. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          {t('honeypot_label')}
          <input type="text" name="company_website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      {TURNSTILE_SITE_KEY ? (
        <>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
            onReady={renderCaptcha}
          />
          <div ref={captchaBox} />
        </>
      ) : null}
      <button disabled={loading || (Boolean(TURNSTILE_SITE_KEY) && !captchaToken)} className="btn-primary w-full" type="submit">
        {loading ? t('registering') : TURNSTILE_SITE_KEY && !captchaToken ? t('checking_security') : t('sign_up')}
      </button>
    </form>
  );
}
