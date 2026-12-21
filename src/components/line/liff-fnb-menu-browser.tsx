'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Chip, Stack, Typography } from '@mui/material';
import { LiffFnbPhotoMenu, type PhotoMenuItem } from '@/components/line/liff-fnb-photo-menu';
import { FnbMenuBadges } from '@/components/line/liff-fnb-menu-badges';
import { LiffSkeleton } from '@/components/line/liff-ui';
import { groupMenuByCategory } from '@/lib/fnb/menu-group';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatMoney } from '@/lib/i18n/format';

type Props = {
  shopKey: string;
  /** Shop switch "แสดงเมนูแบบรูปภาพ": photo cards instead of the plain list. */
  photoMenu: boolean;
};


/**
 * The shop's menu to look at, without a cart: the e-menu page for a customer
 * who has no queue to order on yet. Reads the same public `/fnb/menu` as the
 * order sheet, so it shows nothing for a shop whose F&B is off.
 */
export function LiffFnbMenuBrowser({ shopKey, photoMenu }: Props) {
  const [items, setItems] = useState<PhotoMenuItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { t, lang } = useTranslation('liffFnb');
  /** Baht amount in the display language. */
  const baht = (n: number) => formatMoney(Number(n), lang);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/public/shop/${encodeURIComponent(shopKey)}/fnb/menu`, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        setFailed(!res.ok);
        setItems(res.ok ? ((json.data?.items ?? []) as PhotoMenuItem[]) : []);
      } catch {
        if (cancelled) return;
        setFailed(true);
        setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shopKey]);

  const grouped = useMemo(() => groupMenuByCategory(items ?? []), [items]);

  if (items === null) return <LiffSkeleton rows={4} />;
  if (failed) return <Alert severity="error">{t('menu_load_failed')}</Alert>;
  if (items.length === 0) return <Alert severity="info">{t('menu_empty')}</Alert>;

  if (photoMenu) return <LiffFnbPhotoMenu readOnly grouped={grouped} cart={{}} onChange={() => undefined} barBackground="background.default" />;

  return (
    <Stack spacing={2}>
      {grouped.map(([category, list]) => (
        <Box key={category}>
          <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 0.5 }}>{category}</Typography>
          <Stack spacing={1}>
            {list.map((item) => (
              <Stack key={item.id} direction="row" spacing={1.25} alignItems="center" sx={{ opacity: item.is_available ? 1 : 0.5 }}>
                {item.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.image_url} alt="" loading="lazy" style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
                ) : null}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography fontWeight={600}>
                    {item.item_name}
                    <FnbMenuBadges recommended={item.is_recommended} bestseller={item.is_bestseller} />
                  </Typography>
                  {item.description ? <Typography variant="caption" color="text.secondary" display="block">{item.description}</Typography> : null}
                  <Typography variant="body2" fontWeight={700}>{baht(Number(item.price))}</Typography>
                </Box>
                {item.is_available ? null : <Chip size="small" label={t('sold_out')} />}
              </Stack>
            ))}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}
