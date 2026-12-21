'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Link as MLink,
  Paper,
  Slide,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import CookieRoundedIcon from '@mui/icons-material/CookieRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import {
  ACCEPT_ALL,
  REJECT_ALL,
  getConsent,
  saveConsent,
} from '@/lib/consent/cookie-consent';
import { useTranslation } from '@/lib/i18n/useTranslation';

const PRIVACY_HREF = '/privacy';

/** path ที่ไม่ต้องแสดง banner (embedded / signage) */
const HIDDEN_PREFIXES = ['/liff', '/display'];

type Prefs = { analytics: boolean; marketing: boolean };

/** Cookie categories of the settings dialog; texts are `cookie_<key>_title` / `_desc` in `portalShell`. */
const categories: Array<{ key: keyof Prefs | 'necessary'; locked?: boolean }> = [
  { key: 'necessary', locked: true },
  { key: 'analytics' },
  { key: 'marketing' },
];

export function CookieConsent() {
  const pathname = usePathname();
  const { t } = useTranslation('portalShell');
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>({ analytics: false, marketing: false });

  useEffect(() => {
    // แสดงเฉพาะเมื่อยังไม่เคยเลือก consent
    if (!getConsent()) setOpen(true);
  }, []);

  const hidden = HIDDEN_PREFIXES.some((p) => pathname.startsWith(p));
  if (hidden) return null;

  function acceptAll() {
    saveConsent(ACCEPT_ALL);
    setOpen(false);
    setSettingsOpen(false);
  }

  function rejectAll() {
    saveConsent(REJECT_ALL);
    setOpen(false);
    setSettingsOpen(false);
  }

  function savePrefs() {
    saveConsent({ necessary: true, ...prefs });
    setOpen(false);
    setSettingsOpen(false);
  }

  function openSettings() {
    const current = getConsent();
    setPrefs({
      analytics: current?.analytics ?? false,
      marketing: current?.marketing ?? false,
    });
    setSettingsOpen(true);
  }

  if (!open && !settingsOpen) return null;

  return (
    <>
      <Slide direction="up" in={open && !settingsOpen} mountOnEnter unmountOnExit>
        <Box
          sx={{
            position: 'fixed',
            zIndex: (theme) => theme.zIndex.snackbar + 1,
            left: { xs: 12, sm: 16 },
            right: { xs: 12, sm: 16 },
            bottom: { xs: 12, sm: 16 },
            display: 'flex',
            justifyContent: { xs: 'stretch', md: 'flex-start' },
          }}
        >
          <Paper
            elevation={0}
            sx={{
              width: '100%',
              maxWidth: 460,
              p: { xs: 2.25, sm: 2.75 },
              borderRadius: 3,
              border: '1px solid',
              borderColor: 'divider',
              boxShadow: 'var(--shadow-pop)',
              bgcolor: (theme) =>
                theme.palette.mode === 'dark' ? 'rgba(20,26,36,0.92)' : 'rgba(255,255,255,0.96)',
              backdropFilter: 'blur(10px)',
            }}
          >
            <Stack direction="row" spacing={1.5} alignItems="flex-start">
              <Box
                sx={{
                  flexShrink: 0,
                  width: 40,
                  height: 40,
                  borderRadius: 2,
                  display: 'grid',
                  placeItems: 'center',
                  bgcolor: (theme) => `${theme.palette.primary.main}22`,
                  color: 'primary.main',
                }}
              >
                <CookieRoundedIcon fontSize="small" />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography fontWeight={800} sx={{ fontSize: 15 }}>
                  {t('cookie_banner_title')}
                </Typography>
                {/* Phones get one short line so the banner does not cover half the screen; the full text stays from sm up. */}
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.6, display: { xs: 'block', sm: 'none' } }}>
                  {t('cookie_banner_short')}{' '}
                  <MLink component={Link} href={PRIVACY_HREF} underline="hover" sx={{ fontWeight: 600 }}>
                    {t('cookie_policy_short')}
                  </MLink>
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.7, display: { xs: 'none', sm: 'block' } }}>
                  {t('cookie_banner_long')}{' '}
                  <MLink component={Link} href={PRIVACY_HREF} underline="hover" sx={{ fontWeight: 600 }}>
                    {t('cookie_policy_long')}
                  </MLink>
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ mt: { xs: 1.5, sm: 2.25 } }} alignItems="center">
              <Button
                onClick={openSettings}
                variant="text"
                color="inherit"
                startIcon={<TuneRoundedIcon />}
                size="small"
                sx={{ color: 'text.secondary', flexShrink: 0 }}
              >
                {t('cookie_settings')}
              </Button>
              <Box sx={{ flex: 1 }} />
              <Button onClick={rejectAll} variant="outlined" size="small" sx={{ flexShrink: 0 }}>
                {t('cookie_reject')}
              </Button>
              <Button onClick={acceptAll} variant="contained" size="small" sx={{ flexShrink: 0 }}>
                {t('cookie_accept_all')}
              </Button>
            </Stack>
          </Paper>
        </Box>
      </Slide>

      <Dialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        maxWidth="xs"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        <DialogTitle sx={{ pr: 6, fontWeight: 800 }}>
          {t('cookie_settings_title')}
          <IconButton
            onClick={() => setSettingsOpen(false)}
            sx={{ position: 'absolute', right: 12, top: 12 }}
            aria-label={t('close')}
          >
            <CloseRoundedIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={0.5} divider={<Divider flexItem />}>
            {categories.map((c) => {
              const checked = c.locked ? true : prefs[c.key as keyof Prefs];
              return (
                <Stack
                  key={c.key}
                  direction="row"
                  spacing={1.5}
                  alignItems="flex-start"
                  justifyContent="space-between"
                  sx={{ py: 1.5 }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography fontWeight={700} sx={{ fontSize: 14.5 }}>
                      {t(`cookie_${c.key}_title`)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.3, lineHeight: 1.6 }}>
                      {t(`cookie_${c.key}_desc`)}
                    </Typography>
                  </Box>
                  <Switch
                    checked={checked}
                    disabled={c.locked}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, [c.key]: e.target.checked }))
                    }
                    edge="end"
                  />
                </Stack>
              );
            })}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2, gap: 1 }}>
          <Button onClick={rejectAll} variant="text" color="inherit" sx={{ color: 'text.secondary' }}>
            {t('cookie_reject_all')}
          </Button>
          <Box sx={{ flex: 1 }} />
          <Button onClick={savePrefs} variant="outlined">
            {t('cookie_save')}
          </Button>
          <Button onClick={acceptAll} variant="contained">
            {t('cookie_accept_all')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
