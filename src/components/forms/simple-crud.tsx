'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { EmptyState } from '@/components/ui/empty-state';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import { TablePaginationControls } from '@/components/ui/table-pagination-controls';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { formatDateDMY } from '@/lib/utils/date-format';
import { isoToBangkokLocal } from '@/lib/booking/booking-release';
import AccessTimeRoundedIcon from '@mui/icons-material/AccessTimeRounded';
import TagRoundedIcon from '@mui/icons-material/TagRounded';
import { ActionIconGroup } from '@/components/ui/action-icon-group';
import { MobileCardList } from '@/components/ui/responsive-table';
import { MobileRecordCard } from '@/components/ui/mobile-record-card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { ImageUploader } from '@/components/forms/image-uploader';
import type { ShopImageKind } from '@/lib/storage/shop-assets';
import { useTranslation } from '@/lib/i18n/useTranslation';

type Column = {
  key: string;
  label: string;
  /** `image` = one uploaded photo (needs `imageKind`); stored as a URL, '' when none. */
  /** `select` = one of `options`; the option with value '' means "not set". */
  /** `datetime` = Bangkok wall-clock date + time; the API receives `YYYY-MM-DDTHH:mm`, '' when unset. */
  type?: 'text' | 'number' | 'time' | 'date' | 'datetime' | 'checkbox' | 'image' | 'select';
  imageKind?: ShopImageKind;
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** Field may be left empty; sent as ''. Default is required. */
  optional?: boolean;
  hint?: string;
};

export function SimpleCrud({
  endpoint,
  title,
  columns,
  defaults,
}: {
  endpoint: string;
  title: string;
  columns: Column[];
  defaults: Record<string, string | number | boolean>;
}) {
  const { t: tr, lang } = useTranslation('portalCatalog');
  /** Latest translator for `load`, which must not re-run when texts reload. */
  const trRef = useRef(tr);
  trRef.current = tr;
  /** `title` inside a sentence: lower case in English, as given in Thai. */
  const noun = lang === 'en' ? title.toLowerCase() : title;
  const { push } = useToast();
  const confirm = useConfirm();
  const { openPaywall } = useUpgrade();
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formSeed, setFormSeed] = useState<Record<string, string | number | boolean>>(defaults);
  /** Uploaded photo URL per `image` column; lives outside the uncontrolled form. */
  const [images, setImages] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(endpoint, { cache: 'no-store' }).catch(() => null);
    if (!res) {
      setLoading(false);
      push(trRef.current('network_error'), 'error');
      return;
    }
    const json = await res.json().catch(() => ({}));
    setRows(json.data ?? []);
    setPage(1);
    setLoading(false);
  }, [endpoint, push]);

  useEffect(() => { void load(); }, [load]);

  function openCreate() {
    setEditingId(null);
    setFormSeed(defaults);
    setImages({});
    setDrawerOpen(true);
  }

  function openEdit(row: Record<string, unknown>) {
    const next: Record<string, string | number | boolean> = { ...defaults };
    const nextImages: Record<string, string> = {};
    columns.forEach((c) => {
      const v = row[c.key];
      if (c.type === 'image') {
        if (typeof v === 'string' && v) nextImages[c.key] = v;
        return;
      }
      if (c.type === 'checkbox') next[c.key] = Boolean(v);
      else if (c.type === 'datetime') next[c.key] = isoToBangkokLocal(typeof v === 'string' ? v : null);
      else next[c.key] = String(v ?? defaults[c.key] ?? '');
    });
    setEditingId(String(row.id));
    setFormSeed(next);
    setImages(nextImages);
    setDrawerOpen(true);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    const payload = { ...defaults } as Record<string, unknown>;

    columns.forEach((c) => {
      if (c.type === 'image') payload[c.key] = images[c.key] ?? '';
      else if (c.type === 'checkbox') payload[c.key] = formData.get(c.key) === 'on';
      else payload[c.key] = formData.get(c.key);
    });
    if (editingId) payload.id = editingId;

    setSaving(true);
    const res = await fetch(endpoint, {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);
    if (!res) {
      setSaving(false);
      push(tr('network_error'), 'error');
      return;
    }
    const json = await res.json().catch(() => ({}));
    setSaving(false);

    const paywall = readPaywallDetail(res, json);
    if (paywall) {
      openPaywall(paywall);
      return;
    }

    if (!res.ok) {
      push(json.error ?? tr('save_failed'), 'error');
      return;
    }

    push(tr('saved'));
    form.reset();
    setEditingId(null);
    setFormSeed(defaults);
    setDrawerOpen(false);
    void load();
  }

  async function onDelete(id: string) {
    const res = await fetch(`${endpoint}?id=${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      push(json.error ?? tr('delete_failed'), 'error');
      return;
    }
    push(tr('deleted'));
    void load();
  }

  const pagedRows = rows.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  /** Same confirm dialog the table's ActionIconGroup shows, for the phone card button. */
  async function confirmDelete(row: Record<string, unknown>) {
    const ok = await confirm({
      tone: 'error',
      title: tr('crud_delete_title', undefined, { title: noun }),
      description: tr('crud_delete_desc'),
      context: { primary: String(row[columns[0]?.key] ?? row.id) },
      confirmLabel: tr('crud_delete', undefined, { title: noun }),
    });
    if (ok) await onDelete(String(row.id));
  }

  /** Cell text: times trimmed to HH:MM, dates as DD/MM/YYYY, checkboxes as ใช่/ไม่. */
  function cellText(c: Column, row: Record<string, unknown>) {
    if (c.type === 'checkbox') return row[c.key] ? tr('yes') : tr('no');
    if (c.type === 'image') return row[c.key] ? tr('has_photo') : '-';
    if (c.type === 'time') return String(row[c.key] ?? '-').slice(0, 5);
    if (c.type === 'date') return formatDateDMY(row[c.key] as string | null | undefined);
    if (c.type === 'datetime') {
      const local = isoToBangkokLocal(row[c.key] as string | null | undefined);
      return local ? `${formatDateDMY(local.slice(0, 10))} ${local.slice(11)}` : '-';
    }
    if (c.type === 'select') {
      const value = String(row[c.key] ?? '');
      return c.options?.find((o) => o.value === value)?.label ?? (value || '-');
    }
    return String(row[c.key] ?? '-');
  }

  return (
    <div className="space-y-4">
      {/* Phones: title row then a full-width 44px button. sm+: title left, button right (unchanged). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">{tr('crud_list', undefined, { title: noun })}</h3>
          <p className="text-xs text-slate-500 sm:hidden">{tr('crud_count', undefined, { n: rows.length })}</p>
        </div>
        <button className="btn-primary inline-flex min-h-[44px] items-center gap-1.5 sm:min-h-0" onClick={openCreate}>
          <AddRoundedIcon fontSize="small" />
          {tr('crud_add', undefined, { title: noun })}
        </button>
      </div>

      <div className="card overflow-hidden">
        {loading ? <p className="p-4 text-sm">{tr('loading')}</p> : null}
        {!loading && rows.length === 0 ? (
          <EmptyState
            title={tr('crud_empty_title', undefined, { title: noun })}
            description={tr('crud_empty_desc', undefined, { title: noun })}
            actionLabel={tr('crud_add', undefined, { title: noun })}
            onAction={openCreate}
            icon="🏪"
          />
        ) : null}
        {!loading && rows.length > 0 ? (
          <>
          {/*
            Phones: one card per row, same look as /portal/services. Column roles are
            derived from the generic config: first column = title, `active` checkbox =
            status pill, time/number columns = stat tiles (max 3), the rest = note lines.
          */}
          <MobileCardList<Record<string, unknown>>
            rows={pagedRows}
            rowKey={(row) => String(row.id)}
            columns={[]}
            renderCard={(row) => {
              const [first, ...rest] = columns;
              const statusCol = rest.find((c) => c.type === 'checkbox' && c.key === 'active');
              const statCols = rest.filter((c) => c.type === 'time' || c.type === 'number').slice(0, 3);
              const noteCols = rest.filter((c) => c !== statusCol && !statCols.includes(c));
              return (
                <MobileRecordCard
                  title={String(row[first?.key ?? 'id'] ?? '-')}
                  status={statusCol ? { active: Boolean(row[statusCol.key]) } : undefined}
                  note={
                    noteCols.length > 0
                      ? noteCols.map((c) => (
                          <span key={c.key} className="block">
                            {c.label}: {cellText(c, row)}
                          </span>
                        ))
                      : undefined
                  }
                  stats={statCols.map((c) => ({
                    icon: c.type === 'time' ? <AccessTimeRoundedIcon /> : <TagRoundedIcon />,
                    value: cellText(c, row),
                    label: c.label,
                  }))}
                  onEdit={() => openEdit(row)}
                  onDelete={() => void confirmDelete(row)}
                />
              );
            }}
            sx={{ display: { xs: 'flex', sm: 'none' }, p: 1.5, bgcolor: 'action.hover' }}
          />
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {columns.map((c) => <th key={c.key} className="px-3 py-2 text-left">{c.label}</th>)}
                  <th className="px-3 py-2 text-left">{tr('manage')}</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row) => (
                  <tr key={String(row.id)} className="border-t border-slate-100">
                    {columns.map((c) => <td key={c.key} className="px-3 py-2">{c.type === 'image' || c.type === 'select' || c.type === 'date' || c.type === 'datetime' ? cellText(c, row) : String(row[c.key] ?? '-')}</td>)}
                    <td className="px-3 py-2">
                      <ActionIconGroup
                        actions={[
                          {
                            key: 'edit',
                            icon: <EditOutlinedIcon fontSize="small" />,
                            labelKey: 'common.edit',
                            fallbackLabel: tr('edit'),
                            color: 'primary',
                            onClick: () => openEdit(row),
                          },
                          {
                            key: 'delete',
                            icon: <DeleteOutlineIcon fontSize="small" />,
                            labelKey: 'common.delete',
                            fallbackLabel: tr('delete'),
                            color: 'error',
                            onClick: () => void onDelete(String(row.id)),
                            confirm: {
                              tone: 'error',
                              title: tr('crud_delete_title', undefined, { title: noun }),
                              description: tr('crud_delete_desc'),
                              context: { primary: String(row[columns[0]?.key] ?? row.id) },
                              confirmLabel: tr('crud_delete', undefined, { title: noun }),
                            },
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : null}
        {!loading && rows.length > 0 ? (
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
              <h4 className="text-lg font-semibold">{editingId ? tr('crud_edit', undefined, { title: noun }) : tr('crud_add', undefined, { title: noun })}</h4>
              <button className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('close')}</button>
            </div>

            <form key={editingId ?? 'new'} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
              {columns.map((c) => c.type === 'image' ? (
                <ImageUploader
                  key={c.key}
                  kind={c.imageKind ?? 'branches'}
                  value={images[c.key] ? [images[c.key]] : []}
                  onChange={(next) => setImages((prev) => ({ ...prev, [c.key]: next[0] ?? '' }))}
                  label={c.label}
                  hint={c.hint}
                />
              ) : (
                <label key={c.key} className="text-sm">
                  <span className="mb-1 block text-slate-600">{c.label}</span>
                  {c.type === 'checkbox' ? (
                    <input type="checkbox" name={c.key} defaultChecked={Boolean(formSeed[c.key])} />
                  ) : c.type === 'select' ? (
                    <select className="input" name={c.key} defaultValue={String(formSeed[c.key] ?? '')} required={!c.optional}>
                      {(c.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : (
                    <input className="input" name={c.key} type={c.type === 'datetime' ? 'datetime-local' : c.type ?? 'text'} defaultValue={String(formSeed[c.key] ?? '')} required={!c.optional} />
                  )}
                  {c.hint ? <span className="mt-1 block text-xs text-slate-500">{c.hint}</span> : null}
                </label>
              ))}
              <div className="sm:col-span-2 flex gap-2 pt-2">
                <button className="btn-primary" disabled={saving}>{saving ? tr('saving') : editingId ? tr('crud_save', undefined, { title: noun }) : tr('crud_add', undefined, { title: noun })}</button>
                <button type="button" className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('cancel')}</button>
              </div>
            </form>
          </aside>
        </>
      ) : null}
    </div>
  );
}
