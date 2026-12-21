'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, FormControl, Grid, InputLabel, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import AddAlertRoundedIcon from '@mui/icons-material/AddAlertRounded';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import type { NotificationCategory, NotificationItem as TNotificationItem, NotificationPriority } from '@/types/notification';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';

const CATEGORIES: NotificationCategory[] = ['bookings', 'operations', 'customers', 'billing', 'system', 'marketing'];
const PRIORITIES: NotificationPriority[] = ['low', 'medium', 'high', 'critical'];

export default function NotificationsPage() {
  const { push } = useToast();
  const { t: tb } = useTranslation('portalBookings');
  // `load` is an effect dependency: it reads the translator through a ref so a text reload never refetches.
  const tbRef = useRef(tb);
  tbRef.current = tb;
  const [rows, setRows] = useState<TNotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<NotificationCategory | ''>('');
  const [priority, setPriority] = useState<NotificationPriority | ''>('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const limit = 20;

  const canLoadMore = useMemo(() => offset + rows.length < total, [offset, rows.length, total]);

  const load = useCallback(async (reset = true) => {
    setLoading(true);
    const useOffset = reset ? 0 : offset + limit;
    const params = new URLSearchParams({ limit: String(limit), offset: String(useOffset) });
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    if (priority) params.set('priority', priority);
    if (unreadOnly) params.set('unread_only', 'true');
    let res: Response;
    let json: { error?: string; data?: TNotificationItem[]; pagination?: { total?: number } };
    try {
      res = await fetch(`/api/notifications?${params.toString()}`, { cache: 'no-store' });
      json = await res.json().catch(() => ({}));
    } catch {
      setLoading(false);
      return push(tbRef.current('network_error'), 'error');
    }
    setLoading(false);
    if (!res.ok) return push(json.error ?? tbRef.current('nt_load_failed'), 'error');
    setTotal(json.pagination?.total ?? 0);
    if (reset) {
      setOffset(0);
      setRows(json.data ?? []);
      return;
    }
    setOffset(useOffset);
    setRows((prev) => [...prev, ...(json.data ?? [])]);
  }, [q, category, priority, unreadOnly, offset, push]);

  useEffect(() => {
    void load(true);
  }, [load]);

  /** PATCH a notification action; toast the result (success only when a message is given). */
  async function patchAction(body: Record<string, string>, errorMessage: string, successMessage?: string) {
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return push(json.error ?? errorMessage, 'error');
      if (successMessage) push(successMessage);
      await load(true);
    } catch {
      push(tb('network_error'), 'error');
    }
  }

  const markRead = (id: string) => patchAction({ action: 'mark_read', id }, tb('nt_mark_read_failed'));
  const archive = (id: string) => patchAction({ action: 'archive', id }, tb('nt_archive_failed'), tb('nt_archived'));
  const markAllRead = () => patchAction({ action: 'mark_all_read' }, tb('nt_mark_all_failed'), tb('nt_all_read'));

  async function createDevNotification() {
    const res = await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dev_test: true,
        type: 'system_info',
        category: 'system',
        priority: 'medium',
        title: tb('nt_test_title'),
        message: tb('nt_test_message'),
      }),
    });
    const json = await res.json();
    if (!res.ok) return push(json.error ?? tb('nt_test_failed'), 'error');
    push(tb('nt_test_created'));
    await load(true);
  }

  return (
    <Stack spacing={2}>
      <Card>
        <CardContent>
          <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" spacing={1}>
            <Box>
              <Typography variant="h6" fontWeight={800}>{tb('nt_center')}</Typography>
              <Typography variant="body2" color="text.secondary">{tb('nt_center_desc')}</Typography>
            </Box>
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" onClick={() => void markAllRead()}>{tb('nt_mark_all_read')}</Button>
              {process.env.NODE_ENV === 'development' ? (
                <Button variant="contained" startIcon={<AddAlertRoundedIcon />} onClick={() => void createDevNotification()}>
                  {tb('nt_test_button')}
                </Button>
              ) : null}
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Grid container spacing={1.2}>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField size="small" fullWidth label={tb('nt_search')} value={q} onChange={(e) => setQ(e.target.value)} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <FormControl size="small" fullWidth>
                <InputLabel>{tb('nt_category')}</InputLabel>
                <Select value={category} label={tb('nt_category')} onChange={(e) => setCategory(e.target.value as NotificationCategory | '')}>
                  <MenuItem value="">{tb('nt_all')}</MenuItem>
                  {CATEGORIES.map((x) => <MenuItem key={x} value={x}>{tb(`nt_cat_${x}`, x)}</MenuItem>)}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <FormControl size="small" fullWidth>
                <InputLabel>{tb('nt_priority')}</InputLabel>
                <Select value={priority} label={tb('nt_priority')} onChange={(e) => setPriority(e.target.value as NotificationPriority | '')}>
                  <MenuItem value="">{tb('nt_all')}</MenuItem>
                  {PRIORITIES.map((x) => <MenuItem key={x} value={x}>{tb(`nt_pri_${x}`, x)}</MenuItem>)}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 2 }}>
              <Button fullWidth variant={unreadOnly ? 'contained' : 'outlined'} onClick={() => setUnreadOnly((v) => !v)}>
                {unreadOnly ? tb('nt_unread_only') : tb('nt_all')}
              </Button>
            </Grid>
          </Grid>
          <Stack direction="row" spacing={1} sx={{ mt: 1.2 }}>
            <Button variant="outlined" onClick={() => void load(true)}>{tb('nt_apply')}</Button>
            <Button variant="text" onClick={() => {
              setQ('');
              setCategory('');
              setPriority('');
              setUnreadOnly(false);
              void load(true);
            }}>{tb('nt_reset')}</Button>
          </Stack>
        </CardContent>
      </Card>

      {rows.length === 0 && !loading ? <Alert severity="info">{tb('nt_empty')}</Alert> : null}

      <Stack spacing={1}>
        {rows.map((item) => (
          <NotificationItem key={item.id} item={item} onMarkRead={(id) => void markRead(id)} onArchive={(id) => void archive(id)} />
        ))}
      </Stack>

      {canLoadMore ? (
        <Stack alignItems="center">
          <Button disabled={loading} variant="outlined" onClick={() => void load(false)}>{loading ? tb('nt_loading') : tb('nt_load_more')}</Button>
        </Stack>
      ) : null}
    </Stack>
  );
}
