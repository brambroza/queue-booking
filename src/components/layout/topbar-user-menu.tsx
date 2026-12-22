'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, Drawer } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { ColorModeToggle } from '@/components/theme/color-mode-toggle';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { LanguageSwitch } from '@/components/layout/language-switch';

type Props = {
  initialName?: string | null;
  email?: string | null;
  appVersion: string;
};

function initials(name?: string | null, email?: string | null) {
  const raw = (name || email || 'U').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return raw.slice(0, 2).toUpperCase();
}

/**
 * Avatar button in the topbar that opens the profile drawer (name / phone /
 * app version / logout). On phones the drawer also hosts the color-mode and
 * language toggles, which the topbar hides below the `sm` breakpoint.
 */
export function TopbarUserMenu({ initialName, email, appVersion }: Props) {
  const router = useRouter();
  const { push } = useToast();
  const { t } = useTranslation('portalShell');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(initialName ?? '');
  const [phone, setPhone] = useState('');

  const avatarText = useMemo(() => initials(name, email), [name, email]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const res = await fetch('/api/me-profile', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return;
      setName(json.data?.full_name ?? initialName ?? '');
      setPhone(json.data?.phone ?? '');
    })();
  }, [open, initialName]);

  async function saveProfile() {
    if (!name.trim()) return push(t('name_required'), 'error');
    setSaving(true);
    const res = await fetch('/api/me-profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name: name.trim(), phone: phone.trim() || null }),
    }).catch(() => null);
    if (!res) {
      setSaving(false);
      push(t('network_error'), 'error');
      return;
    }
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return push(json.error ?? t('profile_save_failed'), 'error');
    push(t('profile_saved'));
    router.refresh();
  }

  async function logout() {
    const res = await fetch('/api/auth/logout', { method: 'POST' });
    if (!res.ok) return push(t('logout_failed'), 'error');
    router.replace('/login');
  }

  return (
    <>
      <button
        className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-200 bg-surface text-xs font-semibold text-content"
        onClick={() => setOpen(true)}
        aria-label={t('user_menu')}
      >
        {avatarText}
      </button>
      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        PaperProps={{
          sx: {
            width: { xs: '100%', sm: 448 },
            maxWidth: '100%',
            p: 2.5,
            pb: 'calc(20px + env(safe-area-inset-bottom))',
          },
        }}
      >
        <div className="mb-4 flex items-center justify-between border-b pb-3">
          <h4 className="text-lg font-semibold">{t('my_profile')}</h4>
          <button className="btn-outline" onClick={() => setOpen(false)}>{t('close')}</button>
        </div>
        <div className="space-y-4">
          <div className="rounded-xl border bg-surface-soft p-3">
            <p className="text-xs text-muted">{t('signed_in_as')}</p>
            <p className="text-sm font-medium">{email ?? '-'}</p>
          </div>
          {/* Phone-only: toggles that the topbar hides below `sm`. */}
          <Box
            sx={{
              display: { xs: 'flex', sm: 'none' },
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              borderRadius: 3,
              border: '1px solid',
              borderColor: 'divider',
              p: 1.5,
            }}
          >
            <span className="text-sm text-muted">{t('display_language')}</span>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <ColorModeToggle />
              <LanguageSwitch />
            </Box>
          </Box>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">{t('field_name')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">{t('field_phone')}</span>
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('optional')} />
          </label>
          <div className="rounded-xl border bg-surface p-3 text-sm">
            <p className="text-muted">{t('app_version')}</p>
            <p className="font-medium">{appVersion}</p>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <button className="btn-primary" onClick={() => void saveProfile()} disabled={saving}>
              {saving ? t('saving') : t('save_profile')}
            </button>
            <button className="btn-outline" onClick={() => void logout()}>{t('logout')}</button>
          </div>
        </div>
      </Drawer>
    </>
  );
}
