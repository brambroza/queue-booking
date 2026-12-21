'use client';

import type { Lang } from '@/lib/i18n/types';
import {
  Avatar,
  Box,
  ButtonBase,
  Card,
  CardContent,
  Dialog,
  IconButton,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import { alpha, useTheme, type Theme } from '@mui/material/styles';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import PhotoLibraryRoundedIcon from '@mui/icons-material/PhotoLibraryRounded';
import { lineGreen } from '@/theme/tokens';
import { useLiffBranding } from '@/components/line/liff-theme-scope';
import { useTranslation } from '@/lib/i18n/useTranslation';

/** Width of the LIFF column — a phone screen, centred when opened on desktop. */
const LIFF_MAX_WIDTH = 480;

/** Soft brand fill for selected/highlighted surfaces (matches the portal's `selected` token). */
export const brandSoft = (t: Theme) => alpha(t.palette.primary.main, 0.12);

/** Gradient used for the shop avatar and the customer's initial avatar. */
export function brandGradient(primaryLight: string, primaryDark: string) {
  return `linear-gradient(135deg, ${primaryLight}, ${primaryDark})`;
}

/**
 * Flag of a language, drawn inline so it looks the same on every phone
 * (flag emoji are missing on some Android and all Windows fonts).
 * Decorative: the button around it carries the label.
 *
 * @param props.lang - Language whose flag to draw (`th` Thailand, `en` United Kingdom).
 */
function LangFlag({ lang }: { lang: Lang }) {
  const frame = { width: 26, height: 18, viewBox: '0 0 30 20', 'aria-hidden': true, focusable: false, style: { borderRadius: 3, display: 'block', boxShadow: '0 0 0 1px rgba(0,0,0,0.12)' } } as const;
  if (lang === 'th') {
    return (
      <svg {...frame}>
        <rect width="30" height="20" fill="#A51931" />
        <rect y="3.333" width="30" height="13.334" fill="#F4F5F8" />
        <rect y="6.667" width="30" height="6.666" fill="#2D2A4A" />
      </svg>
    );
  }
  return (
    <svg {...frame}>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#C8102E" strokeWidth="1.6" />
      <path d="M15 0v20M0 10h30" stroke="#fff" strokeWidth="6.6" />
      <path d="M15 0v20M0 10h30" stroke="#C8102E" strokeWidth="4" />
    </svg>
  );
}

/**
 * Page frame for every LIFF screen: shop header (logo or initial at the top
 * left, on a white or shop-coloured bar per the shop's LIFF theme), then the
 * screen content stacked in a single phone-width column.
 */
export function LiffShell({
  shopName,
  branchName,
  title,
  langSwitch = false,
  children,
}: {
  shopName?: string | null;
  branchName?: string | null;
  title: string;
  /** Show the TH / EN button in the header (real LIFF pages; off in previews and the sandbox). */
  langSwitch?: boolean;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const { t: tr, lang, setLang } = useTranslation('liff');
  const name = shopName?.trim() || tr('shop_fallback');
  const subtitle = [name, branchName?.trim()].filter(Boolean).join(' · ');
  const { theme: liffTheme, logoUrl } = useLiffBranding();
  const logo = liffTheme.show_logo ? logoUrl : null;
  const brandHeader = liffTheme.header === 'brand';
  const logoRadius = liffTheme.logo_shape === 'circle' ? '50%' : '12px';
  return (
    <Box component="main" sx={{ minHeight: '100dvh', bgcolor: 'background.default', pb: 4 }}>
      <Box
        component="header"
        sx={{
          bgcolor: brandHeader ? 'primary.main' : 'background.paper',
          color: brandHeader ? 'primary.contrastText' : 'text.primary',
          borderBottom: 1,
          borderColor: brandHeader ? 'transparent' : 'divider',
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          spacing={1.5}
          sx={{ maxWidth: LIFF_MAX_WIDTH, mx: 'auto', px: 2, py: 1.5 }}
        >
          {/* A logo that fails to load falls back to the initial (Avatar renders its children). */}
          <Avatar
            variant="rounded"
            src={logo ?? undefined}
            alt={logo ? name : undefined}
            slotProps={{ img: { style: { objectFit: 'contain' } } }}
            sx={{
              width: 40,
              height: 40,
              borderRadius: logoRadius,
              fontWeight: 800,
              fontSize: 15,
              color: theme.palette.primary.contrastText,
              ...(logo
                ? { bgcolor: '#fff', border: 1, borderColor: brandHeader ? 'transparent' : 'divider' }
                : {
                    background: brandGradient(theme.palette.primary.light, theme.palette.primary.dark),
                    // On a shop-coloured bar the gradient tile would vanish; outline it.
                    boxShadow: brandHeader ? `0 0 0 1.5px ${alpha(theme.palette.primary.contrastText, 0.45)}` : 'none',
                  }),
            }}
          >
            {name.slice(0, 1).toUpperCase()}
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography
              variant="caption"
              sx={{ fontWeight: 500, display: 'block', color: brandHeader ? 'inherit' : 'text.secondary', opacity: brandHeader ? 0.85 : 1 }}
              noWrap
            >
              {subtitle}
            </Typography>
            <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.01em', lineHeight: 1.2 }} noWrap>
              {title}
            </Typography>
          </Box>
          {langSwitch ? (
            <ButtonBase
              onClick={() => setLang(lang === 'th' ? 'en' : 'th')}
              lang={lang === 'th' ? 'en' : 'th'}
              aria-label={tr('switch_lang')}
              title={tr('switch_lang')}
              sx={{
                flexShrink: 0,
                minHeight: 32,
                minWidth: 44,
                px: 1,
                borderRadius: 999,
                border: 1,
                borderColor: brandHeader ? alpha(theme.palette.primary.contrastText, 0.5) : 'divider',
                color: 'inherit',
              }}
            >
              <LangFlag lang={lang === 'th' ? 'en' : 'th'} />
            </ButtonBase>
          ) : null}
          <Box
            sx={{
              flexShrink: 0,
              px: 1,
              py: 0.25,
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              color: lineGreen,
              bgcolor: brandHeader ? 'rgba(255,255,255,0.94)' : alpha(lineGreen, 0.1),
            }}
          >
            LINE
          </Box>
        </Stack>
      </Box>
      <Stack spacing={1.75} sx={{ maxWidth: LIFF_MAX_WIDTH, mx: 'auto', px: 2, pt: 2 }}>
        {children}
      </Stack>
    </Box>
  );
}

/** Two-step progress: 1 pick a service, 2 pick a time. */
export function LiffStepper({ step }: { step: 1 | 2 }) {
  const { t: tr } = useTranslation('liff');
  const steps: Array<{ n: 1 | 2; label: string }> = [
    { n: 1, label: tr('step_service') },
    { n: 2, label: tr('step_time') },
  ];
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.75 }}>
      {steps.map((s) => {
        const active = s.n === step;
        const done = s.n < step;
        return (
          <Stack
            key={s.n}
            direction="row"
            alignItems="center"
            spacing={1}
            sx={{
              px: 1.25,
              py: 1,
              borderRadius: '12px',
              border: 1,
              borderColor: active ? 'primary.main' : 'divider',
              bgcolor: active ? brandSoft : 'background.paper',
              color: active ? 'primary.dark' : 'text.secondary',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            <Box
              sx={{
                width: 22,
                height: 22,
                borderRadius: 999,
                display: 'grid',
                placeItems: 'center',
                fontSize: 11,
                fontWeight: 700,
                flexShrink: 0,
                bgcolor: active || done ? 'primary.main' : 'grey.100',
                color: active || done ? 'primary.contrastText' : 'text.secondary',
              }}
            >
              {done ? <CheckRoundedIcon sx={{ fontSize: 14 }} /> : s.n}
            </Box>
            {s.label}
          </Stack>
        );
      })}
    </Box>
  );
}

/** A titled card section; `action` sits at the right of the title. */
export function LiffSection({
  title,
  action,
  muted,
  children,
}: {
  title?: string;
  action?: React.ReactNode;
  /** Quieter card for read-only summaries. */
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card sx={muted ? { bgcolor: 'grey.50', boxShadow: 'none' } : undefined}>
      <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
        <Stack spacing={1.25}>
          {title || action ? (
            <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={1}>
              {title ? (
                <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                  {title}
                </Typography>
              ) : (
                <span />
              )}
              {action}
            </Stack>
          ) : null}
          {children}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** Small caption label above a group of options or fields. */
export function LiffLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
      {children}
      {hint ? (
        <Box component="span" sx={{ fontWeight: 400 }}>
          {' '}
          {hint}
        </Box>
      ) : null}
    </Typography>
  );
}

/**
 * A selectable row card — services, staff, payment methods. Selected state is
 * a brand border + soft fill with a check mark, so the label stays readable.
 */
export function OptionCard({
  icon,
  imageUrl,
  badge,
  title,
  subtitle,
  trailing,
  selected,
  disabled,
  onClick,
  onPreview,
}: {
  /** Emoji or short text shown in the leading tile. */
  icon: React.ReactNode;
  /** Photo for the leading tile; the tile grows so a court / room is recognisable. */
  imageUrl?: string | null;
  /** Small highlighted line under the title, e.g. "จองล่าสุด". */
  badge?: string;
  title: string;
  subtitle?: string;
  /** Right-aligned text such as a price. */
  trailing?: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  /** Tap on the photo — opens the gallery instead of selecting the card. */
  onPreview?: () => void;
}) {
  const { t: tr } = useTranslation('liff');
  const tile = imageUrl ? 56 : 38;
  return (
    <Box sx={{ position: 'relative', width: '100%' }}>
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      sx={{
        width: '100%',
        justifyContent: 'flex-start',
        textAlign: 'left',
        gap: 1.25,
        px: 1.5,
        py: 1.375,
        borderRadius: '16px',
        border: 1,
        borderColor: selected ? 'primary.main' : 'divider',
        boxShadow: selected ? (t) => `inset 0 0 0 1px ${t.palette.primary.main}` : 'none',
        bgcolor: selected ? brandSoft : 'background.paper',
        transition: 'border-color .15s, background-color .15s',
        '&:hover': { bgcolor: selected ? brandSoft : 'action.hover' },
        '&.Mui-disabled': { opacity: 0.5 },
      }}
    >
      <Box
        sx={{
          width: tile,
          height: tile,
          borderRadius: '10px',
          flexShrink: 0,
          display: 'grid',
          placeItems: 'center',
          fontSize: 19,
          overflow: 'hidden',
          bgcolor: selected ? 'background.paper' : 'grey.100',
        }}
      >
        {imageUrl ? (
          // Plain <img>: Supabase Storage is not in next.config `images.remotePatterns`.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        ) : (
          icon
        )}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 14 }}>
          {title}
        </Typography>
        {badge ? (
          <Typography variant="caption" sx={{ display: 'block', fontWeight: 600, color: 'primary.dark' }}>
            ★ {badge}
          </Typography>
        ) : null}
        {subtitle ? (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {subtitle}
          </Typography>
        ) : null}
      </Box>
      {trailing ? (
        <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          {trailing}
        </Typography>
      ) : null}
      <Box
        sx={{
          width: 20,
          height: 20,
          borderRadius: 999,
          flexShrink: 0,
          display: 'grid',
          placeItems: 'center',
          border: 1.5,
          borderColor: selected ? 'primary.main' : 'grey.300',
          bgcolor: selected ? 'primary.main' : 'background.paper',
          color: 'primary.contrastText',
        }}
      >
        {selected ? <CheckRoundedIcon sx={{ fontSize: 13 }} /> : null}
      </Box>
    </ButtonBase>
      {imageUrl && onPreview ? (
        // A sibling laid over the photo, not a child: a button inside ButtonBase is invalid HTML.
        <ButtonBase
          onClick={onPreview}
          aria-label={tr('view_photos', undefined, { title })}
          sx={{
            position: 'absolute',
            left: 12,
            top: '50%',
            transform: 'translateY(-50%)',
            width: tile,
            height: tile,
            borderRadius: '10px',
            alignItems: 'flex-end',
            justifyContent: 'flex-end',
            p: 0.25,
          }}
        >
          <Box sx={{ display: 'grid', placeItems: 'center', width: 18, height: 18, borderRadius: '6px', bgcolor: 'rgba(15,23,42,.6)', color: '#fff' }}>
            <PhotoLibraryRoundedIcon sx={{ fontSize: 12 }} />
          </Box>
        </ButtonBase>
      ) : null}
    </Box>
  );
}

/**
 * Full-screen photo viewer: resource photos, or the branch venue map.
 * Swipes with CSS scroll-snap, so there is no carousel dependency.
 */
export function LiffGalleryDialog({
  open,
  onClose,
  title,
  subtitle,
  description,
  images,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** e.g. "ชั้น 2 • โซน Outdoor". */
  subtitle?: string;
  description?: string | null;
  images: string[];
  /** Buttons under the text, e.g. "เลือกสนามนี้". */
  actions?: React.ReactNode;
}) {
  const { t: tr } = useTranslation('liff');
  return (
    <Dialog open={open} onClose={onClose} fullScreen PaperProps={{ sx: { bgcolor: '#0f172a', color: '#fff' } }}>
      <Stack sx={{ height: '100%' }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 2, py: 1.25 }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }} noWrap>
              {title}
            </Typography>
            {subtitle ? (
              <Typography variant="caption" sx={{ display: 'block', opacity: 0.75 }}>
                {subtitle}
              </Typography>
            ) : null}
          </Box>
          <IconButton onClick={onClose} aria-label={tr('close')} sx={{ color: '#fff' }}>
            <CloseRoundedIcon />
          </IconButton>
        </Stack>
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            overflowX: 'auto',
            scrollSnapType: 'x mandatory',
            WebkitOverflowScrolling: 'touch',
            '&::-webkit-scrollbar': { display: 'none' },
          }}
        >
          {images.map((url, index) => (
            <Box key={url} sx={{ flex: '0 0 100%', scrollSnapAlign: 'center', display: 'grid', placeItems: 'center', position: 'relative' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`${title} ${index + 1}`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              {images.length > 1 ? (
                <Typography variant="caption" sx={{ position: 'absolute', bottom: 8, right: 12, px: 1, borderRadius: 999, bgcolor: 'rgba(15,23,42,.6)' }}>
                  {index + 1}/{images.length}
                </Typography>
              ) : null}
            </Box>
          ))}
        </Box>
        {description || actions ? (
          <Stack spacing={1.25} sx={{ px: 2, pt: 1.5, pb: 'max(16px, env(safe-area-inset-bottom))' }}>
            {description ? (
              <Typography variant="body2" sx={{ opacity: 0.9 }}>
                {description}
              </Typography>
            ) : null}
            {actions}
          </Stack>
        ) : null}
      </Stack>
    </Dialog>
  );
}

/** One time slot in the 3-column grid. */
export function SlotButton({
  label,
  selected,
  disabled,
  remaining,
  booked,
  capacity,
  disabledReason,
  onClick,
}: {
  label: string;
  selected: boolean;
  /** Full or past slot: stays in the grid, greyed out, not clickable. */
  disabled?: boolean;
  /** Shown as "เหลือ N" when the slot is nearly full. */
  remaining?: number;
  /** Booked / capacity, shown as "เต็ม 3/3" on a full slot. */
  booked?: number;
  capacity?: number;
  /** Why it is disabled; `past` is a dashed outline with no caption, `full` a solid fill with the count. */
  disabledReason?: 'full' | 'past';
  onClick: () => void;
}) {
  const showRemaining = !disabled && typeof remaining === 'number' && remaining > 0 && remaining <= 2;
  const past = disabled && disabledReason === 'past';
  const { t: tr } = useTranslation('liff');
  const fullLabel =
    typeof booked === 'number' && typeof capacity === 'number' && capacity > 0
      ? tr('slot_full_count', undefined, { booked, capacity })
      : tr('slot_full');
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-disabled={disabled || undefined}
      title={disabled ? (past ? tr('slot_past_title') : tr('slot_full_title')) : undefined}
      sx={{
        minHeight: 40,
        borderRadius: '12px',
        border: 1,
        // A past slot is an empty dashed outline — the shape says "gone", no caption needed.
        borderStyle: past ? 'dashed' : 'solid',
        flexDirection: 'column',
        fontWeight: past ? 400 : 600,
        fontSize: 14,
        fontVariantNumeric: 'tabular-nums',
        borderColor: selected ? 'primary.main' : past ? 'divider' : disabled ? 'transparent' : 'divider',
        bgcolor: selected ? 'primary.main' : past ? 'transparent' : disabled ? 'grey.100' : 'background.paper',
        color: selected ? 'primary.contrastText' : disabled ? 'text.disabled' : 'text.primary',
        boxShadow: selected ? (t) => `0 8px 24px ${alpha(t.palette.primary.main, 0.28)}` : 'none',
        '&:hover': { bgcolor: selected ? 'primary.dark' : 'action.hover' },
        '&.Mui-disabled': { color: 'text.disabled', cursor: 'not-allowed', pointerEvents: 'auto' },
      }}
    >
      {label}
      {disabled && !past ? (
        <Box component="span" sx={{ fontSize: 10, fontWeight: 500, lineHeight: 1, mt: 0.25 }}>
          {fullLabel}
        </Box>
      ) : showRemaining ? (
        <Box component="span" sx={{ fontSize: 10, fontWeight: 500, lineHeight: 1, mt: 0.25, opacity: 0.8 }}>
          {tr('slot_left', undefined, { n: remaining ?? 0 })}
        </Box>
      ) : null}
    </ButtonBase>
  );
}

/** Label / value pairs, e.g. the booking summary. */
export function KeyValueList({
  rows,
  dense,
}: {
  rows: Array<{ label: string; value: React.ReactNode }>;
  dense?: boolean;
}) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gridTemplateColumns: '64px 1fr',
        columnGap: 1.5,
        rowGap: 0.5,
        fontSize: dense ? 13 : 13.5,
      }}
    >
      {rows.map((r) => (
        <Box key={r.label} sx={{ display: 'contents' }}>
          <Box component="dt" sx={{ color: 'text.secondary' }}>
            {r.label}
          </Box>
          <Box component="dd" sx={{ m: 0, fontWeight: 500, minWidth: 0, overflowWrap: 'anywhere' }}>
            {r.value}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** Centered empty state with a soft icon tile. */
export function LiffEmpty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <Stack alignItems="center" spacing={0.75} sx={{ py: 2, color: 'text.secondary', textAlign: 'center' }}>
      <Box
        sx={{
          width: 40,
          height: 40,
          borderRadius: '12px',
          display: 'grid',
          placeItems: 'center',
          bgcolor: 'grey.100',
          color: 'text.disabled',
        }}
      >
        {icon}
      </Box>
      <Typography variant="body2" color="text.secondary">
        {text}
      </Typography>
    </Stack>
  );
}

/** Placeholder rows while a list loads. */
export function LiffSkeleton({ rows = 2, button }: { rows?: number; button?: boolean }) {
  return (
    <Stack spacing={1.25}>
      {Array.from({ length: rows }).map((_, i) => (
        <Stack key={i} direction="row" spacing={1.25} alignItems="center">
          <Skeleton variant="rounded" width={38} height={38} sx={{ borderRadius: '10px' }} />
          <Box sx={{ flex: 1 }}>
            <Skeleton width="55%" height={16} />
            <Skeleton width="80%" height={12} />
          </Box>
        </Stack>
      ))}
      {button ? <Skeleton variant="rounded" height={42} sx={{ borderRadius: '12px' }} /> : null}
    </Stack>
  );
}
