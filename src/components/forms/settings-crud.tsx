'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { LogoDropzone } from '@/components/forms/logo-dropzone';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { TablePaginationControls } from '@/components/ui/table-pagination-controls';
import { PlanCard } from '@/components/subscription/plan-card';
import { formatDateTimeDMY } from '@/lib/utils/date-format';

type ShopProfile = {
  id: string;
  name: string;
  shop_key: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  logo_url: string | null;
};

type SettingRow = {
  id: string;
  key: string;
  value: unknown;
  created_at: string;
  updated_at: string;
};

type FormState = {
  id: string | null;
  key: string;
  valueText: string;
};

const initialForm: FormState = {
  id: null,
  key: '',
  valueText: '{\n  "enabled": true\n}',
};

export function SettingsCrud() {
  const { t: tr } = useTranslation('portalCatalog');
  const { push } = useToast();
  const confirm = useConfirm();
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [shopSaving, setShopSaving] = useState(false);
  const [shopLogoFile, setShopLogoFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [rows, setRows] = useState<SettingRow[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<FormState>(initialForm);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const editing = Boolean(form.id);
  const pagedRows = rows.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  async function load() {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    const res = await fetch(`/api/settings?${params.toString()}`, { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) return push(json.error ?? tr('set_load_failed'), 'error');
    setRows(json.data ?? []);
  }

  async function loadShop() {
    // Plan/usage now lives in <PlanCard />, which fetches it independently.
    const shopRes = await fetch('/api/shop-profile', { cache: 'no-store' });
    const shopJson = await shopRes.json();
    if (!shopRes.ok) return push(shopJson.error ?? tr('set_profile_load_failed'), 'error');
    setShop(shopJson.data ?? null);
  }

  useEffect(() => {
    void load();
    void loadShop();
  }, []);

  async function saveShopProfile() {
    if (!shop) return;
    if (!shop.name.trim()) return push(tr('set_name_required'), 'error');

    setShopSaving(true);
    const form = new FormData();
    form.set('name', shop.name.trim());
    form.set('phone', shop.phone?.trim() ?? '');
    form.set('email', shop.email?.trim() ?? '');
    form.set('address', shop.address?.trim() ?? '');
    form.set('remove_logo', removeLogo ? 'true' : 'false');
    if (shopLogoFile) form.set('logo', shopLogoFile);

    const res = await fetch('/api/shop-profile', { method: 'PATCH', body: form });
    const json = await res.json();
    setShopSaving(false);
    if (!res.ok) return push(json.error ?? tr('set_profile_save_failed'), 'error');
    push(tr('set_profile_saved'));
    setShopLogoFile(null);
    setRemoveLogo(false);
    void loadShop();
  }

  function openAdd() {
    setForm(initialForm);
    setDrawerOpen(true);
  }

  function openEdit(row: SettingRow) {
    setForm({
      id: row.id,
      key: row.key,
      valueText: JSON.stringify(row.value, null, 2),
    });
    setDrawerOpen(true);
  }

  function parseValue(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(tr('set_json_invalid'));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (form.key.trim().length < 2) {
      push(tr('set_key_short'), 'error');
      return;
    }

    let parsedValue: unknown;
    try {
      parsedValue = parseValue(form.valueText);
    } catch (err) {
      push(err instanceof Error ? err.message : tr('set_json_invalid'), 'error');
      return;
    }

    setSaving(true);
    const res = await fetch('/api/settings', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: form.id,
        key: form.key.trim(),
        value: parsedValue,
      }),
    });
    const json = await res.json();
    setSaving(false);

    if (!res.ok) {
      push(json.error ?? tr('save_failed'), 'error');
      return;
    }

    push(editing ? tr('set_updated') : tr('set_created'));
    setDrawerOpen(false);
    setForm(initialForm);
    void load();
  }

  async function onDelete(row: SettingRow) {
    const ok = await confirm({
      tone: 'error',
      title: tr('set_delete_title'),
      description: tr('set_delete_desc'),
      context: { primary: row.key, avatarSquare: true, avatar: '{ }' },
      confirmLabel: tr('set_delete_confirm'),
    });
    if (!ok) return;
    const res = await fetch(`/api/settings?id=${row.id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok) return push(json.error ?? tr('delete_failed'), 'error');
    push(tr('set_deleted'));
    void load();
  }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-800">{tr('set_profile_title')}</h3>
            <p className="text-sm text-slate-500">{tr('set_profile_desc')}</p>
          </div>
          <button className="btn-primary" onClick={() => void saveShopProfile()} disabled={!shop || shopSaving}>
            {shopSaving ? tr('saving') : tr('set_profile_save')}
          </button>
        </div>

        {!shop ? (
          <p className="text-sm text-slate-500">{tr('set_profile_loading')}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <PlanCard source="settings" />
            </div>
            <label className="text-sm">
              <span className="mb-1 block text-slate-600">{tr('set_shop_name')}</span>
              <input className="input" value={shop.name} onChange={(e) => setShop((p) => (p ? { ...p, name: e.target.value } : p))} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-slate-600">{tr('set_shop_key')}</span>
              <input className="input bg-slate-50" value={shop.shop_key} readOnly />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-slate-600">{tr('phone')}</span>
              <input className="input" value={shop.phone ?? ''} onChange={(e) => setShop((p) => (p ? { ...p, phone: e.target.value } : p))} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-slate-600">{tr('email')}</span>
              <input className="input" type="email" value={shop.email ?? ''} onChange={(e) => setShop((p) => (p ? { ...p, email: e.target.value } : p))} />
            </label>
            <label className="text-sm md:col-span-2">
              <span className="mb-1 block text-slate-600">{tr('address')}</span>
              <textarea className="input min-h-20" value={shop.address ?? ''} onChange={(e) => setShop((p) => (p ? { ...p, address: e.target.value } : p))} />
            </label>

            <div className="md:col-span-2">
              <span className="mb-2 block text-sm text-slate-600">{tr('logo_alt')}</span>
              <LogoDropzone
                currentUrl={shop.logo_url}
                file={shopLogoFile}
                removed={removeLogo}
                onFileChange={setShopLogoFile}
                onRemovedChange={setRemoveLogo}
                disabled={shopSaving}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-700">{tr('set_heading')}</h3>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <input className="input w-full sm:w-56" placeholder={tr('set_search_ph')} value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn-outline" onClick={() => void load()}>{tr('search')}</button>
          <button className="btn-primary" onClick={openAdd}>{tr('add')}</button>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-3 py-2 text-left">{tr('set_key')}</th>
              <th className="px-3 py-2 text-left">{tr('set_value')}</th>
              <th className="px-3 py-2 text-left">{tr('updated')}</th>
              <th className="px-3 py-2 text-left">{tr('manage')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td className="px-3 py-4 text-slate-500" colSpan={4}>{tr('set_empty')}</td></tr>
            ) : pagedRows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2 font-medium">{r.key}</td>
                <td className="px-3 py-2"><pre className="whitespace-pre-wrap text-xs text-slate-700">{JSON.stringify(r.value, null, 2)}</pre></td>
                <td className="px-3 py-2 text-xs text-slate-600">{formatDateTimeDMY(r.updated_at)}</td>
                <td className="px-3 py-2 flex gap-2">
                  <button className="btn-outline" onClick={() => openEdit(r)}>{tr('edit')}</button>
                  <button className="btn-outline" onClick={() => void onDelete(r)}>{tr('delete')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
              <h4 className="text-lg font-semibold">{editing ? tr('set_edit') : tr('set_add')}</h4>
              <button className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('close')}</button>
            </div>

            <form onSubmit={onSubmit} className="space-y-4">
              <label className="text-sm block">
                <span className="mb-1 block text-slate-600">{tr('set_key')}</span>
                <input className="input" value={form.key} onChange={(e) => setForm((p) => ({ ...p, key: e.target.value }))} required />
              </label>

              <label className="text-sm block">
                <span className="mb-1 block text-slate-600">{tr('set_value')}</span>
                <textarea className="input min-h-56 font-mono text-xs" value={form.valueText} onChange={(e) => setForm((p) => ({ ...p, valueText: e.target.value }))} required />
              </label>

              <div className="flex gap-2 pt-2">
                <button className="btn-primary" disabled={saving}>{saving ? tr('saving') : (editing ? tr('save_changes') : tr('set_add'))}</button>
                <button type="button" className="btn-outline" onClick={() => setDrawerOpen(false)}>{tr('cancel')}</button>
              </div>
            </form>
          </aside>
        </>
      ) : null}
    </div>
  );
}
