'use client';

import { FormEvent, useEffect, useState } from 'react';
import { PageShell } from '@/components/ui/page-shell';
import { AutomationSettingsCard } from '@/components/automation/automation-settings-card';
import { CustomerGuideCard } from '@/components/line-settings/customer-guide-card';
import { OwnerLineCard } from '@/components/line-settings/owner-line-card';
import { PlatformLineLinksCard } from '@/components/line-settings/platform-line-links-card';
import { LineQuotaCard } from '@/components/line-settings/line-quota-card';
import { LiffAutoCard } from '@/components/line-settings/liff-auto-card';
import { LiffThemeCard } from '@/components/line-settings/liff-theme-card';
import { WebhookAutoStatus, type WebhookAutoResult } from '@/components/line-settings/webhook-auto-status';
import { useToast } from '@/components/ui/toast';
import { track } from '@/lib/analytics/track';
import { REMINDER_MINUTES_DEFAULT, REMINDER_PRESETS, reminderLeadLabel } from '@/lib/line/booking-reminder';

type ConnectionCheck = { key: string; ok: boolean; message: string };

/** ฐาน URL ของแอป ใช้แสดงลิงก์ที่ต้องนำไปวางใน LINE Developer Console */
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://queuebooking.com';

/** LINE OA ของทีมแอดมิน — ร้านแอดเพื่อนแล้วทักมาให้ช่วยตั้งค่า LINE ให้ */
const ADMIN_LINE_FRIEND_URL = 'https://lin.ee/UE1TqpE';

export default function LineSettingsPage() {
  const { push } = useToast();
  const [form, setForm] = useState({
    line_channel_access_token: '',
    line_channel_secret: '',
    liff_id: '',
    liff_id_login_shop: '',
    auto_reply_enabled: true,
    booking_echo_enabled: true,
    fallback_reply_enabled: true,
    check_queue_reply_enabled: false,
    reminder_enabled: false,
    reminder_minutes: REMINDER_MINUTES_DEFAULT as number,
    shop_key: '',
  });
  const [checks, setChecks] = useState<ConnectionCheck[] | null>(null);
  const [testing, setTesting] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookResult, setWebhookResult] = useState<WebhookAutoResult | null>(null);
  /** Bumped after a passing connection test so the guide card re-reads the LINE id. */
  const [guideKey, setGuideKey] = useState(0);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/line-settings');
      const json = await res.json();
      if (!res.ok) return push(json.error ?? 'โหลดไม่สำเร็จ', 'error');
      setForm({
        line_channel_access_token: json.data.line_channel_access_token ?? '',
        line_channel_secret: json.data.line_channel_secret ?? '',
        liff_id: json.data.liff_id ?? '',
        liff_id_login_shop: json.data.liff_id_login_shop ?? '',
        auto_reply_enabled: Boolean(json.data.auto_reply_enabled),
        booking_echo_enabled: json.data.booking_echo_enabled !== false,
        fallback_reply_enabled: json.data.fallback_reply_enabled !== false,
        check_queue_reply_enabled: json.data.check_queue_reply_enabled === true,
        reminder_enabled: json.data.reminder_enabled === true,
        reminder_minutes: Number(json.data.reminder_minutes) || REMINDER_MINUTES_DEFAULT,
        shop_key: json.data.shop_key ?? '',
      });
    })();
  }, [push]);

  /** A stored value outside the preset list (set by SQL) is kept as an extra option so saving never silently changes it. */
  const reminderOptions: number[] = (REMINDER_PRESETS as readonly number[]).includes(form.reminder_minutes)
    ? [...REMINDER_PRESETS]
    : [...REMINDER_PRESETS, form.reminder_minutes];

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const { reminder_minutes, ...rest } = form;
    // Send the lead time only when it is a preset; the API rejects anything else.
    const payload = (REMINDER_PRESETS as readonly number[]).includes(reminder_minutes) ? { ...rest, reminder_minutes } : rest;
    let res: Response;
    let json: { error?: string };
    try {
      res = await fetch('/api/line-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      json = await res.json().catch(() => ({}));
    } catch {
      return push('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง', 'error');
    }
    if (!res.ok) return push(json.error ?? 'บันทึกไม่สำเร็จ', 'error');
    push('บันทึกตั้งค่า LINE แล้ว');
    // A freshly typed token (not the masked hint) means a new channel: point
    // its webhook at us right away so the owner never pastes the URL by hand.
    const newToken = form.line_channel_access_token && !form.line_channel_access_token.startsWith('••••');
    if (newToken) await setupWebhook(false);
    void testConnection();
  }

  /** ให้ระบบตั้ง Webhook URL ใน LINE เองแล้วให้ LINE ยิงทดสอบ */
  async function setupWebhook(overwrite: boolean) {
    setWebhookBusy(true);
    try {
      const res = await fetch('/api/line-settings/webhook-auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwrite }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? 'ตั้งค่า Webhook ไม่สำเร็จ', 'error');
        return;
      }
      const result = json.data as WebhookAutoResult;
      setWebhookResult(result);
      if (result.skipped) push('webhook ของ channel นี้ชี้ไปที่ระบบอื่นอยู่ ระบบไม่ได้เปลี่ยนให้ ดูรายละเอียดด้านบน', 'warning');
      else if (result.active && result.test.success) push('ตั้งค่า Webhook อัตโนมัติสำเร็จ');
      else push('ตั้ง Webhook URL แล้ว แต่ยังมีขั้นที่ต้องทำ ดูรายการด้านบน', 'warning');
    } catch {
      push('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง', 'error');
    } finally {
      setWebhookBusy(false);
    }
  }

  /** ยิงตรวจ credential จริงกับ LINE API แทนการเดาว่ากรอกถูกหรือยัง */
  async function testConnection() {
    setTesting(true);
    try {
      const res = await fetch('/api/line-settings/test', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? 'ทดสอบการเชื่อมต่อไม่สำเร็จ', 'error');
        return;
      }
      setChecks(json.data.checks as ConnectionCheck[]);
      if (json.data.ok) {
        track('line_connected');
        setGuideKey((k) => k + 1);
        push('เชื่อมต่อ LINE ครบถ้วนแล้ว');
      } else {
        push('ตั้งค่า LINE ยังไม่ครบ ดูรายการตรวจสอบด้านล่าง', 'warning');
      }
    } catch {
      push('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง', 'error');
    } finally {
      setTesting(false);
    }
  }

  return (
    <PageShell title="LINE Settings" description="ตั้งค่า LINE OA ต่อร้าน">
      <section className="mb-4 max-w-2xl rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-emerald-900">ไม่ถนัดตั้งค่าเอง? ให้แอดมินช่วยตั้งค่าให้ฟรี</h2>
        <p className="mt-1 text-sm text-emerald-800">
          แอดเพื่อน LINE ทีมแอดมิน แล้วทักมาบอกชื่อร้าน — ทีมงานจะช่วยเชื่อม LINE OA, Webhook และ LIFF ให้ทีละขั้นจนใช้งานได้
        </p>
        <a
          href={ADMIN_LINE_FRIEND_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-block"
          onClick={() => track('cta_clicked', { cta: 'line_admin_help' })}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- ปุ่มทางการของ LINE ใช้รูปจาก CDN ของ LINE */}
          <img src="https://scdn.line-apps.com/n/line_add_friends/btn/th.png" alt="เพิ่มเพื่อน" height={36} className="h-9 w-auto" />
        </a>
      </section>

      <section className="max-w-2xl rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-800">ลิงก์สำหรับตั้งค่าใน LINE Developer</h2>
        <div className="mt-3 space-y-2 text-sm text-slate-600">
          <p>Webhook URL</p>
          <code className="block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            {APP_URL}/api/line/webhook/{form.shop_key || '{shopKey}'}
          </code>
          <button type="button" className="btn-outline" onClick={() => void setupWebhook(true)} disabled={webhookBusy}>
            {webhookBusy ? 'กำลังตั้งค่า Webhook...' : 'ตั้งค่า Webhook ให้อัตโนมัติ'}
          </button>
          <p className="text-xs text-slate-500">ใช้ Channel Access Token ที่บันทึกไว้ ตั้ง URL นี้ใน LINE ให้ และให้ LINE ยิงทดสอบ (บันทึก token ใหม่ ระบบจะทำให้เอง)</p>
          {webhookResult && <WebhookAutoStatus result={webhookResult} />}
          <p>LIFF Booking URL</p>
          <code className="block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            {APP_URL}/liff/{form.shop_key || '{shopKey}'}
          </code>
          <p>LIFF Member URL</p>
          <code className="block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            {APP_URL}/liff/{form.shop_key || '{shopKey}'}/member
          </code>
        </div>
      </section>

      <LiffAutoCard
        onProvisioned={({ liffId, liffIdLoginShop }) => {
          setForm((s) => ({ ...s, liff_id: liffId, liff_id_login_shop: liffIdLoginShop }));
          void testConnection();
        }}
      />

      <form onSubmit={onSubmit} className="mt-4 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold text-slate-800">ข้อมูลเชื่อมต่อ LINE OA</h3>
          <p className="mt-1 text-xs text-slate-500">กรอกค่า Channel และ LIFF ID ให้ตรงกับร้านนี้</p>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LINE Channel Access Token</label>
          <input className="input" placeholder="ใส่ Channel Access Token (Long-lived)" value={form.line_channel_access_token} onChange={(e) => setForm((s) => ({ ...s, line_channel_access_token: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LINE Channel Secret</label>
          <input className="input" placeholder="ใส่ Channel Secret" value={form.line_channel_secret} onChange={(e) => setForm((s) => ({ ...s, line_channel_secret: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LIFF Booking ID (`liff_id`)</label>
          <input className="input" placeholder="เช่น 200xxxxxxx-ABCDEFG" value={form.liff_id} onChange={(e) => setForm((s) => ({ ...s, liff_id: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LIFF Member/Login ID (`liff_id_login_shop`)</label>
          <input className="input" placeholder="เช่น 200xxxxxxx-HIJKLMN" value={form.liff_id_login_shop} onChange={(e) => setForm((s) => ({ ...s, liff_id_login_shop: e.target.value }))} />
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.auto_reply_enabled} onChange={(e) => setForm((s) => ({ ...s, auto_reply_enabled: e.target.checked }))} />
            เปิด Auto Reply
          </label>
          <label className={`mt-2 flex items-start gap-2 pl-6 ${form.auto_reply_enabled ? '' : 'opacity-50'}`}>
            <input
              type="checkbox"
              className="mt-1"
              checked={form.fallback_reply_enabled}
              disabled={!form.auto_reply_enabled}
              onChange={(e) => setForm((s) => ({ ...s, fallback_reply_enabled: e.target.checked }))}
            />
            <span>
              ตอบเมนูเมื่อบอทไม่เข้าใจข้อความ
              <span className="mt-0.5 block text-xs text-slate-500">
                ลูกค้าพิมพ์ข้อความที่บอทไม่รู้จัก บอทจะตอบ &quot;ต้องการทำรายการใดคะ?&quot; พร้อมปุ่มลัด
                ปิดไว้ถ้าร้านตอบแชทเองใน LINE OA Chat — ข้อความลูกค้ายังเข้ากล่องแชทตามปกติ
              </span>
            </span>
          </label>
          <label className={`mt-2 flex items-start gap-2 pl-6 ${form.auto_reply_enabled ? 'opacity-50' : ''}`}>
            <input
              type="checkbox"
              className="mt-1"
              checked={form.auto_reply_enabled || form.check_queue_reply_enabled}
              disabled={form.auto_reply_enabled}
              onChange={(e) => setForm((s) => ({ ...s, check_queue_reply_enabled: e.target.checked }))}
            />
            <span>
              ตอบ &quot;เช็คคิวของฉัน&quot; แม้ปิด Auto Reply
              <span className="mt-0.5 block text-xs text-slate-500">
                ปิด Auto Reply ไว้แต่ยังให้บอทตอบเฉพาะเมื่อลูกค้าถามคิว (กดปุ่ม &quot;เช็คคิวของฉัน&quot; หรือพิมพ์ &quot;เช็คคิว&quot;)
                ข้อความอื่นร้านตอบเองตามเดิม — ไม่เสียโควต้าข้อความ LINE
                {form.auto_reply_enabled ? ' (เปิด Auto Reply อยู่ บอทตอบเรื่องนี้ให้แล้ว)' : ''}
              </span>
            </span>
          </label>
        </div>
        <label className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="mt-1"
            checked={form.booking_echo_enabled}
            onChange={(e) => setForm((s) => ({ ...s, booking_echo_enabled: e.target.checked }))}
          />
          <span>
            แจ้งเตือนร้านใน LINE OA Chat เมื่อมีคิวใหม่ (และประหยัดโควตาข้อความ)
            <span className="mt-0.5 block text-xs text-slate-500">
              หลังลูกค้าจองสำเร็จ ระบบจะส่งข้อความ &quot;ยืนยันคิว...&quot; เข้าห้องแชทแทนลูกค้า
              เพื่อให้ chat.line.biz เด้งแจ้งเตือน — และระบบจะ<strong>ตอบกลับ</strong>ข้อความนั้นด้วยการ์ดยืนยัน + QR ชำระเงิน
              ซึ่งไม่นับโควตาข้อความของ LINE OA (ปิดไว้ = ส่งเป็น push นับโควตา 1 ข้อความต่อการจอง)
              ต้องเปิด scope <code>chat_message.write</code> ใน LIFF app ด้วย
            </span>
          </span>
        </label>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.reminder_enabled}
              onChange={(e) => setForm((s) => ({ ...s, reminder_enabled: e.target.checked }))}
            />
            <span>
              แจ้งเตือนลูกค้าล่วงหน้าก่อนถึงคิว
              <span className="mt-0.5 block text-xs text-slate-500">
                ส่งข้อความ LINE ไปหาลูกค้าก่อนเวลานัดตามที่ตั้งไว้ ส่งครั้งเดียวต่อคิว
                เฉพาะคิวที่จองผ่าน LINE และยังไม่ถูกยกเลิก คิวที่จองล่วงหน้าน้อยกว่าเวลาเตือนจะไม่ส่งซ้ำ
              </span>
            </span>
          </label>
          {form.reminder_enabled && (
            <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
              <label htmlFor="reminder_minutes" className="text-xs font-medium text-slate-600">
                เตือนก่อนถึงคิว
              </label>
              <select
                id="reminder_minutes"
                className="input max-w-[12rem]"
                value={form.reminder_minutes}
                onChange={(e) => setForm((s) => ({ ...s, reminder_minutes: Number(e.target.value) }))}
              >
                {reminderOptions.map((m) => (
                  <option key={m} value={m}>
                    {reminderLeadLabel(m)}
                    {(REMINDER_PRESETS as readonly number[]).includes(m) ? '' : ' (กำหนดเอง)'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-primary">บันทึก</button>
          <button type="button" className="btn-outline" onClick={() => void testConnection()} disabled={testing}>
            {testing ? 'กำลังทดสอบ...' : 'ทดสอบการเชื่อมต่อ'}
          </button>
        </div>

        {checks && (
          <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
            {checks.map((c) => (
              <li key={c.key} className={c.ok ? 'text-emerald-700' : 'text-rose-700'}>
                {c.ok ? '✓' : '✕'} {c.message}
              </li>
            ))}
          </ul>
        )}
      </form>

      <LineQuotaCard />

      <OwnerLineCard />

      <PlatformLineLinksCard />

      <LiffThemeCard />

      <CustomerGuideCard refreshKey={guideKey} />

      <AutomationSettingsCard />
    </PageShell>
  );
}
