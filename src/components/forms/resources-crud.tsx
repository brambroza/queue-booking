'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import { TablePaginationControls } from '@/components/ui/table-pagination-controls';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import PlaceRoundedIcon from '@mui/icons-material/PlaceRounded';
import { Chip } from '@mui/material';
import { ActionIconGroup } from '@/components/ui/action-icon-group';
import { MobileCardList } from '@/components/ui/responsive-table';
import { MobileRecordCard } from '@/components/ui/mobile-record-card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { RESOURCE_TYPES, resourceTypeIcon, resourceTypeLabel, type ResourceType } from '@/lib/booking/resource-types';
import { ImageUploader } from '@/components/forms/image-uploader';
import { ResourceChoiceSettingCard } from '@/components/forms/resource-choice-setting-card';
import { ResourcePriceRulesCard } from '@/components/forms/resource-price-rules-card';
import { RESOURCE_IMAGE_MAX } from '@/lib/storage/shop-assets';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatNumber } from '@/lib/i18n/format';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';

type Branch = { id: string; branch_name: string };
type Service = { id: string; service_name: string; active?: boolean; price?: number | string | null };
type Resource = {
  id: string;
  branch_id: string | null;
  resource_type: ResourceType;
  resource_code: string | null;
  resource_name: string;
  capacity: number;
  unit_price: number;
  floor: string | null;
  zone: string | null;
  description: string | null;
  active: boolean;
  /** Services this resource serves; empty / null = every service. */
  service_ids?: string[] | null;
  /** Photos shown to the customer, first = cover. */
  image_urls?: string[] | null;
  branches?: { branch_name?: string } | null;
};

/**
 * Optional "ให้บริการเฉพาะ" picker. Nothing ticked = the resource serves every
 * service, which is how every existing resource behaves.
 */
function ServiceLinkPicker({ services, selected, onToggle }: { services: Service[]; selected: string[]; onToggle: (id: string) => void }) {
  const { t: tr } = useTranslation('portalCatalog');
  if (services.length === 0) return null;
  return (
    <div className="space-y-1 sm:col-span-2">
      <label className="text-xs font-medium text-slate-600">{tr('res_link_label')}</label>
      <p className="text-xs text-slate-500">{tr('res_link_hint')}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        {services.map((s) => {
          const checked = selected.includes(s.id);
          return (
            <label
              key={s.id}
              className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${checked ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-600'}`}
            >
              <input className="mr-1 align-middle" type="checkbox" checked={checked} onChange={() => onToggle(s.id)} />
              {s.service_name}
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function ResourcesCrud() {
  const { t: tr, lang } = useTranslation('portalCatalog');
  const { push } = useToast();
  const confirm = useConfirm();
  const { openPaywall } = useUpgrade();
  const [rows, setRows] = useState<Resource[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  /** Bumped after prices are saved so the LIFF text switches re-check what is in use. */
  const [pricingSavedAt, setPricingSavedAt] = useState(0);
  const [linkedServiceIds, setLinkedServiceIds] = useState<string[]>([]);
  const [bulkServiceIds, setBulkServiceIds] = useState<string[]>([]);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [filterType, setFilterType] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [filterZone, setFilterZone] = useState('');
  const [filterActive, setFilterActive] = useState('');
  const [q, setQ] = useState('');

  function closeSingleDrawer() {
    setDrawerOpen(false);
    setEditing(null);
  }

  function openCreateDrawer() {
    setEditing(null);
    setLinkedServiceIds([]);
    setImageUrls([]);
    setDrawerOpen(true);
  }

  function openEditDrawer(row: Resource) {
    setEditing(row);
    setLinkedServiceIds(row.service_ids ?? []);
    setImageUrls(row.image_urls ?? []);
    setDrawerOpen(true);
  }

  function toggleIn(list: string[], id: string) {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  const serviceNameById = useMemo(() => new Map(services.map((s) => [s.id, s.service_name])), [services]);

  /** Column text: linked service names, or "ทุกบริการ" when unlinked. */
  function linkedServicesLabel(r: Resource) {
    const ids = r.service_ids ?? [];
    if (ids.length === 0) return tr('all_services');
    return ids.map((id) => serviceNameById.get(id) ?? '?').join(', ');
  }

  async function load() {
    const params = new URLSearchParams();
    if (filterType) params.set('resource_type', filterType);
    if (filterBranch) params.set('branch_id', filterBranch);
    if (filterZone) params.set('zone', filterZone);
    if (filterActive) params.set('active', filterActive);
    if (q.trim()) params.set('q', q.trim());

    const [rRes, bRes, sRes] = await Promise.all([
      fetch(`/api/resources?${params.toString()}`, { cache: 'no-store' }),
      fetch('/api/branches?page_size=100', { cache: 'no-store' }),
      fetch('/api/services?page_size=100', { cache: 'no-store' }),
    ]);
    const [rJson, bJson, sJson] = await Promise.all([rRes.json(), bRes.json(), sRes.json()]);
    if (!rRes.ok) return push(rJson.error ?? tr('res_load_failed'), 'error');
    if (!bRes.ok) return push(bJson.error ?? tr('branches_load_failed'), 'error');
    setRows(rJson.data ?? []);
    setBranches(bJson.data ?? []);
    // Service list only feeds the optional link picker; the page still works without it.
    setServices(sRes.ok ? (sJson.data ?? []) : []);
    setPage(1);
  }

  useEffect(() => { void load(); }, []);

  const pagedRows = useMemo(() => rows.slice((page - 1) * rowsPerPage, page * rowsPerPage), [rows, page, rowsPerPage]);

  async function submitSingle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const payload = {
      id: editing?.id,
      branch_id: String(fd.get('branch_id') || '') || null,
      resource_type: String(fd.get('resource_type') || ''),
      resource_code: String(fd.get('resource_code') || '') || null,
      resource_name: String(fd.get('resource_name') || ''),
      capacity: Number(fd.get('capacity') || 1),
      unit_price: Number(fd.get('unit_price') || 0),
      floor: String(fd.get('floor') || '') || null,
      zone: String(fd.get('zone') || '') || null,
      description: String(fd.get('description') || '') || null,
      active: fd.get('active') === 'on',
      service_ids: linkedServiceIds,
      image_urls: imageUrls,
    };

    const isEdit = Boolean(editing);
    const res = await fetch('/api/resources', {
      method: isEdit ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    const paywall = readPaywallDetail(res, json);
    if (paywall) return openPaywall(paywall);
    if (!res.ok) return push(json.error ?? tr('res_save_failed'), 'error');
    push(isEdit ? tr('res_updated') : tr('res_created'));
    closeSingleDrawer();
    form.reset();
    await load();
  }

  async function submitBulk(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const mode = String(fd.get('mode') || 'range');
    const codeListRaw = String(fd.get('code_list') || '');
    const payload = {
      mode,
      resource_type: String(fd.get('resource_type') || ''),
      branch_id: String(fd.get('branch_id') || '') || null,
      prefix: String(fd.get('prefix') || '') || null,
      start_number: Number(fd.get('start_number') || 1),
      end_number: Number(fd.get('end_number') || 1),
      pad_length: Number(fd.get('pad_length') || 2),
      code_list: mode === 'list' ? codeListRaw.split(',').map((x) => x.trim()).filter(Boolean) : undefined,
      name_prefix: String(fd.get('name_prefix') || '') || null,
      capacity: Number(fd.get('capacity') || 1),
      unit_price: Number(fd.get('unit_price') || 0),
      floor: String(fd.get('floor') || '') || null,
      zone: String(fd.get('zone') || '') || null,
      active: fd.get('active') === 'on',
      service_ids: bulkServiceIds,
    };
    const res = await fetch('/api/resources/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? tr('res_bulk_failed'), 'error');
    push(tr('res_bulk_created', undefined, { n: json.data?.created ?? 0 }));
    setBulkOpen(false);
    setBulkServiceIds([]);
    form.reset();
    await load();
  }

  async function removeRow(id: string) {
    const res = await fetch(`/api/resources?id=${id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? tr('delete_failed'), 'error');
    push(tr('res_deleted'));
    await load();
  }

  /** Same confirm dialog the table's ActionIconGroup shows, for the phone card button. */
  async function confirmRemove(r: Resource) {
    const ok = await confirm({
      tone: 'error',
      title: tr('res_delete_title'),
      description: tr('res_delete_desc'),
      context: { primary: r.resource_name, secondary: resourceTypeLabel(r.resource_type) },
      confirmLabel: tr('res_delete_confirm'),
    });
    if (ok) await removeRow(r.id);
  }

  return (
    <div className="space-y-4">
      <ResourceChoiceSettingCard refreshKey={pricingSavedAt} />
      <ResourcePriceRulesCard services={services} branches={branches} onSaved={() => setPricingSavedAt(Date.now())} />
      <div className="card p-4">
        {/* Phones: search full width, 2 filters per row, full-width search button. md+: one row of 6 (unchanged). */}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <input className="input col-span-2 md:col-span-1" placeholder={tr('res_search_ph')} value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
            <option value="">{tr('all_types')}</option>
            {RESOURCE_TYPES.map((t) => <option key={t} value={t}>{resourceTypeLabel(t, lang)}</option>)}
          </select>
          <select className="input" value={filterBranch} onChange={(e) => setFilterBranch(e.target.value)}>
            <option value="">{tr('all_branches')}</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
          </select>
          <input className="input" placeholder={tr('zone')} value={filterZone} onChange={(e) => setFilterZone(e.target.value)} />
          <select className="input" value={filterActive} onChange={(e) => setFilterActive(e.target.value)}>
            <option value="">{tr('all_statuses')}</option>
            <option value="true">{tr('active')}</option>
            <option value="false">{tr('inactive')}</option>
          </select>
          <button className="btn-outline col-span-2 inline-flex min-h-[44px] items-center gap-1.5 md:col-span-1 md:min-h-0" onClick={() => void load()}>
            <SearchRoundedIcon fontSize="small" />
            {tr('search')}
          </button>
        </div>
      </div>

      {/* Phones: title row then two equal 44px buttons. sm+: title left, buttons right (unchanged). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">{tr('res_heading')}</h3>
          <p className="text-xs text-slate-500 sm:hidden">{tr('crud_count', undefined, { n: rows.length })}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button className="btn-outline inline-flex min-h-[44px] items-center gap-1.5 sm:min-h-0" onClick={() => setBulkOpen(true)}>
            <BoltRoundedIcon fontSize="small" />
            {tr('res_quick_add')}
          </button>
          <button className="btn-primary inline-flex min-h-[44px] items-center gap-1.5 sm:min-h-0" onClick={openCreateDrawer}>
            <AddRoundedIcon fontSize="small" />
            {tr('add')}
          </button>
        </div>
      </div>

      <div className="card p-4">
        {rows.length === 0 ? <p className="text-sm text-slate-500">{tr('res_empty')}</p> : (
          <>
          {/* Phones: one card per resource, same look as /portal/services. */}
          <MobileCardList
            rows={pagedRows}
            rowKey={(r) => r.id}
            columns={[]}
            renderCard={(r) => (
              <MobileRecordCard
                title={r.resource_name}
                subtitle={[r.resource_code, r.branches?.branch_name].filter(Boolean).join(' · ') || undefined}
                status={{ active: r.active }}
                tags={
                  <>
                    <Chip size="small" variant="outlined" color="primary" label={`${resourceTypeIcon(r.resource_type)} ${resourceTypeLabel(r.resource_type, lang)}`} />
                    {r.zone ? <Chip size="small" variant="outlined" icon={<PlaceRoundedIcon />} label={r.zone} /> : null}
                    {(r.image_urls?.length ?? 0) > 0 ? <Chip size="small" variant="outlined" label={`🖼️ ${tr('photo_count', undefined, { n: r.image_urls?.length ?? 0 })}`} /> : null}
                  </>
                }
                note={
                  <>
                    {tr('res_serves')}{' '}
                    {linkedServicesLabel(r)}
                  </>
                }
                stats={[
                  { icon: <GroupsRoundedIcon />, value: String(r.capacity), label: tr('capacity') },
                  { icon: <PaymentsRoundedIcon />, value: `฿${formatNumber(Number(r.unit_price ?? 0))}`, label: tr('price') },
                  { icon: <PlaceRoundedIcon />, value: r.floor ? tr('floor_n', undefined, { n: r.floor }) : '-', label: tr('floor') },
                ]}
                onEdit={() => openEditDrawer(r)}
                onDelete={() => void confirmRemove(r)}
              />
            )}
            sx={{ display: { xs: 'flex', sm: 'none' }, mx: -2, mt: -2, p: 1.5, bgcolor: 'action.hover' }}
          />
          <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[880px] text-sm">
            <thead>
              <tr>
                <th className="px-2 py-2 text-left">{tr('code')}</th>
                <th className="px-2 py-2 text-left">{tr('name')}</th>
                <th className="px-2 py-2 text-left">{tr('svc_col_mode')}</th>
                <th className="px-2 py-2 text-left">{tr('branch')}</th>
                <th className="px-2 py-2 text-left">{tr('capacity')}</th>
                <th className="px-2 py-2 text-left">{tr('price')}</th>
                <th className="px-2 py-2 text-left">{tr('zone')}</th>
                <th className="px-2 py-2 text-left">{tr('service')}</th>
                <th className="px-2 py-2 text-left">{tr('status')}</th>
                <th className="px-2 py-2 text-left">{tr('manage')}</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-2 py-2">{r.resource_code ?? '-'}</td>
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-2">
                      {r.image_urls?.[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.image_urls[0]} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover" />
                      ) : null}
                      <span>{r.resource_name}</span>
                    </div>
                  </td>
                  <td className="px-2 py-2">{resourceTypeLabel(r.resource_type, lang)}</td>
                  <td className="px-2 py-2">{r.branches?.branch_name ?? '-'}</td>
                  <td className="px-2 py-2">{r.capacity}</td>
                  <td className="px-2 py-2">{formatNumber(Number(r.unit_price ?? 0))}</td>
                  <td className="px-2 py-2">{r.zone ?? '-'}</td>
                  <td className="px-2 py-2 max-w-[220px] truncate" title={linkedServicesLabel(r)}>
                    {(r.service_ids?.length ?? 0) === 0 ? <span className="text-slate-400">{tr('all_services')}</span> : linkedServicesLabel(r)}
                  </td>
                  <td className="px-2 py-2">{r.active ? tr('active') : tr('inactive')}</td>
                  <td className="px-2 py-2">
                    <ActionIconGroup
                      actions={[
                        {
                          key: 'edit',
                          icon: <EditIcon fontSize="small" />,
                          labelKey: 'common.edit',
                          fallbackLabel: tr('edit'),
                          onClick: () => openEditDrawer(r),
                        },
                        {
                          key: 'delete',
                          icon: <DeleteOutlineIcon fontSize="small" />,
                          labelKey: 'common.delete',
                          fallbackLabel: tr('delete'),
                          color: 'error',
                          onClick: () => void removeRow(r.id),
                          confirm: {
                            tone: 'error',
                            title: tr('res_delete_title'),
                            description: tr('res_delete_desc'),
                            context: { primary: r.resource_name, secondary: resourceTypeLabel(r.resource_type) },
                            confirmLabel: tr('res_delete_confirm'),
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
          <button className="fixed inset-0 z-40 bg-slate-900/30" onClick={closeSingleDrawer} aria-label={tr('close_drawer')} />
          <aside className="fixed right-0 top-0 z-50 h-dvh w-full overflow-y-auto bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:w-[60%]">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="text-lg font-semibold">{editing ? tr('res_edit') : tr('res_add')}</h4>
              <button className="btn-outline" onClick={closeSingleDrawer}>{tr('close')}</button>
            </div>
            <form key={editing?.id ?? 'new'} onSubmit={submitSingle} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_type')}</label>
                <select className="input" name="resource_type" defaultValue={editing?.resource_type || 'table'} required>
                  {RESOURCE_TYPES.map((t) => <option key={t} value={t}>{resourceTypeLabel(t, lang)}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('branch')}</label>
                <select className="input" name="branch_id" defaultValue={editing?.branch_id || ''}>
                  <option value="">{tr('res_any_branch')}</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_code')}</label>
                <input className="input" name="resource_code" placeholder={tr('res_code_ph')} defaultValue={editing?.resource_code ?? ''} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_name')}</label>
                <input className="input" name="resource_name" placeholder={tr('res_name_ph')} defaultValue={editing?.resource_name ?? ''} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_capacity_label')}</label>
                <input className="input" name="capacity" type="number" min={1} defaultValue={editing?.capacity ?? 1} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_unit_price')}</label>
                <input className="input" name="unit_price" type="number" min={0} step="0.01" defaultValue={editing?.unit_price ?? 0} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_floor_label')}</label>
                <input className="input" name="floor" placeholder={tr('res_floor_ph')} defaultValue={editing?.floor ?? ''} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">{tr('res_zone_label')}</label>
                <input className="input" name="zone" placeholder={tr('res_zone_ph')} defaultValue={editing?.zone ?? ''} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-medium text-slate-600">{tr('res_desc_label')}</label>
                <input className="input" name="description" maxLength={500} placeholder={tr('res_desc_ph')} defaultValue={editing?.description ?? ''} />
              </div>
              <ImageUploader
                kind="resources"
                max={RESOURCE_IMAGE_MAX}
                value={imageUrls}
                onChange={setImageUrls}
                label={tr('res_photos', undefined, { max: RESOURCE_IMAGE_MAX })}
                hint={tr('res_photos_hint')}
              />
              <ServiceLinkPicker
                services={services}
                selected={linkedServiceIds}
                onToggle={(id) => setLinkedServiceIds((prev) => toggleIn(prev, id))}
              />
              <label className="sm:col-span-2 text-sm text-slate-600">
                <input className="mr-2" type="checkbox" name="active" defaultChecked={editing?.active ?? true} />
                {tr('active')}
              </label>
              <div className="sm:col-span-2 flex gap-2 pt-1">
                <button className="btn-primary">{editing ? tr('save_changes') : tr('res_add')}</button>
                <button type="button" className="btn-outline" onClick={closeSingleDrawer}>{tr('cancel')}</button>
              </div>
            </form>
          </aside>
        </>
      ) : null}

      {bulkOpen ? (
        <>
          <button className="fixed inset-0 z-40 bg-slate-900/30" onClick={() => setBulkOpen(false)} aria-label={tr('close_drawer')} />
          <aside className="fixed right-0 top-0 z-50 h-dvh w-full overflow-y-auto bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:w-[60%]">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="text-lg font-semibold">{tr('res_bulk_title')}</h4>
              <button className="btn-outline" onClick={() => setBulkOpen(false)}>{tr('close')}</button>
            </div>
            <form onSubmit={submitBulk} className="grid gap-3 sm:grid-cols-2">
              <select className="input" name="resource_type" defaultValue="table" required>
                {RESOURCE_TYPES.map((t) => <option key={t} value={t}>{resourceTypeLabel(t, lang)}</option>)}
              </select>
              <select className="input" name="branch_id" defaultValue="">
                <option value="">{tr('res_any_branch')}</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
              </select>
              <select className="input" name="mode" defaultValue="range">
                <option value="range">{tr('res_bulk_range')}</option>
                <option value="list">{tr('res_bulk_list')}</option>
              </select>
              <input className="input" name="prefix" placeholder={tr('res_prefix_ph')} defaultValue="T" />
              <input className="input" name="start_number" type="number" min={1} defaultValue={1} />
              <input className="input" name="end_number" type="number" min={1} defaultValue={20} />
              <input className="input" name="pad_length" type="number" min={0} max={6} defaultValue={2} />
              <input className="input" name="code_list" placeholder="ROOM-A, ROOM-B, ROOM-C" />
              <input className="input" name="name_prefix" placeholder={tr('res_name_prefix_ph')} defaultValue={tr('res_name_prefix_default')} />
              <input className="input" name="capacity" type="number" min={1} defaultValue={4} />
              <input className="input" name="unit_price" type="number" min={0} step="0.01" placeholder={tr('res_unit_price')} defaultValue={0} />
              <input className="input" name="floor" placeholder={tr('floor')} />
              <input className="input" name="zone" placeholder={tr('res_zone_bulk_ph')} />
              <ServiceLinkPicker
                services={services}
                selected={bulkServiceIds}
                onToggle={(id) => setBulkServiceIds((prev) => toggleIn(prev, id))}
              />
              <label className="sm:col-span-2 text-sm text-slate-600">
                <input className="mr-2" type="checkbox" name="active" defaultChecked />
                {tr('active')}
              </label>
              <div className="sm:col-span-2 flex gap-2 pt-1">
                <button className="btn-primary">{tr('res_bulk_submit')}</button>
                <button type="button" className="btn-outline" onClick={() => setBulkOpen(false)}>{tr('cancel')}</button>
              </div>
            </form>
          </aside>
        </>
      ) : null}
    </div>
  );
}
