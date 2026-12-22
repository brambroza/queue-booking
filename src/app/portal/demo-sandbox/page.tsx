'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  List,
  ListItem,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import PlayCircleRoundedIcon from '@mui/icons-material/PlayCircleRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import QrCode2RoundedIcon from '@mui/icons-material/QrCode2Rounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { formatDateTime } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { DemoLineExperiencePanel } from '@/components/demo/demo-line-experience-panel';
import { drawDemoSlipPng } from '@/lib/demo/slip-image';
import { SCENARIO_LIST } from '@/lib/demo/scenarios';
import { normalizeBusinessType, type BusinessType } from '@/lib/line/rich-menu/business-types';

/** Picker cards: one per business type, in `BUSINESS_TYPES` order. */
const options: Array<{ value: BusinessType; icon: string }> = SCENARIO_LIST.map((sc) => ({
  value: sc.type,
  icon: sc.icon,
}));

/**
 * Portal demo sandbox: pick a business type, choose with/without payment,
 * then seed (or re-seed) the shop's demo data.
 */
export default function DemoSandboxPage() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalAdmin');
  const { t: ts } = useTranslation('portalSettings');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [businessType, setBusinessType] = useState<BusinessType>('salon');
  const [withPayment, setWithPayment] = useState(true);
  const [shop, setShop] = useState<{ name?: string; demo_mode_enabled?: boolean; shop_key?: string } | null>(null);
  const [session, setSession] = useState<{ business_type?: string; reset_count?: number; started_at?: string; checklist?: Record<string, boolean> } | null>(null);
  const [hasDemoData, setHasDemoData] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [keepBranches, setKeepBranches] = useState(true);
  const [keepServices, setKeepServices] = useState(true);
  const [keepResources, setKeepResources] = useState(true);
  const [checklist, setChecklist] = useState<Record<string, boolean>>({
    dashboard: false,
    create_booking: false,
    call_queue: false,
    payment_qr: false,
    payment_slip: false,
    signage: false,
    mock_chat: false,
    connect_line: false,
  });

  const selected = useMemo(() => options.find((o) => o.value === businessType), [businessType]);
  /** Business type name in the display language (texts shared with the settings screens). */
  const typeName = (type: BusinessType): string => ts(`biz.${type}`);
  const paymentLabel = withPayment ? t('demo.pay_yes') : t('demo.pay_no');

  async function load() {
    setLoading(true);
    const res = await fetch('/api/demo-sandbox', { cache: 'no-store' });
    const json = await res.json();
    setLoading(false);
    if (!res.ok) return push(json.error ?? t('demo.load_failed'), 'error');
    setShop(json.data?.shop ?? null);
    setSession(json.data?.session ?? null);
    setHasDemoData(Boolean(json.data?.has_demo_data));
    setChecklist({
      dashboard: Boolean(json.data?.session?.checklist?.dashboard),
      create_booking: Boolean(json.data?.session?.checklist?.create_booking),
      call_queue: Boolean(json.data?.session?.checklist?.call_queue),
      payment_qr: Boolean(json.data?.session?.checklist?.payment_qr),
      payment_slip: Boolean(json.data?.session?.checklist?.payment_slip),
      signage: Boolean(json.data?.session?.checklist?.signage),
      mock_chat: Boolean(json.data?.session?.checklist?.mock_chat),
      connect_line: Boolean(json.data?.session?.checklist?.connect_line),
    });
    // Stored value may be a legacy key (`barber`), so normalize before preselecting;
    // a shop with no demo yet starts on its own business type.
    const stored = normalizeBusinessType(
      json.data?.shop?.demo_business_type ?? json.data?.session?.business_type ?? json.data?.shop?.business_type,
    );
    if (stored) setBusinessType(stored);
  }

  useEffect(() => {
    void load();
  }, []);

  async function runAction(action: 'create' | 'reset' | 'disable') {
    if (action === 'reset') {
      const ok = await confirm({
        tone: 'warning',
        title: t('demo.reset_title'),
        description: t('demo.reset_desc'),
        context: selected ? { primary: `${selected.icon} ${typeName(selected.value)}`, secondary: paymentLabel, avatar: 'DEMO', avatarSquare: true } : undefined,
        confirmLabel: t('demo.reset_confirm'),
      });
      if (!ok) return;
    }
    setSaving(true);
    const res = await fetch('/api/demo-sandbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, business_type: businessType, with_payment: withPayment }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) return push(json.error ?? t('demo.action_failed'), 'error');
    push(action === 'create' ? t('demo.created') : action === 'reset' ? t('demo.reset_done') : t('demo.disabled'));
    await load();
  }

  async function runDemoAction(action: 'create_booking' | 'call_next' | 'send_mock', messageText?: string, direction?: 'customer' | 'bot' | 'system') {
    setSaving(true);
    const res = await fetch('/api/demo-sandbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, message_text: messageText, direction }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) return push(json.error ?? t('demo.action_failed'), 'error');
    if (action === 'call_next') {
      if (json.data?.called) push(t('demo.called', undefined, { queue: json.data.queue_number }));
      else push(t('demo.no_waiting'), 'info');
    }
    if (action === 'create_booking') push(t('demo.booking_created'));
    if (action === 'send_mock') push(t('demo.mock_sent'));
    await load();
  }

  /** QR path: one call, booking comes back paid. Nothing is charged. */
  async function runQrPaymentDemo() {
    setSaving(true);
    try {
      const res = await fetch('/api/demo-sandbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'demo_pay_qr' }),
      });
      const json = await res.json();
      if (!res.ok) return push(json.error ?? t('demo.pay_sim_failed'), 'error');
      push(t('demo.qr_paid', undefined, { queue: json.data?.queue_number ?? '-', amount: json.data?.amount ?? 0 }));
      await saveChecklist({ ...checklist, payment_qr: true });
      await load();
    } catch (e) {
      push(e instanceof Error ? e.message : t('demo.pay_sim_failed'), 'error');
    } finally {
      setSaving(false);
    }
  }

  /** Transfer path: draw a demo slip, upload it, land it in the real review queue. */
  async function runSlipPaymentDemo() {
    setSaving(true);
    try {
      // Ask which booking the server will pick first, so the drawn slip shows
      // the amount that booking actually owes.
      const targetRes = await fetch('/api/demo-sandbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'demo_payment_target' }),
      });
      const targetJson = await targetRes.json();
      if (!targetRes.ok) return push(targetJson.error ?? t('demo.no_unpaid'), 'error');

      // The drawn slip imitates a Thai bank slip, so its texts and formats stay Thai.
      const blob = await drawDemoSlipPng({
        shopName: shop?.name ?? 'ร้านตัวอย่าง',
        amountLabel: Number(targetJson.data?.amount ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        timestampLabel: new Date().toLocaleString('th-TH'),
      });
      const form = new FormData();
      form.append('action', 'demo_upload_slip');
      form.append('file', new File([blob], 'demo-slip.png', { type: 'image/png' }));

      const res = await fetch('/api/demo-sandbox', { method: 'POST', body: form });
      const json = await res.json();
      if (!res.ok) return push(json.error ?? t('demo.slip_sim_failed'), 'error');
      push(t('demo.slip_sent', undefined, { queue: json.data?.queue_number ?? '-' }));
      await saveChecklist({ ...checklist, payment_slip: true });
      await load();
    } catch (e) {
      push(e instanceof Error ? e.message : t('demo.slip_sim_failed'), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function saveChecklist(next: Record<string, boolean>) {
    setChecklist(next);
    const res = await fetch('/api/demo-sandbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_checklist', checklist: next }),
    });
    const json = await res.json();
    if (!res.ok) push(json.error ?? t('demo.checklist_failed'), 'error');
  }

  async function convertToReal() {
    setSaving(true);
    const res = await fetch('/api/demo-sandbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'convert_to_real',
        keep_branches: keepBranches,
        keep_services: keepServices,
        keep_resources: keepResources,
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) return push(json.error ?? t('demo.convert_failed'), 'error');
    push(t('demo.converted'));
    setConvertOpen(false);
    await load();
  }

  return (
    <Stack spacing={2.5}>
      <Card
        sx={{
          borderRadius: 2,
          border: '1px solid',
          borderColor: 'divider',
          boxShadow: 'none',
          background: 'linear-gradient(135deg,#ffffff 0%,#f8fbf8 100%)',
        }}
      >
        <CardContent>
          <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" spacing={2.5}>
            <Box>
              <Chip
                label={t('demo.mode_chip')}
                size="small"
                sx={{ mb: 1, bgcolor: '#EAF3DE', color: '#0a7043', fontWeight: 700, letterSpacing: 0.3 }}
              />
              <Typography variant="h5" fontWeight={800}>{t('demo.title')}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 620 }}>
                {t('demo.intro')}
              </Typography>
              {shop?.name ? (
                <Chip
                  sx={{ mt: 1.2, borderRadius: 1.5 }}
                  variant="outlined"
                  label={t('demo.shop_chip', undefined, { name: shop.name })}
                />
              ) : null}
            </Box>
            <Stack direction="row" spacing={1} flexWrap="wrap" alignItems="flex-start">
              <Button
                component={Link}
                href="/portal/line-settings"
                variant="contained"
                startIcon={<LinkRoundedIcon />}
                sx={{ borderRadius: 1.5 }}
              >
                {t('demo.banner_connect')}
              </Button>
              <Button component={Link} href="/portal/onboarding/line-setup" variant="outlined" sx={{ borderRadius: 1.5 }}>
                {t('demo.setup_liff')}
              </Button>
              <Button component={Link} href="/portal/rich-menu-guide" variant="outlined" sx={{ borderRadius: 1.5 }}>
                {t('demo.rich_menu_guide')}
              </Button>
              <Button variant="outlined" color="success" onClick={() => setConvertOpen(true)} sx={{ borderRadius: 1.5 }}>
                {t('demo.keep_as_real')}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Alert
        severity="info"
        sx={{
          borderRadius: 2,
          border: '1px solid',
          borderColor: '#d8e8ff',
          bgcolor: '#f7fbff',
        }}
      >
        {t('demo.banner_body')}
      </Alert>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Card sx={{ borderRadius: 2, border: '1px solid', borderColor: 'divider', boxShadow: 'none', height: '100%' }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={700}>{t('demo.step1')}</Typography>
              <Typography variant="body2" color="text.secondary" mb={1.8}>
                {t('demo.step1_hint', undefined, { type: typeName(businessType) })}
              </Typography>
              <Box
                role="radiogroup"
                aria-label={t('sales.col_business')}
                sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)' }, gap: 1 }}
              >
                {options.map((o) => {
                  const active = o.value === businessType;
                  return (
                    <Box
                      key={o.value}
                      role="radio"
                      aria-checked={active}
                      tabIndex={0}
                      onClick={() => setBusinessType(o.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setBusinessType(o.value);
                        }
                      }}
                      sx={{
                        p: 1.2,
                        borderRadius: 1.5,
                        cursor: 'pointer',
                        border: '2px solid',
                        borderColor: active ? 'success.main' : 'divider',
                        bgcolor: active ? 'rgba(10,112,67,0.06)' : 'background.paper',
                        textAlign: 'center',
                        minHeight: 72,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 0.4,
                      }}
                    >
                      <Typography fontSize={26} lineHeight={1}>{o.icon}</Typography>
                      <Typography variant="caption" fontWeight={active ? 700 : 500}>{typeName(o.value)}</Typography>
                    </Box>
                  );
                })}
              </Box>

              <Typography variant="subtitle1" fontWeight={700} mt={2.4}>{t('demo.step2')}</Typography>
              <Typography variant="body2" color="text.secondary" mb={1.2}>
                {withPayment ? t('demo.step2_yes') : t('demo.step2_no')}
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                color="success"
                value={withPayment ? 'yes' : 'no'}
                onChange={(_, v: 'yes' | 'no' | null) => {
                  if (v) setWithPayment(v === 'yes');
                }}
              >
                <ToggleButton value="yes" sx={{ px: 2 }}>{t('demo.pay_yes')}</ToggleButton>
                <ToggleButton value="no" sx={{ px: 2 }}>{t('demo.pay_no')}</ToggleButton>
              </ToggleButtonGroup>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} mt={2.2}>
                <Button
                  variant="contained"
                  disabled={saving}
                  startIcon={<PlayCircleRoundedIcon />}
                  sx={{ borderRadius: 1.5 }}
                  onClick={() => void runAction('create')}
                >
                  {t('demo.step3')}
                </Button>
                <Button
                  variant="outlined"
                  color="warning"
                  disabled={saving || !hasDemoData}
                  startIcon={<RestartAltRoundedIcon />}
                  sx={{ borderRadius: 1.5 }}
                  onClick={() => void runAction('reset')}
                >
                  {t('demo.reset')}
                </Button>
                <Button
                  variant="outlined"
                  color="error"
                  disabled={saving}
                  sx={{ borderRadius: 1.5 }}
                  onClick={() => void runAction('disable')}
                >
                  {t('demo.disable')}
                </Button>
              </Stack>

              <Stack direction="row" spacing={1} mt={2.2} flexWrap="wrap">
                <Button component={Link} href="/portal/queue-board" variant="text">{t('demo.open', undefined, { name: t('demo.name_queue_board') })}</Button>
                <Button component={Link} href="/portal/queue-display" variant="text">{t('demo.open', undefined, { name: t('demo.name_signage') })}</Button>
                <Button component={Link} href="/portal/dashboard" variant="text">{t('demo.open', undefined, { name: t('demo.name_dashboard') })}</Button>
                {shop?.shop_key ? <Button component={Link} href={`/display/${encodeURIComponent(shop.shop_key)}`} variant="text">{t('demo.open', undefined, { name: t('demo.name_public_display') })}</Button> : null}
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} mt={1.5}>
                <Button sx={{ borderRadius: 1.5 }} variant="outlined" disabled={saving} onClick={() => void runDemoAction('create_booking')}>{t('demo.act_create_booking')}</Button>
                <Button sx={{ borderRadius: 1.5 }} variant="outlined" disabled={saving} onClick={() => void runDemoAction('call_next')}>{t('demo.act_call_next')}</Button>
                <Button sx={{ borderRadius: 1.5 }} variant="outlined" disabled={saving} onClick={() => void runDemoAction('send_mock')}>{t('demo.act_send_mock')}</Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 7 }}>
          <Card sx={{ borderRadius: 2, border: '1px solid', borderColor: 'divider', boxShadow: 'none', height: '100%' }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={700}>{t('demo.pay_title')}</Typography>
              <Typography variant="body2" color="text.secondary" mb={1.6}>
                {t('demo.pay_intro')}
              </Typography>

              <Stack spacing={1.2}>
                <Box sx={{ p: 1.4, borderRadius: 1.5, border: '1px solid #e8edf3', bgcolor: '#f8fafc' }}>
                  <Typography variant="subtitle2" fontWeight={700}>{t('demo.pay_qr_title')}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block" mb={1}>
                    {t('demo.pay_qr_desc')}
                  </Typography>
                  <Button
                    variant="outlined"
                    disabled={saving || !hasDemoData}
                    startIcon={<QrCode2RoundedIcon />}
                    sx={{ borderRadius: 1.5 }}
                    onClick={() => void runQrPaymentDemo()}
                  >
                    {t('demo.pay_qr_button')}
                  </Button>
                </Box>

                <Box sx={{ p: 1.4, borderRadius: 1.5, border: '1px solid #e8edf3', bgcolor: '#f8fafc' }}>
                  <Typography variant="subtitle2" fontWeight={700}>{t('demo.pay_slip_title')}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block" mb={1}>
                    {t('demo.pay_slip_desc')}
                  </Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                    <Button
                      variant="outlined"
                      disabled={saving || !hasDemoData}
                      startIcon={<ReceiptLongRoundedIcon />}
                      sx={{ borderRadius: 1.5 }}
                      onClick={() => void runSlipPaymentDemo()}
                    >
                      {t('demo.pay_slip_button')}
                    </Button>
                    <Button component={Link} href="/portal/payment-verification" variant="text" sx={{ borderRadius: 1.5 }}>
                      {t('demo.go_slip_inbox')}
                    </Button>
                  </Stack>
                </Box>
              </Stack>

              <Alert severity="info" sx={{ mt: 1.6, borderRadius: 1.5 }}>
                {t('demo.real_payment')}{' '}
                <Link href="/portal/payment-settings">{t('demo.payment_settings')}</Link>
              </Alert>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 5 }}>
          <Card sx={{ borderRadius: 2, border: '1px solid', borderColor: 'divider', boxShadow: 'none', height: '100%' }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={700}>{t('demo.checklist_title')}</Typography>
              <List dense>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.dashboard} onChange={(e) => void saveChecklist({ ...checklist, dashboard: e.target.checked })} />} label={t('demo.ck_dashboard')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.create_booking} onChange={(e) => void saveChecklist({ ...checklist, create_booking: e.target.checked })} />} label={t('demo.ck_create_booking')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.call_queue} onChange={(e) => void saveChecklist({ ...checklist, call_queue: e.target.checked })} />} label={t('demo.ck_call_queue')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.payment_qr} onChange={(e) => void saveChecklist({ ...checklist, payment_qr: e.target.checked })} />} label={t('demo.ck_payment_qr')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.payment_slip} onChange={(e) => void saveChecklist({ ...checklist, payment_slip: e.target.checked })} />} label={t('demo.ck_payment_slip')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.signage} onChange={(e) => void saveChecklist({ ...checklist, signage: e.target.checked })} />} label={t('demo.ck_signage')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.mock_chat} onChange={(e) => void saveChecklist({ ...checklist, mock_chat: e.target.checked })} />} label={t('demo.ck_mock_chat')} /></ListItem>
                <ListItem sx={{ px: 0 }}><FormControlLabel control={<Checkbox checked={checklist.connect_line} onChange={(e) => void saveChecklist({ ...checklist, connect_line: e.target.checked })} />} label={t('demo.ck_connect_line')} /></ListItem>
              </List>
              <Box sx={{ mt: 1.2, p: 1.3, borderRadius: 1.5, bgcolor: '#f8fafc', border: '1px solid #e8edf3' }}>
                <Typography variant="caption" color="text.secondary" display="block">
                  {t('showcase.status')} {loading ? t('sales.loading') : hasDemoData ? t('demo.ready') : t('demo.no_data')}
                </Typography>
                {session?.started_at ? (
                  <Typography variant="caption" color="text.secondary" display="block">
                    {t('demo.started_at')} {lang === 'th' ? new Date(session.started_at).toLocaleString('th-TH') : formatDateTime(session.started_at, lang)}
                  </Typography>
                ) : null}
                <Typography variant="caption" color="text.secondary" display="block">
                  {t('demo.reset_count', undefined, { count: session?.reset_count ?? 0 })}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  {t('sales.col_business')}: {selected ? `${selected.icon} ${typeName(selected.value)}` : '-'}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Card sx={{ borderRadius: 2, border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
        <CardContent sx={{ p: { xs: 1.2, md: 2 } }}>
          <DemoLineExperiencePanel />
        </CardContent>
      </Card>

      <Dialog open={convertOpen} onClose={() => setConvertOpen(false)}>
        <DialogTitle>{t('demo.convert_title')}</DialogTitle>
        <DialogContent>
          <Stack spacing={1} mt={0.5}>
            <Typography variant="body2" color="text.secondary">{t('demo.convert_intro')}</Typography>
            <FormControlLabel control={<Checkbox checked={keepBranches} onChange={(e) => setKeepBranches(e.target.checked)} />} label={t('demo.keep_branches')} />
            <FormControlLabel control={<Checkbox checked={keepServices} onChange={(e) => setKeepServices(e.target.checked)} />} label={t('demo.keep_services')} />
            <FormControlLabel control={<Checkbox checked={keepResources} onChange={(e) => setKeepResources(e.target.checked)} />} label={t('demo.keep_resources')} />
            <Alert severity="warning">{t('demo.convert_warning')}</Alert>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConvertOpen(false)}>{t('upgrade.cancel')}</Button>
          <Button variant="contained" color="success" disabled={saving} onClick={() => void convertToReal()}>
            {t('demo.convert_confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
