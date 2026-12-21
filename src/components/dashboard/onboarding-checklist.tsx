'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Box, Button, Card, CardContent, Chip, LinearProgress, Stack, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';

type Step = { key: string; done: boolean };

type Status = {
  steps: Step[];
  completed: number;
  total: number;
  shop_key: string | null;
};

/** Where each setup step is done; its texts are `setup_<key>_title | _hint | _cta` in `portalOps`. */
const STEP_COPY: Record<string, { href: string }> = {
  branch: {
    href: '/portal/branches',
  },
  service: {
    href: '/portal/services',
  },
  working_hours: {
    href: '/portal/working-hours',
  },
  line: {
    href: '/portal/onboarding/line-setup',
  },
  first_booking: {
    href: '/portal/bookings',
  },
};

/**
 * Activation checklist shown until a shop is fully set up. A new shop lands on
 * a dashboard of zeros with no indication of what to do next; this replaces
 * that with the specific next action and where to take it.
 */
export function OnboardingChecklist() {
  const { t } = useTranslation('portalOps');
  const [status, setStatus] = useState<Status | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(window.localStorage.getItem('qb-onboarding-dismissed') === '1');

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/onboarding-status', { cache: 'no-store' });
        const body = (await res.json()) as { data: Status | null };
        if (!cancelled && res.ok) setStatus(body.data);
      } catch {
        // Checklist is a hint, not a blocker — stay silent on failure.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status || dismissed) return null;

  const complete = status.completed >= status.total;
  if (complete) return null;

  const nextStep = status.steps.find((s) => !s.done);
  const progress = Math.round((status.completed / status.total) * 100);

  function dismiss() {
    window.localStorage.setItem('qb-onboarding-dismissed', '1');
    setDismissed(true);
  }

  return (
    <Card variant="outlined" sx={{ borderRadius: 3 }}>
      <CardContent>
        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={1}>
          <Box>
            <Typography variant="h6" fontWeight={700}>
              {t('setup_title')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('setup_progress', undefined, { done: status.completed, total: status.total })}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} alignItems="center">
            {nextStep && (
              <Button component={Link} href={STEP_COPY[nextStep.key]?.href ?? '/portal'} variant="contained" size="small">
                {STEP_COPY[nextStep.key] ? t(`setup_${nextStep.key}_cta`) : t('setup_continue')}
              </Button>
            )}
            <Button size="small" color="inherit" onClick={dismiss}>
              {t('setup_hide')}
            </Button>
          </Stack>
        </Stack>

        <LinearProgress variant="determinate" value={progress} sx={{ mt: 2, height: 6, borderRadius: 3 }} />

        <Stack spacing={1.25} sx={{ mt: 2 }}>
          {status.steps.map((step) => {
            const copy = STEP_COPY[step.key];
            if (!copy) return null;
            return (
              <Stack key={step.key} direction="row" spacing={1.25} alignItems="flex-start">
                {step.done ? (
                  <CheckCircleRoundedIcon color="success" sx={{ fontSize: 20, mt: '2px' }} />
                ) : (
                  <RadioButtonUncheckedRoundedIcon sx={{ fontSize: 20, mt: '2px', color: 'text.disabled' }} />
                )}
                <Box sx={{ flex: 1 }}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Typography variant="body2" fontWeight={600} sx={{ opacity: step.done ? 0.6 : 1 }}>
                      {t(`setup_${step.key}_title`)}
                    </Typography>
                    {!step.done && step.key === 'working_hours' && (
                      <Chip label={t('setup_required')} size="small" color="warning" variant="outlined" />
                    )}
                  </Stack>
                  {!step.done && (
                    <Typography variant="caption" color="text.secondary">
                      {t(`setup_${step.key}_hint`)}{' '}
                      <Box component={Link} href={copy.href} sx={{ color: 'primary.main', fontWeight: 600 }}>
                        {t(`setup_${step.key}_cta`)}
                      </Box>
                    </Typography>
                  )}
                </Box>
              </Stack>
            );
          })}
        </Stack>
      </CardContent>
    </Card>
  );
}
