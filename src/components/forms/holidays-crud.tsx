'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EventRoundedIcon from '@mui/icons-material/EventRounded';
import StorefrontRoundedIcon from '@mui/icons-material/StorefrontRounded';
import { Chip } from '@mui/material';
import { MobileCardList } from '@/components/ui/responsive-table';
import { MobileRecordCard } from '@/components/ui/mobile-record-card';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { TablePaginationControls } from '@/components/ui/table-pagination-controls';
import { ActionIconGroup } from '@/components/ui/action-icon-group';
import { formatDateDMY } from '@/lib/utils/date-format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import AddRoundedIcon from '@mui/icons-material/AddRounded';

type Branch = { id: string; branch_name: string };
type Holiday = {
  id: string;
  branch_id?: string | null;
  holiday_date: string;
  reason?: string | null;
  branches?: { branch_name?: string } | null;
};

type Draft = {
  id?: string;
  branch_id: string;
  holiday_date: string;
  reason: string;
};

const EMPTY_DRAFT: Draft = {
  branch_id: '',
  holiday_date: '',
  reason: '',
};

/**
 * Weekday name for a `YYYY-MM-DD` date, or null when the date is malformed.
 * @param isoDate Date to name.
 * @param tr Translator of `portalCatalog`.
 */
function weekdayLabel(isoDate: string, tr: (key: string) => string): string | null {
  const d = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : tr(`hol_wd_${d.getDay()}`);
}

export function HolidaysCrud() {
  const { t: tr } = useTranslation('portalCatalog');
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Holiday[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const pagedRows = useMemo(() => rows.slice((page - 1) * rowsPerPage, page * rowsPerPage), [rows, page, rowsPerPage]);

  async function load() {
    const [holidayRes, brRes] = await Promise.all([fetch('/api/holidays', { cache: 'no-store' }), fetch('/api/branches', { cache: 'no-store' })]);
    const [holidayJson, brJson] = await Promise.all([holidayRes.json(), brRes.json()]);

    if (!holidayRes.ok) return push(holidayJson.error ?? tr('hol_load_failed'), 'error');
    if (!brRes.ok) return push(brJson.error ?? tr('wh_branches_load_failed'), 'error');

    setRows((holidayJson.data ?? []) as Holiday[]);
    setBranches((brJson.data ?? []) as Branch[]);
  }

  useEffect(() => {
    void load();
  }, []);

  function openCreate() {
    setDraft({ ...EMPTY_DRAFT });
    setDrawerOpen(true);
  }

  function openEdit(row: Holiday) {
    setDraft({
      id: row.id,
      branch_id: row.branch_id ?? '',
      holiday_date: row.holiday_date,
      reason: row.reason ?? '',
    });
    setDrawerOpen(true);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    const payload = {
      branch_id: draft.branch_id || null,
      holiday_date: draft.holiday_date,
      reason: draft.reason || null,
    };

    const res = await fetch('/api/holidays', {
      method: draft.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft.id ? { id: draft.id, ...payload } : payload),
    }).catch(() => null);
    if (!res) {
      setSaving(false);
      push(tr('network_error'), 'error');
      return;
    }
    const json = await res.json().catch(() => ({}));
    setSaving(false);

    if (!res.ok) return push(json.error ?? tr('save_failed'), 'error');

    push(draft.id ? tr('hol_updated') : tr('hol_created'));
    setDrawerOpen(false);
    setDraft(EMPTY_DRAFT);
    void load();
  }

  async function onDelete(row: Holiday) {
    const ok = await confirm({
      tone: 'error',
      title: tr('hol_delete_title'),
      description: tr('hol_delete_desc'),
      context: {
        primary: formatDateDMY(row.holiday_date),
        secondary: [row.branches?.branch_name ?? tr('all_branches'), row.reason].filter(Boolean).join(' · '),
      },
      confirmLabel: tr('hol_delete_confirm'),
    });
    if (!ok) return;
    const res = await fetch(`/api/holidays?id=${row.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? tr('delete_failed'), 'error');
    push(tr('hol_deleted'));
    void load();
  }

  return (
    <div className="space-y-4">
      {/* Phones: title row then a full-width 44px button. sm+: title left, button right (unchanged). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">{tr('hol_heading')}</h3>
          <p className="text-xs text-slate-500 sm:hidden">{tr('crud_count', undefined, { n: rows.length })}</p>
        </div>
        <button className="btn-primary inline-flex min-h-[44px] items-center gap-1.5 sm:min-h-0" onClick={openCreate}>
          <AddRoundedIcon fontSize="small" />
          {tr('hol_add')}
        </button>
      </div>

      <div className="card p-4">
        {rows.length === 0 ? (
          <EmptyState
            title={tr('hol_empty_title')}
            description={tr('hol_empty_desc')}
            actionLabel={tr('hol_add')}
            onAction={openCreate}
            icon="📅"
          />
        ) : (
          <>
          {/* Phones: one card per holiday, same look as /portal/services. */}
          <MobileCardList
            rows={pagedRows}
            rowKey={(r) => r.id}
            columns={[]}
            renderCard={(r) => {
              const weekday = weekdayLabel(r.holiday_date, tr);
              return (
                <MobileRecordCard
                  title={formatDateDMY(r.holiday_date)}
                  subtitle={r.reason || undefined}
                  tags={
                    <>
                      {weekday ? <Chip size="small" variant="outlined" color="primary" icon={<EventRoundedIcon />} label={weekday} /> : null}
                      <Chip size="small" variant="outlined" icon={<StorefrontRoundedIcon />} label={r.branches?.branch_name ?? tr('all_branches')} />
                    </>
                  }
                  onEdit={() => openEdit(r)}
                  onDelete={() => void onDelete(r)}
                />
              );
            }}
            sx={{ display: { xs: 'flex', sm: 'none' }, mx: -2, mt: -2, p: 1.5, bgcolor: 'action.hover' }}
          />
          <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr>
                <th className="px-2 py-2 text-left">{tr('date')}</th>
                <th className="px-2 py-2 text-left">{tr('branch')}</th>
                <th className="px-2 py-2 text-left">{tr('hol_reason')}</th>
                <th className="px-2 py-2 text-right">{tr('manage')}</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-2 py-2">{formatDateDMY(r.holiday_date)}</td>
                  <td className="px-2 py-2">{r.branches?.branch_name ?? tr('all_branches')}</td>
                  <td className="px-2 py-2">{r.reason || '-'}</td>
                  <td className="px-2 py-2 text-right">
                    <ActionIconGroup
                      actions={[
                        { key: 'edit', icon: <EditOutlinedIcon fontSize="small" />, labelKey: 'common.edit', fallbackLabel: tr('edit'), onClick: () => openEdit(r) },
                        { key: 'delete', icon: <DeleteOutlineIcon fontSize="small" />, labelKey: 'common.delete', fallbackLabel: tr('delete'), color: 'error', onClick: () => void onDelete(r) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </>
        )}

        {rows.length > 0 ? (
          <TablePaginationControls
            page={page}
            rowsPerPage={rowsPerPage}
            total={rows.length}
            onPageChange={setPage}
            onRowsPerPageChange={(v) => { setRowsPerPage(v); setPage(1); }}
          />
        ) : null}
      </div>

      {drawerOpen ? (
        <>
          <button className="fixed inset-0 z-40 bg-slate-900/30" onClick={() => setDrawerOpen(false)} aria-label={tr('close_drawer')} />
          <aside className="fixed right-0 top-0 z-50 h-dvh w-full overflow-y-auto bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:w-[60%]">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="text-lg font-semibold">{draft.id ? tr('hol_edit') : tr('hol_add')}</h4>
              <button className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('close')}</button>
            </div>

            <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
              <input className="input" type="date" value={draft.holiday_date} onChange={(e) => setDraft((p) => ({ ...p, holiday_date: e.target.value }))} required />
              <select className="input" value={draft.branch_id} onChange={(e) => setDraft((p) => ({ ...p, branch_id: e.target.value }))}>
                <option value="">{tr('all_branches')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
              </select>
              <input className="input sm:col-span-2" value={draft.reason} onChange={(e) => setDraft((p) => ({ ...p, reason: e.target.value }))} placeholder={tr('hol_reason_ph')} />

              <div className="sm:col-span-2 flex gap-2 pt-2">
                <button className="btn-primary" disabled={saving}>{saving ? tr('saving') : tr('save')}</button>
                <button type="button" className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('cancel')}</button>
              </div>
            </form>
          </aside>
        </>
      ) : null}

    </div>
  );
}
