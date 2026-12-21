'use client';

import Link from 'next/link';
import { Alert, Box, Button, Chip, Stack, Tooltip, Typography } from '@mui/material';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import SaveRoundedIcon from '@mui/icons-material/SaveRounded';
import CloudUploadRoundedIcon from '@mui/icons-material/CloudUploadRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import LinkOffRoundedIcon from '@mui/icons-material/LinkOffRounded';
import { lineGreen } from '@/theme/tokens';
import { localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { BuilderState } from './rich-menu-types';
import { isDirty } from './rich-menu-types';

type Props = {
  state: BuilderState;
  onSave: () => void;
  onDownload: () => void;
  onUpload: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
};

/** Publish time in Bangkok time, in the display language. */
function formatPublishedAt(iso: string, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(localeTag(lang), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Save / download / upload / publish actions + LINE publish status. */
export function ExportBar({ state, onSave, onDownload, onUpload, onPublish, onUnpublish }: Props) {
  const { t, lang } = useTranslation('portalSettings');
  const dirty = isDirty(state);
  const busy = state.busy !== null;
  const publishBlocked = !state.caps.has_token
    ? t('ex.block_token')
    : !state.imageUrl
      ? t('ex.block_image')
      : dirty
        ? t('ex.block_dirty')
        : null;

  return (
    <Stack spacing={2}>
      <Stack direction="row" flexWrap="wrap" gap={1}>
        <Button variant="outlined" startIcon={<SaveRoundedIcon />} disabled={busy || !dirty} onClick={onSave}>
          {state.busy === 'save' ? t('ex.saving') : t('ex.save')}
        </Button>
        <Button variant="outlined" startIcon={<DownloadRoundedIcon />} disabled={busy} onClick={onDownload}>
          {state.busy === 'export' ? t('ex.exporting') : t('ex.download')}
        </Button>
        <Button variant="outlined" startIcon={<CloudUploadRoundedIcon />} disabled={busy || dirty} onClick={onUpload}>
          {state.busy === 'upload' ? t('ex.uploading') : t('ex.upload')}
        </Button>
        <Tooltip title={publishBlocked ?? ''}>
          <span>
            <Button
              variant="contained"
              startIcon={<SendRoundedIcon />}
              disabled={busy || Boolean(publishBlocked)}
              onClick={onPublish}
              sx={{ bgcolor: lineGreen, '&:hover': { bgcolor: '#05b04b' } }}
            >
              {state.busy === 'publish' ? t('ex.publishing') : t('ex.publish')}
            </Button>
          </span>
        </Tooltip>
      </Stack>

      {dirty ? <Alert severity="info">{t('ex.dirty')}</Alert> : null}

      <Box sx={{ p: 1.5, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
        <Typography variant="subtitle2" fontWeight={700} gutterBottom>{t('ex.status')}</Typography>
        {!state.caps.has_token ? (
          <Alert severity="warning" action={<Button component={Link} href="/portal/line-settings" size="small">{t('ex.setup')}</Button>}>
            {t('ex.no_token')}
          </Alert>
        ) : state.lineRichMenuId ? (
          <Stack spacing={1}>
            <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
              <Chip size="small" color="success" label={t('ex.published')} />
              <Typography variant="body2">{state.publishedAt ? formatPublishedAt(state.publishedAt, lang) : ''}</Typography>
              <Chip size="small" variant="outlined" label={state.lineRichMenuId} sx={{ fontFamily: 'monospace', maxWidth: 260 }} />
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {t('ex.published_note')}
            </Typography>
            <Box>
              <Button size="small" color="inherit" startIcon={<LinkOffRoundedIcon />} disabled={busy} onClick={onUnpublish}>
                {state.busy === 'unpublish' ? t('ex.unpublishing') : t('rm.unpublish')}
              </Button>
            </Box>
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t('ex.ready')} {state.imageUrl ? '' : t('ex.ready_need_image')}
          </Typography>
        )}
      </Box>
    </Stack>
  );
}
