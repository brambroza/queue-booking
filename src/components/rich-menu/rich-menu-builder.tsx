'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Card, CardContent, Grid, Skeleton, Stack, TextField, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import type { BusinessType } from '@/lib/line/rich-menu/business-types';
import { localeTag } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { canvasToBlobUnderCap, downloadBlob, ensureFontsLoaded, loadSvgImage, resolveFontStack } from '@/lib/line/rich-menu/canvas';
import { LAYOUTS, type LayoutKey } from '@/lib/line/rich-menu/layouts';
import { renderRichMenu } from '@/lib/line/rich-menu/render';
import { RICH_MENU_CHAT_BAR_MAX, RichMenuConfigSchema, type RichMenuConfig, type StyleKey } from '@/lib/line/rich-menu/schema';
import type { RichMenuState } from '@/lib/line/rich-menu/shop-state';
import { refitButtonsForLayout, templateForBusiness } from '@/lib/line/rich-menu/templates';
import { BusinessTypePicker } from './business-type-picker';
import { ButtonEditor } from './button-editor';
import { ExportBar } from './export-bar';
import { LayoutPicker } from './layout-picker';
import { PhonePreview } from './phone-preview';
import { StylePicker } from './style-picker';
import { isDirty, type BuilderState } from './rich-menu-types';

type ApiResponse = { data?: RichMenuState; error?: string };

function stateFromServer(data: RichMenuState, previous?: BuilderState): BuilderState {
  const saved = data.config;
  return {
    loaded: true,
    shopName: data.shop_name,
    // Keep unsaved local edits across a refresh from the server.
    config: previous && isDirty(previous) ? previous.config : (saved ?? data.template),
    saved,
    imageUrl: data.image_url,
    lineRichMenuId: data.line_rich_menu_id,
    publishedAt: data.published_at,
    caps: {
      has_token: data.has_token,
      has_liff_booking: data.has_liff_booking,
      has_liff_member: data.has_liff_member,
      fnb_plan_allowed: data.fnb_plan_allowed,
      fnb_enabled: data.fnb_enabled,
    },
    busy: null,
  };
}

const EMPTY: BuilderState = {
  loaded: false,
  shopName: '',
  config: templateForBusiness(null),
  saved: null,
  imageUrl: null,
  lineRichMenuId: null,
  publishedAt: null,
  caps: { has_token: false, has_liff_booking: false, has_liff_member: false, fnb_plan_allowed: false, fnb_enabled: false },
  busy: null,
};

/** Render the config at full size and encode it under LINE's 1 MB cap. */
async function exportImage(config: RichMenuConfig, shopName: string) {
  const layout = LAYOUTS[config.layout];
  const fontStack = resolveFontStack();
  await ensureFontsLoaded(fontStack);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unsupported');
  await renderRichMenu(ctx, config, { scale: 1, fontStack, loadImage: loadSvgImage, shopName });
  return canvasToBlobUnderCap(canvas);
}

/** Section card used for each builder step. */
function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="baseline" mb={1.5} gap={1}>
          <Typography variant="subtitle1" fontWeight={700}>{title}</Typography>
          {hint ? <Typography variant="caption" color="text.secondary">{hint}</Typography> : null}
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}

/**
 * Rich Menu builder: pick a business type → template → tweak → preview →
 * save config / image → publish to LINE.
 */
export function RichMenuBuilder() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { openPaywall, openUpgrade } = useUpgrade();
  const { t, lang } = useTranslation('portalSettings');
  /** Translator for the load effect (never a dependency). */
  const tRef = useRef(t);
  tRef.current = t;
  const [state, setState] = useState<BuilderState>(EMPTY);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/rich-menu', { cache: 'no-store' });
        const json = (await res.json()) as ApiResponse;
        if (!res.ok || !json.data) throw new Error(json.error ?? tRef.current('guide.load_failed'));
        setState(stateFromServer(json.data));
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : tRef.current('guide.load_failed'));
      }
    })();
  }, []);

  const updateConfig = useCallback((patch: Partial<RichMenuConfig>) => {
    setState((prev) => ({ ...prev, config: { ...prev.config, ...patch } }));
  }, []);

  const pickBusiness = useCallback(async (type: BusinessType) => {
    if (isDirty(state)) {
      const ok = await confirm({
        tone: 'warning',
        title: t('rm.switch_title'),
        description: t('rm.switch_desc'),
        context: { primary: t(`biz.${type}`) },
        confirmLabel: t('rm.switch_confirm'),
        cancelLabel: t('rm.switch_cancel'),
      });
      if (!ok) return;
    }
    setState((prev) => ({ ...prev, config: templateForBusiness(type) }));
  }, [confirm, state, t]);

  const setLayout = useCallback((layout: LayoutKey) => {
    setState((prev) => ({ ...prev, config: { ...prev.config, layout, buttons: refitButtonsForLayout(prev.config, layout) } }));
  }, []);

  const updateButton = useCallback((index: number, patch: Partial<RichMenuConfig['buttons'][number]>) => {
    setState((prev) => {
      const buttons = prev.config.buttons.map((b, i) => (i === index ? { ...b, ...patch } : b));
      return { ...prev, config: { ...prev.config, buttons } };
    });
  }, []);

  /** Run an async action with busy state + toast on failure. */
  const run = useCallback(
    async (busy: BuilderState['busy'], fn: () => Promise<void>) => {
      setState((prev) => ({ ...prev, busy }));
      try {
        await fn();
      } catch (e) {
        push(e instanceof Error && e.message !== 'canvas_unsupported' ? e.message : e instanceof Error ? t('rm.canvas_unsupported') : t('rm.error'), 'error');
      } finally {
        setState((prev) => ({ ...prev, busy: null }));
      }
    },
    [push, t],
  );

  const validate = useCallback((): RichMenuConfig | null => {
    const parsed = RichMenuConfigSchema.safeParse(state.config);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      push(issue?.message ?? t('rm.invalid'), 'error');
      return null;
    }
    return parsed.data;
  }, [push, state.config, t]);

  const save = useCallback(async () => {
    const config = validate();
    if (!config) return;
    await run('save', async () => {
      const res = await fetch('/api/rich-menu', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_type: config.businessType, config }),
      });
      const json = (await res.json()) as ApiResponse;
      // "สั่งอาหาร" button on a plan below Professional.
      const paywall = readPaywallDetail(res, json);
      if (paywall) return openPaywall(paywall);
      if (!res.ok || !json.data) throw new Error(json.error ?? t('save_failed'));
      setState((prev) => ({ ...stateFromServer(json.data as RichMenuState), config: prev.config }));
      push(t('rm.saved'));
    });
  }, [openPaywall, push, run, t, validate]);

  const download = useCallback(async () => {
    const config = validate();
    if (!config) return;
    await run('export', async () => {
      const { blob, mime } = await exportImage(config, state.shopName);
      const layout = LAYOUTS[config.layout];
      downloadBlob(blob, `richmenu-${config.businessType ?? 'custom'}-${layout.width}x${layout.height}.${mime === 'image/png' ? 'png' : 'jpg'}`);
      push(`${t('rm.downloaded')} (${Math.round(blob.size / 1024)} KB${mime === 'image/jpeg' ? ` · ${t('rm.as_jpeg')}` : ''})`);
    });
  }, [push, run, state.shopName, t, validate]);

  const upload = useCallback(async () => {
    const config = validate();
    if (!config) return;
    await run('upload', async () => {
      const { blob, mime } = await exportImage(config, state.shopName);
      const form = new FormData();
      form.append('image', new File([blob], mime === 'image/png' ? 'richmenu.png' : 'richmenu.jpg', { type: mime }));
      const res = await fetch('/api/rich-menu/image', { method: 'POST', body: form });
      const json = (await res.json()) as { data?: { image_url: string; bytes: number }; error?: string };
      if (!res.ok || !json.data) throw new Error(json.error ?? t('rm.image_failed'));
      const imageUrl = json.data.image_url;
      setState((prev) => ({ ...prev, imageUrl }));
      push(`${t('rm.image_saved')} (${Math.round(json.data.bytes / 1024)} KB${mime === 'image/jpeg' ? ' · JPEG' : ''})`);
    });
  }, [push, run, state.shopName, t, validate]);

  const publish = useCallback(async () => {
    const ok = await confirm({
      tone: 'primary',
      title: t('rm.publish_title'),
      description: t('rm.publish_desc'),
      context: {
        primary: state.shopName || 'LINE OA',
        secondary: [state.config.businessType ? t(`biz.${state.config.businessType}`) : null, t(`layout.${state.config.layout}`)].filter(Boolean).join(' · '),
        avatar: 'LINE',
        avatarSquare: true,
      },
      acknowledge: t('rm.publish_ack'),
      confirmLabel: t('rm.publish_confirm'),
    });
    if (!ok) return;
    await run('publish', async () => {
      const res = await fetch('/api/rich-menu/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ set_default: true }) });
      const json = (await res.json()) as ApiResponse;
      const paywall = readPaywallDetail(res, json);
      if (paywall) return openPaywall(paywall);
      if (!res.ok || !json.data) throw new Error(json.error ?? t('rm.publish_failed'));
      setState((prev) => stateFromServer(json.data as RichMenuState, prev));
      push(t('rm.published_toast'));
    });
  }, [confirm, openPaywall, push, run, state.config.businessType, state.config.layout, state.shopName, t]);

  const unpublish = useCallback(async () => {
    const ok = await confirm({
      tone: 'warning',
      title: t('rm.unpublish_title'),
      description: t('rm.unpublish_desc'),
      context: state.lineRichMenuId
        ? {
            primary: state.lineRichMenuId,
            secondary: state.publishedAt ? t('rm.published_at', undefined, { time: new Date(state.publishedAt).toLocaleString(localeTag(lang)) }) : undefined,
            avatar: 'LINE',
            avatarSquare: true,
          }
        : undefined,
      confirmLabel: t('rm.unpublish'),
      cancelLabel: t('rm.unpublish_keep'),
    });
    if (!ok) return;
    await run('unpublish', async () => {
      const res = await fetch('/api/rich-menu/publish', { method: 'DELETE' });
      const json = (await res.json()) as ApiResponse;
      if (!res.ok || !json.data) throw new Error(json.error ?? t('rm.unpublish_failed'));
      setState((prev) => stateFromServer(json.data as RichMenuState, prev));
      push(t('rm.unpublished'));
    });
  }, [confirm, lang, push, run, state.lineRichMenuId, state.publishedAt, t]);

  if (loadError) {
    return (
      <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => window.location.reload()}>{t('retry')}</Button>}>
        {loadError}
      </Alert>
    );
  }
  if (!state.loaded) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rounded" height={140} />
        <Skeleton variant="rounded" height={90} />
        <Skeleton variant="rounded" height={260} />
      </Stack>
    );
  }

  const { config } = state;

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h5" fontWeight={800}>{t('rm.title')}</Typography>
        <Typography variant="body2" color="text.secondary">
          {t('rm.subtitle')}
        </Typography>
      </Box>

      <Grid container spacing={2} alignItems="flex-start">
        <Grid size={{ xs: 12, lg: 8 }}>
          <Stack spacing={2}>
            <Section title={t('rm.s1')} hint={t('rm.s1_hint')}>
              <BusinessTypePicker value={config.businessType} onChange={pickBusiness} />
            </Section>

            <Section title={t('rm.s2')} hint={`${LAYOUTS[config.layout].width} × ${LAYOUTS[config.layout].height} px`}>
              <LayoutPicker value={config.layout} onChange={setLayout} />
            </Section>

            <Section title={t('rm.s3')}>
              <Stack spacing={2}>
                <StylePicker
                  style={config.style}
                  primary={config.palette.primary}
                  onStyleChange={(style: StyleKey) => updateConfig({ style })}
                  onPrimaryChange={(primary) => updateConfig({ palette: { primary } })}
                />
                <TextField
                  size="small"
                  label={t('rm.chat_bar', undefined, { max: RICH_MENU_CHAT_BAR_MAX })}
                  value={config.chatBarText}
                  inputProps={{ maxLength: RICH_MENU_CHAT_BAR_MAX }}
                  onChange={(e) => updateConfig({ chatBarText: e.target.value })}
                  sx={{ maxWidth: 320 }}
                />
              </Stack>
            </Section>

            <Section title={t('rm.s4')} hint={t('rm.s4_hint')}>
              <ButtonEditor config={config} caps={state.caps} onChange={updateButton} onUpgrade={() => openUpgrade('portal')} />
            </Section>

            <Section title={t('rm.s5')}>
              <ExportBar state={state} onSave={save} onDownload={download} onUpload={upload} onPublish={publish} onUnpublish={unpublish} />
            </Section>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }} sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}>
          <PhonePreview config={config} shopName={state.shopName} />
        </Grid>
      </Grid>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <Button component={Link} href="/portal/line-settings" variant="outlined">{t('go_line_settings')}</Button>
        <Button component={Link} href="/portal/rich-menu-guide" variant="text">{t('rm.guide')}</Button>
      </Stack>
    </Stack>
  );
}
