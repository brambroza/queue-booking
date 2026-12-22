'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AccessTimeRoundedIcon from '@mui/icons-material/AccessTimeRounded';
import LocalCafeRoundedIcon from '@mui/icons-material/LocalCafeRounded';
import TimerRoundedIcon from '@mui/icons-material/TimerRounded';
import { MobileCardList } from '@/components/ui/responsive-table';
import { MobileRecordCard } from '@/components/ui/mobile-record-card';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { TablePaginationControls } from '@/components/ui/table-pagination-controls';
import { ActionIconGroup } from '@/components/ui/action-icon-group';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { breakTimeIssue } from '@/lib/booking/working-hours-break';

type Branch = { id: string; branch_name: string };
type WorkingHour = {
  id: string;
  branch_id: string;
  weekday: number;
  open_time: string;
  close_time: string;
  break_start?: string | null;
  break_end?: string | null;
  slot_interval_minutes: number;
  active: boolean;
  branches?: { branch_name?: string } | null;
};

type Draft = {
  id?: string;
  branch_id: string;
  weekday: string;
  open_time: string;
  close_time: string;
  break_start: string;
  break_end: string;
  slot_interval_minutes: string;
  active: boolean;
};


const EMPTY_DRAFT: Draft = {
  branch_id: '',
  weekday: '1',
  open_time: '09:00',
  close_time: '18:00',
  break_start: '',
  break_end: '',
  slot_interval_minutes: '30',
  active: true,
};

/**
 * Optional time field with its own "ล้าง" button.
 *
 * The native time picker only offers a clear action on Android Chrome. iOS and
 * iPadOS (every browser there is WebKit) have none, and they fill in the
 * current time as soon as an empty field is tapped, so an owner could not
 * remove a break once set. The button is shown on every device whenever the
 * field has a value, so no user-agent detection is needed.
 *
 * @param props.label Field name, used for the clear button's accessible label.
 * @param props.value Current value as "HH:mm", or '' when unset.
 * @param props.onChange Called with the new value; '' when cleared.
 */
function ClearableTimeInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const { t: tr } = useTranslation('portalCatalog');
  return (
    <div className="flex items-center gap-2">
      <input className="input min-w-0 flex-1" type="time" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      {value ? (
        <button
          type="button"
          className="btn-outline min-h-[44px] shrink-0 sm:min-h-0"
          aria-label={tr('wh_clear_field', undefined, { label })}
          onClick={() => onChange('')}
        >
          {tr('clear')}
        </button>
      ) : null}
    </div>
  );
}

export function WorkingHoursCrud() {
  const { t: tr } = useTranslation('portalCatalog');
  /** Weekday names indexed by `weekday` (0 = Sunday). */
  const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6].map((d) => tr(`wdl_${d}`));
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<WorkingHour[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  // Creating one weekday at a time meant seven drawer submits to open a shop
  // all week, which is where most owners stopped. Creation is multi-day.
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const pagedRows = useMemo(() => rows.slice((page - 1) * rowsPerPage, page * rowsPerPage), [rows, page, rowsPerPage]);

  async function load() {
    const [hrsRes, brRes] = await Promise.all([fetch('/api/working-hours', { cache: 'no-store' }), fetch('/api/branches', { cache: 'no-store' })]);
    const [hrs, br] = await Promise.all([hrsRes.json(), brRes.json()]);
    if (!hrsRes.ok) return push(hrs.error ?? tr('wh_load_failed'), 'error');
    if (!brRes.ok) return push(br.error ?? tr('wh_branches_load_failed'), 'error');
    setRows((hrs.data ?? []) as WorkingHour[]);
    setBranches((br.data ?? []) as Branch[]);
  }

  useEffect(() => {
    void load();
  }, []);

  function openCreate() {
    setDraft({ ...EMPTY_DRAFT, branch_id: branches[0]?.id ?? '' });
    setSelectedWeekdays([1, 2, 3, 4, 5]);
    setDrawerOpen(true);
  }

  function toggleWeekday(idx: number) {
    setSelectedWeekdays((prev) => (prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx].sort()));
  }

  function openEdit(row: WorkingHour) {
    setDraft({
      id: row.id,
      branch_id: row.branch_id,
      weekday: String(row.weekday),
      open_time: String(row.open_time).slice(0, 5),
      close_time: String(row.close_time).slice(0, 5),
      break_start: row.break_start ? String(row.break_start).slice(0, 5) : '',
      break_end: row.break_end ? String(row.break_end).slice(0, 5) : '',
      slot_interval_minutes: String(row.slot_interval_minutes),
      active: Boolean(row.active),
    });
    setDrawerOpen(true);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    // Same rule as the API, checked first so the owner gets the reason at once.
    const breakIssue = breakTimeIssue(draft);
    if (breakIssue) return push(breakIssue.message, 'error');

    const basePayload = {
      branch_id: draft.branch_id,
      open_time: draft.open_time,
      close_time: draft.close_time,
      break_start: draft.break_start || null,
      break_end: draft.break_end || null,
      slot_interval_minutes: Number(draft.slot_interval_minutes),
      active: draft.active,
    };

    if (draft.id) {
      setSaving(true);
      const res = await fetch('/api/working-hours', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: draft.id, weekday: Number(draft.weekday), ...basePayload }),
      }).catch(() => null);
      if (!res) {
        setSaving(false);
        push(tr('network_error'), 'error');
        return;
      }
      const json = await res.json().catch(() => ({}));
      setSaving(false);
      if (!res.ok) return push(json.error ?? tr('save_failed'), 'error');
      push(tr('wh_updated'));
    } else {
      if (selectedWeekdays.length === 0) return push(tr('wh_pick_day'), 'error');

      setSaving(true);
      const results = await Promise.all(
        selectedWeekdays.map(async (weekday) => {
          const res = await fetch('/api/working-hours', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ weekday, ...basePayload }),
          }).catch(() => null);
          if (!res) return { weekday, ok: false, error: tr('network_error') };
          const json = await res.json().catch(() => ({}));
          return { weekday, ok: res.ok, error: json.error as string | undefined };
        })
      );
      setSaving(false);

      const failed = results.filter((r) => !r.ok);
      if (failed.length === results.length) {
        return push(failed[0]?.error ?? tr('save_failed'), 'error');
      }
      if (failed.length > 0) {
        push(tr('wh_partial', undefined, { ok: results.length - failed.length, failed: failed.length }), 'error');
      } else {
        push(tr('wh_created', undefined, { n: results.length }));
      }
    }

    setDrawerOpen(false);
    setDraft(EMPTY_DRAFT);
    void load();
  }

  async function onDelete(row: WorkingHour) {
    const ok = await confirm({
      tone: 'error',
      title: tr('wh_delete_title'),
      description: tr('wh_delete_desc'),
      context: {
        primary: `${WEEKDAYS[row.weekday] ?? row.weekday} · ${row.open_time.slice(0, 5)}–${row.close_time.slice(0, 5)}`,
        secondary: row.branches?.branch_name ?? undefined,
        avatar: (WEEKDAYS[row.weekday] ?? '').slice(0, 2),
      },
      confirmLabel: tr('wh_delete_confirm'),
    });
    if (!ok) return;
    const res = await fetch(`/api/working-hours?id=${row.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? tr('delete_failed'), 'error');
    push(tr('wh_deleted'));
    void load();
  }

  return (
    <div className="space-y-4">
      {/* Phones: title row then a full-width 44px button. sm+: title left, button right (unchanged). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">{tr('wh_heading')}</h3>
          <p className="text-xs text-slate-500 sm:hidden">{tr('crud_count', undefined, { n: rows.length })}</p>
        </div>
        <button className="btn-primary inline-flex min-h-[44px] items-center gap-1.5 sm:min-h-0" onClick={openCreate}>
          <AddRoundedIcon fontSize="small" />
          {tr('wh_add')}
        </button>
      </div>

      <div className="card p-4">
        {rows.length === 0 ? (
          <EmptyState
            title={tr('wh_empty_title')}
            description={tr('wh_empty_desc')}
            actionLabel={tr('wh_empty_action')}
            onAction={openCreate}
            icon="🕘"
          />
        ) : (
          <>
          {/* Phones: one card per working day, same look as /portal/services. */}
          <MobileCardList
            rows={pagedRows}
            rowKey={(r) => r.id}
            columns={[]}
            renderCard={(r) => (
              <MobileRecordCard
                title={WEEKDAYS[r.weekday] ?? String(r.weekday)}
                subtitle={r.branches?.branch_name ?? undefined}
                status={{ active: r.active, inactiveLabel: tr('wh_closed') }}
                stats={[
                  { icon: <AccessTimeRoundedIcon />, value: `${String(r.open_time).slice(0, 5)}–${String(r.close_time).slice(0, 5)}`, label: tr('wh_open_close') },
                  { icon: <LocalCafeRoundedIcon />, value: r.break_start ? `${String(r.break_start).slice(0, 5)}–${String(r.break_end ?? '').slice(0, 5)}` : '-', label: tr('wh_break') },
                  { icon: <TimerRoundedIcon />, value: tr('svc_minutes', undefined, { n: r.slot_interval_minutes }), label: tr('wh_per_slot') },
                ]}
                onEdit={() => openEdit(r)}
                onDelete={() => void onDelete(r)}
              />
            )}
            sx={{ display: { xs: 'flex', sm: 'none' }, mx: -2, mt: -2, p: 1.5, bgcolor: 'action.hover' }}
          />
          <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr>
                <th className="px-2 py-2 text-left">{tr('branch')}</th>
                <th className="px-2 py-2 text-left">{tr('day')}</th>
                <th className="px-2 py-2 text-left">{tr('wh_col_hours')}</th>
                <th className="px-2 py-2 text-left">{tr('wh_break')}</th>
                <th className="px-2 py-2 text-left">{tr('wh_slot')}</th>
                <th className="px-2 py-2 text-left">{tr('status')}</th>
                <th className="px-2 py-2 text-right">{tr('manage')}</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-2 py-2">{r.branches?.branch_name ?? '-'}</td>
                  <td className="px-2 py-2">{WEEKDAYS[r.weekday] ?? r.weekday}</td>
                  <td className="px-2 py-2">{String(r.open_time).slice(0, 5)} - {String(r.close_time).slice(0, 5)}</td>
                  <td className="px-2 py-2">{r.break_start ? `${String(r.break_start).slice(0, 5)} - ${String(r.break_end ?? '').slice(0, 5)}` : '-'}</td>
                  <td className="px-2 py-2">{tr('svc_minutes', undefined, { n: r.slot_interval_minutes })}</td>
                  <td className="px-2 py-2">{r.active ? tr('active') : tr('wh_closed')}</td>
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
              <h4 className="text-lg font-semibold">{draft.id ? tr('wh_edit') : tr('wh_add')}</h4>
              <button className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('close')}</button>
            </div>

            <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('branch')}</label>
                <select className="input" value={draft.branch_id} onChange={(e) => setDraft((p) => ({ ...p, branch_id: e.target.value }))} required>
                  <option value="">{tr('pick_branch')}</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                </select>
              </div>

              {draft.id ? (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600">{tr('wh_weekday')}</label>
                  <select className="input" value={draft.weekday} onChange={(e) => setDraft((p) => ({ ...p, weekday: e.target.value }))} required>
                    {WEEKDAYS.map((name, idx) => <option key={name} value={idx}>{name}</option>)}
                  </select>
                </div>
              ) : (
                <div className="space-y-2 sm:col-span-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs font-medium text-slate-600">{tr('wh_weekday')}</label>
                    <button type="button" className="text-xs font-medium text-emerald-700 underline" onClick={() => setSelectedWeekdays([0, 1, 2, 3, 4, 5, 6])}>
                      {tr('every_day')}
                    </button>
                    <button type="button" className="text-xs font-medium text-emerald-700 underline" onClick={() => setSelectedWeekdays([1, 2, 3, 4, 5])}>
                      {tr('wh_mon_fri')}
                    </button>
                    <button type="button" className="text-xs font-medium text-emerald-700 underline" onClick={() => setSelectedWeekdays([0, 6])}>
                      {tr('wh_sat_sun')}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((name, idx) => {
                      const active = selectedWeekdays.includes(idx);
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => toggleWeekday(idx)}
                          className={`rounded-full border px-3 py-1 text-xs transition ${
                            active ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-700' : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-500">
                    {tr('wh_multi_hint')}
                  </p>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('open_time')}</label>
                <input className="input" type="time" value={draft.open_time} onChange={(e) => setDraft((p) => ({ ...p, open_time: e.target.value }))} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('close_time')}</label>
                <input className="input" type="time" value={draft.close_time} onChange={(e) => setDraft((p) => ({ ...p, close_time: e.target.value }))} required />
                <p className="text-xs text-slate-500">{tr('wh_midnight_hint')}</p>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('wh_break_start')}</label>
                <ClearableTimeInput label={tr('wh_break_start')} value={draft.break_start} onChange={(v) => setDraft((p) => ({ ...p, break_start: v }))} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('wh_break_end')}</label>
                <ClearableTimeInput label={tr('wh_break_end')} value={draft.break_end} onChange={(v) => setDraft((p) => ({ ...p, break_end: v }))} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('wh_slot_interval')}</label>
                <input className="input" type="number" min={5} max={180} value={draft.slot_interval_minutes} onChange={(e) => setDraft((p) => ({ ...p, slot_interval_minutes: e.target.value }))} required />
              </div>
              <p className="text-xs text-slate-500 sm:col-span-2">
                {tr('wh_capacity_note_before')} <a className="font-medium text-emerald-700 underline" href="/portal/services">{tr('service')}</a> {tr('wh_capacity_note_after')}
              </p>

              <label className="text-sm flex items-center gap-2 sm:col-span-2">
                <input type="checkbox" checked={draft.active} onChange={(e) => setDraft((p) => ({ ...p, active: e.target.checked }))} />
                {tr('active')}
              </label>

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
