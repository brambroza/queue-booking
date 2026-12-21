'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControlLabel,
  Link,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from '@/lib/i18n/useTranslation';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import TableChartRoundedIcon from '@mui/icons-material/TableChartRounded';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';

type Source = {
  id: string;
  branch_id: string | null;
  spreadsheet_id: string;
  sheet_name: string | null;
  enabled: boolean;
  sheet_url: string;
};

type SheetState = {
  migrated: boolean;
  addon: { active: boolean; expires_on: string | null } | null;
  service_account_email: string;
  sources: Source[];
};

type TestResult = {
  ok: boolean;
  error: string | null;
  today: string;
  found: string[];
  today_count: number;
  skipped: Array<{ row: number; reason: string }>;
  skipped_count: number;
  preview: Array<{ queue_number: string; status: string; name: string | null; service: string | null; room: string | null; time: string | null; emergency: boolean }>;
};

type Branch = { id: string; branch_name: string };

const SHOP_WIDE = '';
const TEMPLATE_URL = '/templates/vet-queue-sheet-template.csv';
const GUIDE_URL = '/docs/sheet-signage-guide.html';

/** Statuses with a text in `portalOps` (`sheet_status_<status>`); others show as stored. */
const KNOWN_STATUSES = ['waiting', 'called', 'serving', 'completed'];

/**
 * Add-on "จอคิวจาก Google Sheet": link a sheet to a display scope, test how it is
 * read, and switch the TV feed from bookings to the sheet. Shops without the
 * add-on see what it does and who to contact.
 */
export function SheetSourceCard() {
  const { t } = useTranslation('portalOps');
  // Read inside callbacks that must not change identity when texts reload.
  const tRef = useRef(t);
  tRef.current = t;
  const { push } = useToast();
  const confirm = useConfirm();
  const [state, setState] = useState<SheetState | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [branchId, setBranchId] = useState(SHOP_WIDE);
  const [sheetUrl, setSheetUrl] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const sRes = await fetch('/api/signage-sheet', { cache: 'no-store' });
      const s = (await sRes.json()) as { data?: SheetState; error?: string };
      if (!sRes.ok || !s.data) throw new Error(s.error ?? tRef.current('sheet_load_failed'));
      setState(s.data);
      // Branches only feed the scope picker, which only exists for shops with the add-on.
      if (s.data.migrated && s.data.addon?.active) {
        const bRes = await fetch('/api/branches', { cache: 'no-store' });
        const b = (await bRes.json().catch(() => ({}))) as { data?: Branch[] };
        setBranches(b.data ?? []);
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : tRef.current('load_failed'));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Fill the form from the saved source of the chosen scope.
  useEffect(() => {
    const saved = state?.sources.find((s) => (s.branch_id ?? SHOP_WIDE) === branchId);
    setSheetUrl(saved?.sheet_url ?? '');
    setSheetName(saved?.sheet_name ?? '');
    setEnabled(Boolean(saved?.enabled));
    setTest(null);
  }, [state, branchId]);

  const saved = state?.sources.find((s) => (s.branch_id ?? SHOP_WIDE) === branchId) ?? null;
  const anyEnabled = state?.sources.some((s) => s.enabled) ?? false;

  async function runTest() {
    if (!sheetUrl.trim()) return;
    setTesting(true);
    try {
      const res = await fetch('/api/signage-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', branch_id: branchId || null, sheet_url: sheetUrl, sheet_name: sheetName || null }),
      });
      const j = (await res.json()) as { data?: TestResult; error?: string };
      if (!res.ok || !j.data) throw new Error(j.error ?? t('sheet_test_failed'));
      setTest(j.data);
    } catch (e) {
      push(e instanceof Error ? e.message : t('sheet_test_failed'), 'error');
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (enabled && !saved?.enabled) {
      const ok = await confirm({
        tone: 'warning',
        title: t('sheet_enable_title'),
        description: t('sheet_enable_desc'),
        context: { primary: branchId ? branches.find((b) => b.id === branchId)?.branch_name ?? t('branch') : t('all_branches'), secondary: sheetName || t('sheet_first_tab') },
        confirmLabel: t('sheet_enable_confirm'),
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/signage-sheet', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_id: branchId || null, sheet_url: sheetUrl, sheet_name: sheetName || null, enabled }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? t('save_failed'));
      push(enabled ? t('sheet_saved_on') : t('saved'), 'success');
      await load();
    } catch (e) {
      push(e instanceof Error ? e.message : t('save_failed'), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function copyEmail() {
    if (!state?.service_account_email) return;
    try {
      await navigator.clipboard.writeText(state.service_account_email);
      push(t('sheet_email_copied'), 'success');
    } catch {
      push(t('copy_failed'), 'error');
    }
  }

  const header = (
    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 1.5 }}>
      <TableChartRoundedIcon color="success" />
      <Box sx={{ flex: 1 }}>
        <Typography variant="subtitle1" fontWeight={700}>{t('sheet_title')}</Typography>
        <Typography variant="caption" color="text.secondary">{t('sheet_subtitle')}</Typography>
      </Box>
      <Chip size="small" color={anyEnabled ? 'success' : 'default'} label={anyEnabled ? t('sheet_chip_on') : t('sheet_chip_off')} />
    </Stack>
  );

  // The card exists only for shops a super_admin switched the add-on on for.
  // Not migrated, not bought, expired, or the first load failed: render nothing.
  if (!state?.migrated || !state.addon?.active) return null;

  if (loadError) {
    return (
      <Card variant="outlined" sx={{ borderRadius: 2, mb: 2 }}>
        <CardContent>
          {header}
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>{t('retry')}</Button>}>{loadError}</Alert>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card variant="outlined" sx={{ borderRadius: 2, mb: 2 }}>
      <CardContent>
        {header}
        {state.addon.expires_on ? (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
            {t('sheet_addon_until', undefined, { date: state.addon.expires_on })}
          </Typography>
        ) : null}

        <Stack spacing={2}>
          <TextField select size="small" label={t('sheet_scope')} value={branchId} onChange={(e) => setBranchId(e.target.value)} sx={{ maxWidth: 360 }}>
            <MenuItem value={SHOP_WIDE}>{t('sheet_scope_all')}</MenuItem>
            {branches.map((b) => <MenuItem key={b.id} value={b.id}>{b.branch_name}</MenuItem>)}
          </TextField>

          <Box>
            <Typography variant="body2" fontWeight={600}>{t('sheet_step1')}</Typography>
            <Typography variant="body2" color="text.secondary">
              {t('sheet_step1_hint')}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
              <Button size="small" variant="outlined" startIcon={<DownloadRoundedIcon />} href={TEMPLATE_URL} download>{t('sheet_template')}</Button>
              <Button size="small" variant="text" href={GUIDE_URL} target="_blank" rel="noopener">{t('sheet_guide')}</Button>
            </Stack>
          </Box>

          <Box>
            <Typography variant="body2" fontWeight={600}>{t('sheet_step2')}</Typography>
            {state.service_account_email ? (
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{state.service_account_email}</Typography>
                <Button size="small" startIcon={<ContentCopyRoundedIcon />} onClick={() => void copyEmail()}>{t('copy')}</Button>
              </Stack>
            ) : (
              <Alert severity="warning" sx={{ mt: 0.5 }}>{t('sheet_no_account')}</Alert>
            )}
            <Typography variant="caption" color="text.secondary">{t('sheet_private')}</Typography>
          </Box>

          <Box>
            <Typography variant="body2" fontWeight={600}>{t('sheet_step3')}</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 1 }}>
              <TextField size="small" fullWidth label={t('sheet_url')} placeholder="https://docs.google.com/spreadsheets/d/…" value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} />
              <TextField size="small" label={t('sheet_tab')} placeholder={t('sheet_first_tab')} value={sheetName} onChange={(e) => setSheetName(e.target.value)} sx={{ minWidth: 200 }} />
              <Button variant="outlined" disabled={testing || !sheetUrl.trim()} onClick={() => void runTest()} sx={{ whiteSpace: 'nowrap' }}>
                {testing ? <CircularProgress size={18} /> : t('sheet_test')}
              </Button>
            </Stack>
            {saved ? (
              <Link href={saved.sheet_url} target="_blank" rel="noopener" variant="caption">{t('sheet_open_saved')}</Link>
            ) : null}
          </Box>

          {test ? <TestResultView result={test} /> : null}

          <Box>
            <Typography variant="body2" fontWeight={600}>{t('sheet_step4')}</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }} sx={{ mt: 0.5 }}>
              <FormControlLabel
                control={<Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />}
                label={enabled ? t('sheet_switch_on') : t('sheet_switch_off')}
              />
              <Button variant="contained" disabled={saving || !sheetUrl.trim()} onClick={() => void save()}>
                {saving ? <CircularProgress size={18} color="inherit" /> : t('save')}
              </Button>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {t('sheet_note')}
            </Typography>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}

/** What the test read: columns found, today's count, rows it could not read, first 10 rows. */
function TestResultView({ result }: { result: TestResult }) {
  const { t } = useTranslation('portalOps');
  if (!result.ok) return <Alert severity="error">{result.error ?? t('sheet_read_failed')}</Alert>;
  return (
    <Stack spacing={1}>
      <Alert severity={result.skipped_count > 0 ? 'warning' : 'success'}>
        {t('sheet_test_ok', undefined, { today: result.today, count: result.today_count, columns: result.found.length })}
        {result.skipped_count > 0 ? ` · ${t('sheet_test_skipped', undefined, { n: result.skipped_count })}` : ''}
      </Alert>
      {result.skipped.length > 0 ? (
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {result.skipped.map((s) => (
            <Typography key={`${s.row}-${s.reason}`} component="li" variant="caption" color="warning.main">{t('sheet_row_reason', undefined, { row: s.row, reason: s.reason })}</Typography>
          ))}
        </Box>
      ) : null}
      {result.preview.length > 0 ? (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('col_queue')}</TableCell>
                <TableCell>{t('col_name')}</TableCell>
                <TableCell>{t('col_department')}</TableCell>
                <TableCell>{t('col_room')}</TableCell>
                <TableCell>{t('col_time')}</TableCell>
                <TableCell>{t('col_status')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {result.preview.map((p) => (
                <TableRow key={`${p.queue_number}-${p.name}`}>
                  <TableCell>{p.queue_number}</TableCell>
                  <TableCell>{p.name ?? '-'}</TableCell>
                  <TableCell>{p.service ?? '-'}</TableCell>
                  <TableCell>{p.room ?? '-'}</TableCell>
                  <TableCell>{p.time ?? '-'}</TableCell>
                  <TableCell>{p.emergency ? <Chip size="small" color="error" label={t('sheet_emergency')} sx={{ mr: 0.5 }} /> : null}{KNOWN_STATUSES.includes(p.status) ? t(`sheet_status_${p.status}`) : p.status}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      ) : null}
    </Stack>
  );
}
