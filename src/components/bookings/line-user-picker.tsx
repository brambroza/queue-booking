'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Avatar,
  Box,
  Dialog,
  Divider,
  IconButton,
  InputAdornment,
  LinearProgress,
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import ClearRoundedIcon from '@mui/icons-material/ClearRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { lineUserPrimaryLabel, lineUserSecondaryLabel } from '@/lib/line/line-user-pick';
import type { LineUser } from './booking-types';

/** Wait after the last keystroke before asking the server. */
const SEARCH_DEBOUNCE_MS = 300;

/** LINE profile picture, or the first letter of the name. */
function LineUserAvatar({ user, size }: { user: LineUser; size: number }) {
  const label = lineUserPrimaryLabel(user);
  return (
    <Avatar src={user.picture_url ?? undefined} alt={label} sx={{ width: size, height: size, fontSize: size * 0.45 }}>
      {label.charAt(0)}
    </Avatar>
  );
}

/**
 * Pick one LINE user of the shop by searching (LINE name, nickname, memo name,
 * customer name or phone).
 *
 * Built for phones: the field opens a search screen (full screen on a phone,
 * a dialog on desktop) with a native text input and large tap rows, so the
 * Android / iOS keyboard never covers a dropdown and the list scrolls natively.
 *
 * @param value - Picked user, or null.
 * @param onChange - Called with the picked user, or null when cleared.
 * @param label - Field label.
 * @param disabled - Blocks opening and clearing.
 */
export function LineUserPicker({
  value,
  onChange,
  label,
  disabled = false,
}: {
  value: LineUser | null;
  onChange: (user: LineUser | null) => void;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation('bookings');
  const { t: tb, lang } = useTranslation('portalBookings');
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [options, setOptions] = useState<LineUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Search while the screen is open: at once on open, debounced while typing.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setFailed(false);
      const q = text.trim();
      fetch(`/api/line-users?limit=30${q ? `&q=${encodeURIComponent(q)}` : ''}`, { cache: 'no-store', signal: controller.signal })
        .then(async (res) => {
          const json = (await res.json().catch(() => ({}))) as { data?: LineUser[] };
          if (!res.ok) throw new Error('search_failed');
          setOptions(json.data ?? []);
          setLoading(false);
        })
        .catch((e: unknown) => {
          if (e instanceof DOMException && e.name === 'AbortError') return;
          setOptions([]);
          setFailed(true);
          setLoading(false);
        });
    }, text ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [open, text]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function close() {
    setOpen(false);
    setText('');
  }

  function pick(user: LineUser | null) {
    onChange(user);
    close();
  }

  const secondaryOfValue = value ? lineUserSecondaryLabel(value) : '';

  return (
    <>
      <TextField
        id="create-line-user"
        size="small"
        fullWidth
        label={label}
        value={value ? lineUserPrimaryLabel(value) : ''}
        placeholder={tb('line_user_search_placeholder', 'แตะเพื่อค้นหา LINE User')}
        helperText={secondaryOfValue || undefined}
        disabled={disabled}
        onClick={() => { if (!disabled) setOpen(true); }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); }
        }}
        slotProps={{
          inputLabel: { shrink: true },
          // Read-only: tapping must open the search screen, not the phone keyboard here.
          htmlInput: { readOnly: true, inputMode: 'none', 'aria-haspopup': 'dialog', style: { cursor: 'pointer' } },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                {value ? <LineUserAvatar user={value} size={26} /> : <SearchRoundedIcon fontSize="small" color="action" />}
              </InputAdornment>
            ),
            endAdornment: value && !disabled ? (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  edge="end"
                  aria-label={tb('line_user_clear', 'ไม่เลือก LINE User')}
                  onClick={(e) => { e.stopPropagation(); onChange(null); }}
                >
                  <ClearRoundedIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : undefined,
          },
        }}
      />

      <Dialog
        open={open}
        onClose={close}
        fullScreen={mobile}
        fullWidth
        maxWidth="xs"
        aria-label={tb('line_user_search_title', 'ค้นหา LINE User')}
        slotProps={{
          paper: {
            sx: {
              display: 'flex',
              flexDirection: 'column',
              // Phone: fill the visible viewport (dvh follows the browser bars) and stay clear of the notch / home bar.
              ...(mobile
                ? { height: '100dvh', maxHeight: '100dvh', pt: 'env(safe-area-inset-top)', pb: 'env(safe-area-inset-bottom)' }
                : { height: 560, maxHeight: 'calc(100% - 64px)' }),
            },
          },
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ pl: 2, pr: 1, py: 1 }}>
          <Typography variant="subtitle1" fontWeight={700}>{tb('line_user_search_title', 'ค้นหา LINE User')}</Typography>
          <IconButton onClick={close} aria-label={t('close', 'ปิด')}><CloseRoundedIcon /></IconButton>
        </Stack>
        <Box sx={{ px: 2, pb: 1.5 }}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tb('line_user_search_hint', 'ชื่อ LINE ชื่อเล่น ชื่อจำ หรือเบอร์โทร')}
            slotProps={{
              htmlInput: {
                inputMode: 'search',
                enterKeyHint: 'search',
                autoComplete: 'off',
                autoCorrect: 'off',
                autoCapitalize: 'none',
                spellCheck: false,
                'aria-label': tb('line_user_search_title', 'ค้นหา LINE User'),
                // 16px stops iOS Safari from zooming the page when the field gets focus.
                style: { fontSize: 16 },
              },
              input: {
                startAdornment: <InputAdornment position="start"><SearchRoundedIcon fontSize="small" /></InputAdornment>,
                endAdornment: text ? (
                  <InputAdornment position="end">
                    <IconButton size="small" edge="end" aria-label={t('clear_search', 'ล้างคำค้น')} onClick={() => setText('')}>
                      <ClearRoundedIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : undefined,
              },
            }}
            // Hide the browser's own clear "x" of type=search; ours is on the right.
            sx={{ '& input::-webkit-search-cancel-button': { display: 'none' } }}
          />
        </Box>
        <Box sx={{ height: 4 }}>{loading ? <LinearProgress /> : null}</Box>
        <Divider />

        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
          {failed ? (
            <Typography variant="body2" color="error" sx={{ px: 2, py: 3, textAlign: 'center' }}>
              {tb('line_user_search_failed', 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง')}
            </Typography>
          ) : !loading && options.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 3, textAlign: 'center' }}>
              {text.trim()
                ? tb('line_user_search_empty', 'ไม่พบ LINE User ลองพิมพ์ชื่อ LINE ชื่อเล่น ชื่อจำ หรือเบอร์โทร')
                : tb('line_user_none_yet', 'ยังไม่มี LINE User ของร้าน')}
            </Typography>
          ) : (
            <List disablePadding>
              {value ? (
                <ListItemButton onClick={() => pick(null)} sx={{ minHeight: 52 }}>
                  <ListItemText primary={tb('line_user_clear', 'ไม่เลือก LINE User')} slotProps={{ primary: { color: 'text.secondary' } }} />
                </ListItemButton>
              ) : null}
              {options.map((u) => {
                const secondary = lineUserSecondaryLabel(u);
                return (
                  <ListItemButton key={u.id} selected={value?.id === u.id} onClick={() => pick(u)} sx={{ minHeight: 60 }}>
                    <ListItemAvatar sx={{ minWidth: 52 }}><LineUserAvatar user={u} size={40} /></ListItemAvatar>
                    <ListItemText
                      primary={lineUserPrimaryLabel(u)}
                      secondary={secondary || undefined}
                      slotProps={{ primary: { noWrap: true, fontWeight: 600 }, secondary: { noWrap: true } }}
                    />
                  </ListItemButton>
                );
              })}
              {!text.trim() && options.length >= 30 ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2, py: 1.5, textAlign: 'center' }}>
                  {tb('line_user_search_more', 'แสดง 30 คนล่าสุด พิมพ์ค้นหาเพื่อหาคนอื่น')}
                </Typography>
              ) : null}
            </List>
          )}
        </Box>
      </Dialog>
    </>
  );
}
