'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { Lang } from '@/lib/i18n/types';

type LeadStatus = 'new' | 'contacted' | 'won' | 'lost';

type ContactLead = {
  id: string;
  name: string;
  company_name: string | null;
  phone: string | null;
  email: string | null;
  business_type: string | null;
  message: string | null;
  status: LeadStatus;
  created_at: string;
};

type UpgradeRequest = {
  id: string;
  requested_plan_code: string;
  current_plan_code: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  source: string;
  status: LeadStatus;
  created_at: string;
  shops?: { name?: string | null; shop_key?: string | null } | null;
};

/** Dictionary key of each lead status. */
const STATUS_KEY: Record<LeadStatus, string> = {
  new: 'sales.st_new',
  contacted: 'sales.st_contacted',
  won: 'sales.st_won',
  lost: 'sales.st_lost',
};

const STATUSES: LeadStatus[] = ['new', 'contacted', 'won', 'lost'];

/**
 * Short date + time of a lead.
 * @param value ISO timestamp.
 * @param lang Display language (Thai keeps the format this screen always had).
 */
function formatDate(value: string, lang: Lang) {
  if (lang === 'th') return new Date(value).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
  return formatDateTime(value, lang, 'short');
}

/**
 * Sales inbox for the two inbound signals the funnel produces: website contact
 * enquiries and in-product upgrade requests. Both previously landed in tables
 * nothing in the app read.
 */
export function SalesInbox() {
  const { push } = useToast();
  const { t, lang } = useTranslation('portalAdmin');
  const tRef = useRef(t);
  tRef.current = t;
  const [tab, setTab] = useState<'upgrades' | 'leads'>('upgrades');
  const [upgrades, setUpgrades] = useState<UpgradeRequest[]>([]);
  const [leads, setLeads] = useState<ContactLead[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [upRes, leadRes] = await Promise.all([
        fetch('/api/upgrade-requests', { cache: 'no-store' }),
        fetch('/api/contact-leads', { cache: 'no-store' }),
      ]);
      const [upJson, leadJson] = await Promise.all([upRes.json(), leadRes.json()]);
      if (upRes.ok) setUpgrades((upJson.data ?? []) as UpgradeRequest[]);
      else push(upJson.error ?? tRef.current('sales.load_upgrades_failed'), 'error');
      if (leadRes.ok) setLeads((leadJson.data ?? []) as ContactLead[]);
      else push(leadJson.error ?? tRef.current('sales.load_leads_failed'), 'error');
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  async function updateStatus(kind: 'upgrades' | 'leads', id: string, status: LeadStatus) {
    const url = kind === 'upgrades' ? '/api/upgrade-requests' : '/api/contact-leads';
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? t('sales.update_failed'), 'error');
    push(t('sales.updated'));
    void load();
  }

  const newUpgrades = upgrades.filter((u) => u.status === 'new').length;
  const newLeads = leads.filter((l) => l.status === 'new').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          className={tab === 'upgrades' ? 'btn-primary' : 'btn-outline'}
          onClick={() => setTab('upgrades')}
        >
          {t('sales.tab_upgrades')} {newUpgrades > 0 ? t('sales.new_count', undefined, { count: newUpgrades }) : ''}
        </button>
        <button className={tab === 'leads' ? 'btn-primary' : 'btn-outline'} onClick={() => setTab('leads')}>
          {t('sales.tab_leads')} {newLeads > 0 ? t('sales.new_count', undefined, { count: newLeads }) : ''}
        </button>
      </div>

      <div className="card overflow-x-auto p-4">
        {loading ? (
          <p className="text-sm text-slate-500">{t('sales.loading')}</p>
        ) : tab === 'upgrades' ? (
          upgrades.length === 0 ? (
            <p className="text-sm text-slate-500">{t('sales.no_upgrades')}</p>
          ) : (
            <table className="w-full min-w-[840px] text-sm">
              <thead>
                <tr>
                  <th className="px-2 py-2 text-left">{t('sales.col_date')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_shop')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_requested')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_current')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_contact')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_source')}</th>
                  <th className="px-2 py-2 text-left">{t('sales.col_status')}</th>
                </tr>
              </thead>
              <tbody>
                {upgrades.map((u) => (
                  <tr key={u.id} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-2 whitespace-nowrap">{formatDate(u.created_at, lang)}</td>
                    <td className="px-2 py-2">
                      {u.shops?.name ?? '-'}
                      {u.shops?.shop_key ? <span className="block text-xs text-slate-500">{u.shops.shop_key}</span> : null}
                    </td>
                    <td className="px-2 py-2 font-semibold">{u.requested_plan_code}</td>
                    <td className="px-2 py-2">{u.current_plan_code ?? '-'}</td>
                    <td className="px-2 py-2">
                      {u.contact_name ?? '-'}
                      <span className="block text-xs text-slate-500">{u.phone ?? ''} {u.email ?? ''}</span>
                      {u.note ? <span className="block text-xs text-slate-500">“{u.note}”</span> : null}
                    </td>
                    <td className="px-2 py-2">{u.source}</td>
                    <td className="px-2 py-2">
                      <select
                        className="input"
                        value={u.status}
                        onChange={(e) => void updateStatus('upgrades', u.id, e.target.value as LeadStatus)}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {t(STATUS_KEY[s])}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : leads.length === 0 ? (
          <p className="text-sm text-slate-500">{t('sales.no_leads')}</p>
        ) : (
          <table className="w-full min-w-[840px] text-sm">
            <thead>
              <tr>
                <th className="px-2 py-2 text-left">{t('sales.col_date')}</th>
                <th className="px-2 py-2 text-left">{t('sales.col_name')}</th>
                <th className="px-2 py-2 text-left">{t('sales.col_company')}</th>
                <th className="px-2 py-2 text-left">{t('sales.col_business')}</th>
                <th className="px-2 py-2 text-left">{t('sales.col_contact')}</th>
                <th className="px-2 py-2 text-left">{t('sales.col_message')}</th>
                <th className="px-2 py-2 text-left">{t('sales.col_status')}</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className="border-t border-slate-100 align-top">
                  <td className="px-2 py-2 whitespace-nowrap">{formatDate(l.created_at, lang)}</td>
                  <td className="px-2 py-2">{l.name}</td>
                  <td className="px-2 py-2">{l.company_name ?? '-'}</td>
                  <td className="px-2 py-2">{l.business_type ?? '-'}</td>
                  <td className="px-2 py-2">
                    {l.phone ?? '-'}
                    <span className="block text-xs text-slate-500">{l.email ?? ''}</span>
                  </td>
                  <td className="max-w-sm px-2 py-2 text-xs text-slate-600">{l.message ?? '-'}</td>
                  <td className="px-2 py-2">
                    <select
                      className="input"
                      value={l.status}
                      onChange={(e) => void updateStatus('leads', l.id, e.target.value as LeadStatus)}
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {t(STATUS_KEY[s])}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
