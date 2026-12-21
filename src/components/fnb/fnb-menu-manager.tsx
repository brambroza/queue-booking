'use client';

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Drawer,
  FormControlLabel,
  IconButton,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ImageUploader } from '@/components/forms/image-uploader';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import { formatMoney } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { FnbOptionsCard } from '@/components/fnb/fnb-options-card';
import { FnbEmenuLinkCard, type EmenuSignInfo } from '@/components/fnb/fnb-emenu-link-card';

type MenuItem = {
  id: string;
  category: string;
  item_name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  is_available: boolean;
  active: boolean;
  sort_order: number;
  /** Menu badges; absent before migration 202611300001. */
  is_recommended?: boolean | null;
  is_bestseller?: boolean | null;
  /** Carries "ขายดี" from sales right now (shop switch on); never stored. */
  auto_bestseller?: boolean;
};

type Access = {
  fnb_enabled: boolean;
  plan_allowed: boolean;
  enabled: boolean;
  /** E-menu link for customers; absent on an older API. */
  emenu_url?: string | null;
  emenu_url_is_liff?: boolean;
  /** Shop name, logo and colour for the printable table sign. */
  emenu_sign?: EmenuSignInfo | null;
};

type Draft = {
  id: string | null;
  category: string;
  item_name: string;
  description: string;
  price: string;
  image_url: string;
  sort_order: string;
  active: boolean;
  is_recommended: boolean;
  is_bestseller: boolean;
};

const EMPTY_DRAFT: Draft = { id: null, category: '', item_name: '', description: '', price: '', image_url: '', sort_order: '0', active: true, is_recommended: false, is_bestseller: false };

/**
 * Portal: F&B on/off switch (Professional+) and the menu editor.
 * The switch saves on its own; menu rows save through the drawer.
 */
export function FnbMenuManager() {
  const { t, lang } = useTranslation('portalOps');
  // Read inside callbacks that must not change identity when texts reload.
  const tRef = useRef(t);
  tRef.current = t;
  const { push } = useToast();
  const confirm = useConfirm();
  const { openPaywall, openUpgrade } = useUpgrade();
  const [access, setAccess] = useState<Access | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSwitch, setSavingSwitch] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  const load = useCallback(async () => {
    setLoading(true);
    const [resAccess, resMenu] = await Promise.all([
      fetch('/api/fnb-settings', { cache: 'no-store' }),
      fetch('/api/fnb-menu', { cache: 'no-store' }),
    ]);
    const [a, m] = await Promise.all([resAccess.json(), resMenu.json()]);
    if (resAccess.ok) setAccess(a.data as Access);
    if (resMenu.ok) setItems((m.data ?? []) as MenuItem[]);
    else push(m.error ?? tRef.current('fnbm_load_failed'), 'error');
    setLoading(false);
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map<string, MenuItem[]>();
    for (const item of items) map.set(item.category, [...(map.get(item.category) ?? []), item]);
    return Array.from(map.entries());
  }, [items]);

  /** Commit-on-toggle, reverting if the server refuses (e.g. plan below Professional). */
  async function onToggleSwitch(next: boolean) {
    setSavingSwitch(true);
    const res = await fetch('/api/fnb-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fnb_enabled: next }),
    });
    const json = await res.json();
    setSavingSwitch(false);
    if (!res.ok) {
      const paywall = readPaywallDetail(res, json);
      if (paywall) return openPaywall(paywall);
      return push(json.error ?? t('fnb_save_settings_failed'), 'error');
    }
    setAccess((prev) => (prev ? { ...prev, fnb_enabled: next, enabled: next && prev.plan_allowed } : prev));
    push(next ? t('fnbm_switch_on') : t('fnbm_switch_off'));
  }

  function openCreate() {
    setDraft({ ...EMPTY_DRAFT, category: grouped[grouped.length - 1]?.[0] ?? t('fnbm_category_default') });
    setDrawerOpen(true);
  }

  function openEdit(item: MenuItem) {
    setDraft({
      id: item.id,
      category: item.category,
      item_name: item.item_name,
      description: item.description ?? '',
      price: String(item.price),
      image_url: item.image_url ?? '',
      sort_order: String(item.sort_order),
      active: item.active,
      is_recommended: item.is_recommended === true,
      is_bestseller: item.is_bestseller === true,
    });
    setDrawerOpen(true);
  }

  /** True once the database has the badge columns: every loaded item then carries them. */
  const badgesSupported = items.some((i) => i.is_recommended !== undefined);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const original = items.find((i) => i.id === draft.id);
    const res = await fetch('/api/fnb-menu', {
      method: draft.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: draft.id ?? undefined,
        category: draft.category,
        item_name: draft.item_name,
        description: draft.description,
        price: draft.price,
        image_url: draft.image_url,
        sort_order: draft.sort_order,
        active: draft.active,
        is_available: original?.is_available ?? true,
        // Sent when the database has the badge columns (any loaded item carries
        // them) or the owner ticked one; otherwise the request is as before.
        ...(badgesSupported || draft.is_recommended || draft.is_bestseller
          ? { is_recommended: draft.is_recommended, is_bestseller: draft.is_bestseller }
          : {}),
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) {
      const paywall = readPaywallDetail(res, json);
      if (paywall) return openPaywall(paywall);
      return push(json.error ?? t('fnbm_save_failed'), 'error');
    }
    push(json.warning ?? t('fnbm_saved'), json.warning ? 'info' : undefined);
    setDrawerOpen(false);
    await load();
  }

  /** "Sold out" for today — a one-tap action that stays available even on a lapsed plan. */
  async function onToggleAvailable(item: MenuItem, next: boolean) {
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, is_available: next } : i)));
    const res = await fetch('/api/fnb-menu', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, is_available: next }),
    });
    if (!res.ok) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, is_available: !next } : i)));
      const json = await res.json().catch(() => ({}));
      push((json as { error?: string }).error ?? t('save_failed'), 'error');
    }
  }

  async function onDelete(item: MenuItem) {
    const ok = await confirm({
      tone: 'error',
      title: t('fnbm_delete_title'),
      description: t('fnbm_delete_desc'),
      context: { primary: item.item_name, secondary: formatMoney(item.price, lang) },
      confirmLabel: t('fnbm_delete_confirm'),
    });
    if (!ok) return;
    const res = await fetch(`/api/fnb-menu?id=${item.id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok) return push(json.error ?? t('fnbm_delete_failed'), 'error');
    push(t('fnbm_deleted'));
    await load();
  }

  const locked = access ? !access.plan_allowed : false;

  return (
    <Stack spacing={2}>
      {locked ? (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" onClick={() => openUpgrade('portal')}>
              {t('view_plans')}
            </Button>
          }
        >
          {t('fnbm_locked')}
        </Alert>
      ) : null}

      <Card>
        <CardContent>
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(access?.fnb_enabled) && !locked}
                disabled={!access || savingSwitch || locked}
                onChange={(e: ChangeEvent<HTMLInputElement>) => void onToggleSwitch(e.target.checked)}
              />
            }
            label={t('fnbm_switch_label')}
          />
          <Typography variant="caption" color="text.secondary" display="block">
            {t('fnbm_switch_hint')}
          </Typography>
        </CardContent>
      </Card>

      {/* Optional switches (pre-order, pickup, pay in LIFF); hidden while F&B itself is off. */}
      <FnbOptionsCard masterOn={Boolean(access?.enabled) && !locked} />

      {/* E-menu link to copy; hidden while F&B itself is off. */}
      <FnbEmenuLinkCard masterOn={Boolean(access?.enabled) && !locked} url={access?.emenu_url ?? null} isLiff={access?.emenu_url_is_liff === true} sign={access?.emenu_sign ?? null} />

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
            <Box>
              <Typography variant="subtitle1" fontWeight={600}>{t('fnbm_list_title', undefined, { count: items.length })}</Typography>
              <Typography variant="caption" color="text.secondary">{t('fnbm_list_hint')}</Typography>
            </Box>
            <Button startIcon={<AddRoundedIcon />} variant="contained" onClick={openCreate} disabled={locked} sx={{ minHeight: { xs: 44, sm: 'auto' } }}>
              {t('fnbm_add')}
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {loading ? (
        <Typography color="text.secondary">{t('loading')}</Typography>
      ) : items.length === 0 ? (
        <EmptyState title={t('fnbm_empty_title')} description={t('fnbm_empty_desc')} />
      ) : (
        grouped.map(([category, list]) => (
          <Card key={category}>
            <CardContent>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>{category}</Typography>
              <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
                {list.map((item) => (
                  <Stack key={item.id} direction="row" alignItems="center" spacing={1.5} sx={{ py: 1.25 }}>
                    {item.image_url ? (
                      <Box component="img" src={item.image_url} alt="" sx={{ width: 48, height: 48, borderRadius: 1, objectFit: 'cover', flexShrink: 0 }} />
                    ) : null}
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Typography fontWeight={600} noWrap>{item.item_name}</Typography>
                        {item.is_bestseller ? <Chip size="small" color="error" label={t('fnbm_badge_best')} /> : null}
                        {item.auto_bestseller && !item.is_bestseller ? <Chip size="small" color="error" variant="outlined" label={t('fnbm_badge_best_auto')} /> : null}
                        {item.is_recommended ? <Chip size="small" color="primary" label={t('fnbm_badge_recommended')} /> : null}
                        {!item.active ? <Chip size="small" label={t('fnbm_badge_hidden')} /> : null}
                      </Stack>
                      <Typography variant="body2" color="text.secondary">{formatMoney(item.price, lang)}</Typography>
                    </Box>
                    <FormControlLabel
                      sx={{ m: 0 }}
                      control={<Switch size="small" checked={item.is_available} onChange={(e) => void onToggleAvailable(item, e.target.checked)} />}
                      label={<Typography variant="caption">{t('fnbm_available')}</Typography>}
                    />
                    <IconButton aria-label={t('edit')} onClick={() => openEdit(item)} disabled={locked}><EditOutlinedIcon fontSize="small" /></IconButton>
                    <IconButton aria-label={t('delete')} onClick={() => void onDelete(item)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                  </Stack>
                ))}
              </Stack>
            </CardContent>
          </Card>
        ))
      )}

      <Drawer anchor="right" open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        <Box component="form" onSubmit={onSubmit} sx={{ width: { xs: '100vw', sm: 420 }, p: 3 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">{draft.id ? t('fnbm_edit') : t('fnbm_add')}</Typography>
            <IconButton aria-label={t('close')} onClick={() => setDrawerOpen(false)}><CloseRoundedIcon /></IconButton>
          </Stack>
          <Stack spacing={2}>
            <TextField label={t('fnbm_f_name')} required value={draft.item_name} onChange={(e) => setDraft({ ...draft, item_name: e.target.value })} inputProps={{ maxLength: 120 }} />
            <TextField label={t('fnbm_f_category')} required value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} helperText={t('fnbm_f_category_hint')} inputProps={{ maxLength: 60 }} />
            <TextField label={t('fnbm_f_price')} required type="number" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} inputProps={{ min: 0, step: '0.01' }} />
            <TextField label={t('fnbm_f_desc')} multiline minRows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} inputProps={{ maxLength: 500 }} />
            <TextField label={t('fnbm_f_sort')} type="number" value={draft.sort_order} onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })} inputProps={{ min: 0 }} helperText={t('fnbm_f_sort_hint')} />
            <ImageUploader
              kind="menu"
              value={draft.image_url ? [draft.image_url] : []}
              onChange={(next) => setDraft({ ...draft, image_url: next[0] ?? '' })}
              label={t('fnbm_f_image')}
              hint={t('fnbm_f_image_hint')}
            />
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{t('fnbm_badges')}</Typography>
              <Stack direction="row" spacing={2} flexWrap="wrap">
                <FormControlLabel control={<Switch checked={draft.is_recommended} onChange={(e) => setDraft({ ...draft, is_recommended: e.target.checked })} />} label={t('fnbm_badge_recommended')} />
                <FormControlLabel control={<Switch checked={draft.is_bestseller} onChange={(e) => setDraft({ ...draft, is_bestseller: e.target.checked })} />} label={t('fnbm_badge_best')} />
              </Stack>
              <Typography variant="caption" color="text.secondary" display="block">{t('fnbm_badges_hint')}</Typography>
            </Box>
            <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />} label={t('fnbm_f_active')} />
            <Button type="submit" variant="contained" disabled={saving} sx={{ minHeight: 44 }}>
              {saving ? t('saving') : t('save')}
            </Button>
          </Stack>
        </Box>
      </Drawer>
    </Stack>
  );
}
