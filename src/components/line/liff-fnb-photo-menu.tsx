'use client';

import { useMemo, useRef, useState } from 'react';
import { Box, Button, ButtonBase, Chip, Drawer, IconButton, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded';
import RestaurantRoundedIcon from '@mui/icons-material/RestaurantRounded';
import { FnbMenuBadges } from '@/components/line/liff-fnb-menu-badges';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatNumber } from '@/lib/i18n/format';

export type PhotoMenuItem = {
  id: string;
  category: string;
  item_name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  is_available: boolean;
  /** Badges the shop set on the item. */
  is_recommended?: boolean | null;
  is_bestseller?: boolean | null;
};

type Props = {
  /** Menu items by category, in display order. */
  grouped: Array<[category: string, items: PhotoMenuItem[]]>;
  /** Quantity in the cart per item id. */
  cart: Record<string, number>;
  /** Add (+n) or remove (−n) of one item; the parent clamps to 0–99. */
  onChange: (id: string, delta: number) => void;
  /** Background behind the sticky category bar: the page's or the drawer's. */
  barBackground: 'background.default' | 'background.paper';
  /**
   * Menu to look at only (the e-menu page without a queue): no "+" buttons and
   * no cart controls in the detail sheet. Default false = the order sheet.
   */
  readOnly?: boolean;
};

const price = (n: number) => `฿${formatNumber(Number(n))}`;

/** Photo of a dish, or a soft placeholder so a menu with missing photos still lines up. */
function DishPhoto({ item, ratio, iconSize }: { item: PhotoMenuItem; ratio: string; iconSize: number }) {
  return (
    <Box
      sx={(theme) => ({
        position: 'relative',
        width: '100%',
        aspectRatio: ratio,
        display: 'grid',
        placeItems: 'center',
        background: `linear-gradient(135deg, ${alpha(theme.palette.primary.main, 0.16)}, ${alpha(theme.palette.warning.main, 0.14)})`,
        color: alpha(theme.palette.primary.main, 0.55),
      })}
    >
      {item.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.image_url}
          alt={item.item_name}
          loading="lazy"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: item.is_available ? undefined : 'grayscale(0.85)' }}
        />
      ) : (
        <RestaurantRoundedIcon sx={{ fontSize: iconSize }} />
      )}
    </Box>
  );
}

/** − n + for one dish; `size` picks the card or the detail sheet look. */
function Stepper({ qty, onMinus, onPlus, large = false, name }: { qty: number; onMinus: () => void; onPlus: () => void; large?: boolean; name: string }) {
  const { t } = useTranslation('liffFnb');
  const side = large ? 40 : 32;
  return (
    <Stack direction="row" alignItems="center" spacing={large ? 1 : 0.25}>
      <IconButton aria-label={t('decrease_item', undefined, { name })} onClick={onMinus} sx={{ width: side, height: side, border: 1, borderColor: 'divider' }}>
        <RemoveRoundedIcon fontSize={large ? 'medium' : 'small'} />
      </IconButton>
      <Typography fontWeight={800} sx={{ minWidth: large ? 32 : 22, textAlign: 'center', fontSize: large ? '1.15rem' : undefined }}>{qty}</Typography>
      <IconButton
        aria-label={t('increase_item', undefined, { name })}
        onClick={onPlus}
        sx={{ width: side, height: side, bgcolor: 'primary.main', color: 'primary.contrastText', '&:hover': { bgcolor: 'primary.dark' } }}
      >
        <AddRoundedIcon fontSize={large ? 'medium' : 'small'} />
      </IconButton>
    </Stack>
  );
}

/**
 * LIFF menu as photo cards (shop switch "แสดงเมนูแบบรูปภาพ", default off): a
 * category bar that jumps to each section, two cards per row with the dish
 * photo on top, and a detail sheet with the large photo and full description.
 *
 * Purely presentational — the cart lives in the order sheet and the same
 * `onChange` feeds it, so ordering, prices and the send button behave exactly
 * as with the plain list.
 */
export function LiffFnbPhotoMenu({ grouped, cart, onChange, barBackground, readOnly = false }: Props) {
  const sections = useRef<Record<string, HTMLDivElement | null>>({});
  const { t } = useTranslation('liffFnb');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailQty, setDetailQty] = useState(1);

  const byId = useMemo(() => new Map(grouped.flatMap(([, list]) => list).map((i) => [i.id, i])), [grouped]);
  const detail = detailId ? (byId.get(detailId) ?? null) : null;
  const current = activeCategory ?? grouped[0]?.[0] ?? null;

  function jumpTo(category: string) {
    setActiveCategory(category);
    sections.current[category]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function openDetail(item: PhotoMenuItem) {
    // Opens on what is already in the cart, so the sheet edits the quantity instead of adding on top.
    setDetailQty(Math.max(1, cart[item.id] ?? 0));
    setDetailId(item.id);
  }

  function confirmDetail() {
    if (!detail) return;
    onChange(detail.id, detailQty - (cart[detail.id] ?? 0));
    setDetailId(null);
  }

  return (
    <Box>
      {grouped.length > 1 ? (
        <Box
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: 1,
            mx: -2,
            px: 2,
            py: 1,
            mb: 1,
            bgcolor: barBackground,
            display: 'flex',
            gap: 1,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
          }}
        >
          {grouped.map(([category, list]) => (
            <Chip
              key={category}
              label={`${category} ${list.length}`}
              clickable
              color={current === category ? 'primary' : 'default'}
              variant={current === category ? 'filled' : 'outlined'}
              onClick={() => jumpTo(category)}
              sx={{ fontWeight: 600, flexShrink: 0 }}
            />
          ))}
        </Box>
      ) : null}

      <Stack spacing={2.5}>
        {grouped.map(([category, list]) => (
          <Box
            key={category}
            ref={(el: HTMLDivElement | null) => {
              sections.current[category] = el;
            }}
            sx={{ scrollMarginTop: 56 }}
          >
            <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 1 }}>{category}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.5 }}>
              {list.map((item) => {
                const qty = cart[item.id] ?? 0;
                return (
                  <Box
                    key={item.id}
                    sx={{
                      borderRadius: '16px',
                      overflow: 'hidden',
                      bgcolor: 'background.paper',
                      border: 1,
                      borderColor: qty > 0 ? 'primary.main' : 'divider',
                      display: 'flex',
                      flexDirection: 'column',
                      minWidth: 0,
                    }}
                  >
                    <ButtonBase
                      onClick={() => openDetail(item)}
                      aria-label={t('view_item', undefined, { name: item.item_name })}
                      sx={{ display: 'block', position: 'relative', width: '100%' }}
                    >
                      <DishPhoto item={item} ratio="4 / 3" iconSize={40} />
                      {!item.is_available ? (
                        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(18,25,38,0.45)' }}>
                          <Chip size="small" label={t('sold_out')} sx={{ bgcolor: 'background.paper', fontWeight: 700 }} />
                        </Box>
                      ) : (
                        // A sold-out dish is not promoted: its badges come back with the dish.
                        <Box sx={{ position: 'absolute', left: 8, bottom: 8, right: 8, display: 'flex' }}>
                          <FnbMenuBadges layout="stack" recommended={item.is_recommended} bestseller={item.is_bestseller} />
                        </Box>
                      )}
                      {qty > 0 ? (
                        <Box
                          sx={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            minWidth: 26,
                            height: 26,
                            px: 0.75,
                            borderRadius: '13px',
                            bgcolor: 'primary.main',
                            color: 'primary.contrastText',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            fontSize: '0.85rem',
                            boxShadow: 2,
                          }}
                        >
                          {qty}
                        </Box>
                      ) : null}
                    </ButtonBase>
                    <Box sx={{ p: 1.25, display: 'flex', flexDirection: 'column', gap: 0.25, flex: 1, minWidth: 0, opacity: item.is_available ? 1 : 0.6 }}>
                      <Typography
                        fontWeight={700}
                        sx={{ lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                      >
                        {item.item_name}
                      </Typography>
                      {item.description ? (
                        <Typography variant="caption" color="text.secondary" noWrap>{item.description}</Typography>
                      ) : null}
                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 'auto', pt: 0.75, minHeight: 40 }}>
                        <Typography fontWeight={800} color="primary.main">{price(item.price)}</Typography>
                        {!item.is_available || readOnly ? null : qty > 0 ? (
                          <Stepper qty={qty} name={item.item_name} onMinus={() => onChange(item.id, -1)} onPlus={() => onChange(item.id, 1)} />
                        ) : (
                          <IconButton
                            aria-label={t('increase_item', undefined, { name: item.item_name })}
                            onClick={() => onChange(item.id, 1)}
                            sx={{ width: 32, height: 32, bgcolor: 'primary.main', color: 'primary.contrastText', '&:hover': { bgcolor: 'primary.dark' } }}
                          >
                            <AddRoundedIcon fontSize="small" />
                          </IconButton>
                        )}
                      </Stack>
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        ))}
      </Stack>

      <Drawer
        anchor="bottom"
        open={Boolean(detail)}
        onClose={() => setDetailId(null)}
        PaperProps={{ sx: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '92vh', overflow: 'hidden' } }}
      >
        {detail ? (
          <Box sx={{ overflowY: 'auto' }}>
            <Box sx={{ position: 'relative' }}>
              <DishPhoto item={detail} ratio="4 / 3" iconSize={72} />
              <IconButton
                aria-label={t('close')}
                onClick={() => setDetailId(null)}
                sx={{ position: 'absolute', top: 12, right: 12, bgcolor: 'background.paper', boxShadow: 2, '&:hover': { bgcolor: 'background.paper' } }}
              >
                <CloseRoundedIcon />
              </IconButton>
            </Box>
            <Stack spacing={1} sx={{ p: 2, pb: 'calc(16px + env(safe-area-inset-bottom, 0px))' }}>
              <FnbMenuBadges layout="stack" recommended={detail.is_recommended} bestseller={detail.is_bestseller} />
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
                <Typography variant="h6" fontWeight={800} sx={{ lineHeight: 1.3 }}>{detail.item_name}</Typography>
                <Typography variant="h6" fontWeight={800} color="primary.main" sx={{ flexShrink: 0 }}>{price(detail.price)}</Typography>
              </Stack>
              {detail.description ? <Typography color="text.secondary">{detail.description}</Typography> : null}
              {readOnly ? (
                detail.is_available ? null : <Chip label={t('sold_out_today')} sx={{ alignSelf: 'flex-start', fontWeight: 700 }} />
              ) : detail.is_available ? (
                <Stack direction="row" alignItems="center" spacing={2} sx={{ pt: 1 }}>
                  <Stepper
                    large
                    qty={detailQty}
                    name={detail.item_name}
                    onMinus={() => setDetailQty((q) => Math.max(1, q - 1))}
                    onPlus={() => setDetailQty((q) => Math.min(99, q + 1))}
                  />
                  <Button fullWidth variant="contained" size="large" onClick={confirmDetail} sx={{ minHeight: 48 }}>
                    {(cart[detail.id] ?? 0) > 0 ? t('update_cart') : t('add_to_cart')} · {price(detail.price * detailQty)}
                  </Button>
                </Stack>
              ) : (
                <Button fullWidth variant="outlined" size="large" disabled sx={{ minHeight: 48, mt: 1 }}>{t('sold_out_today')}</Button>
              )}
            </Stack>
          </Box>
        ) : null}
      </Drawer>
    </Box>
  );
}
