'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';

/**
 * super_admin card on /portal/shop-subscriptions for the self-service bot of
 * the QueueBooking OA: publish its rich menu, see who is waiting for a person
 * and hand them back to the bot, and read what people asked.
 * Data from `/api/admin/platform-oa/*`.
 */

type RichMenuState = {
  available: boolean;
  configured: boolean;
  /** The OA the env token belongs to, as LINE reports it. null = LINE could not say. */
  oa?: { basic_id: string | null; display_name: string | null } | null;
  rich_menu_id: string | null;
  published_at: string | null;
  buttons: string[];
};

type Handoff = {
  line_user_id: string;
  display_name: string | null;
  requested_at: string | null;
  until: string | null;
  last_text: string | null;
};

type Stats = {
  available: boolean;
  bot_enabled: boolean;
  days?: number;
  total?: number;
  unknown?: number;
  unknown_rate?: number;
  follows?: number;
  unfollows?: number;
  handoffs?: number;
  by_intent?: Array<{ intent: string; count: number }>;
  unanswered?: Array<{ text: string; created_at: string }>;
};

const TONE = { ok: '#059669', warn: '#d97706' } as const;

const INTENT_LABEL: Record<string, string> = {
  pricing: 'ราคา',
  pricing_plan_detail: 'รายละเอียดแพ็กเกจ',
  trial: 'ทดลองใช้',
  trial_demo: 'ลองเล่น demo',
  line_setup: 'วิธีเชื่อม LINE',
  line_setup_step: 'ขั้นตอนเชื่อม LINE',
  line_setup_check: 'ตรวจร้าน',
  human: 'ติดต่อเจ้าหน้าที่',
  human_cancel: 'กลับไปคุยกับบอท',
  secret_warning: 'ส่งรหัสลับในแชท',
  menu: 'เมนู / ทักทาย',
  unknown: 'ตอบไม่ได้',
};

/** "2 พ.ย. 14:05" in Bangkok time. */
function formatTime(iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    const json = (await res.json().catch(() => ({}))) as { data?: T };
    return res.ok && json.data ? json.data : null;
  } catch {
    return null;
  }
}

export function PlatformOaBotCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const [menu, setMenu] = useState<RichMenuState | null>(null);
  const [handoffs, setHandoffs] = useState<Handoff[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [open, setOpen] = useState(false);

  const reload = useCallback(async () => {
    const [m, h, s] = await Promise.all([
      getJson<RichMenuState>('/api/admin/platform-oa/rich-menu'),
      getJson<{ available: boolean; handoffs: Handoff[] }>('/api/admin/platform-oa/handoffs'),
      getJson<Stats>('/api/admin/platform-oa/stats?days=30'),
    ]);
    setMenu(m);
    setHandoffs(h?.handoffs ?? []);
    setStats(s);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function changeMenu(method: 'POST' | 'DELETE') {
    const publish = method === 'POST';
    const oaLabel = menu?.oa ? [menu.oa.display_name, menu.oa.basic_id].filter(Boolean).join(' · ') : null;
    await confirm({
      tone: publish ? 'primary' : 'warning',
      title: publish ? 'เผยแพร่ Rich menu ของ OA QueueBooking?' : 'ยกเลิก Rich menu ของ OA QueueBooking?',
      description: publish
        ? 'เพื่อนทุกคนของ OA จะเห็นเมนู 4 ปุ่มนี้ทันที เมนูเดิมที่ระบบเคยเผยแพร่จะถูกลบ'
        : 'เพื่อนของ OA จะไม่เห็นเมนู 4 ปุ่ม บอทยังตอบข้อความที่พิมพ์ได้ตามปกติ',
      context: { primary: oaLabel ? `LINE OA: ${oaLabel}` : 'LINE OA: ไม่ทราบ', secondary: (menu?.buttons ?? []).join(' · ') || undefined },
      acknowledge: publish ? 'ตรวจแล้วว่าชื่อ LINE OA ด้านบนคือ OA ของ QueueBooking ไม่ใช่ของร้านลูกค้า' : undefined,
      confirmLabel: publish ? 'เผยแพร่เมนู' : 'ยกเลิกเมนู',
      cancelLabel: publish ? undefined : 'ไม่ยกเลิก',
      onConfirm: async () => {
        const res = await fetch('/api/admin/platform-oa/rich-menu', { method });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? 'ทำรายการไม่สำเร็จ');
        }
        push(publish ? 'เผยแพร่ Rich menu แล้ว' : 'ยกเลิก Rich menu แล้ว');
        await reload();
      },
    });
  }

  async function closeCase(h: Handoff) {
    await confirm({
      tone: 'primary',
      title: 'ปิดเคสและคืนให้บอท?',
      description: 'บอทจะกลับมาตอบคนนี้อัตโนมัติ ปิดเมื่อทีมงานตอบใน LINE OA Manager เรียบร้อยแล้ว',
      context: { primary: h.display_name ?? 'ไม่ทราบชื่อ LINE', secondary: h.last_text ?? undefined },
      confirmLabel: 'ปิดเคส',
      onConfirm: async () => {
        const res = await fetch('/api/admin/platform-oa/handoffs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ line_user_id: h.line_user_id, action: 'close' }),
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? 'ปิดเคสไม่สำเร็จ');
        }
        push('ปิดเคสแล้ว บอทกลับมาตอบคนนี้');
        await reload();
      },
    });
  }

  if (!menu && !stats) return null;
  const notMigrated = stats ? !stats.available : menu ? !menu.available : false;
  const waiting = handoffs?.length ?? 0;

  return (
    <div className="mt-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium" style={{ color: 'var(--text)' }}>
          บอทตอบอัตโนมัติของ OA QueueBooking
        </span>
        {stats ? (
          <span style={{ color: stats.bot_enabled ? TONE.ok : TONE.warn }}>
            {stats.bot_enabled ? 'เปิดอยู่' : 'ปิดอยู่ (PLATFORM_BOT_ENABLED=false) รับเฉพาะรหัสผูกร้าน'}
          </span>
        ) : null}
        {notMigrated ? <span style={{ color: TONE.warn }}>ยังไม่ได้รัน migration 202612210002 — บอทตอบได้ แต่ไม่มีสถิติและโหมดติดต่อเจ้าหน้าที่</span> : null}
        {waiting > 0 ? <span style={{ color: TONE.warn }}>รอทีมงานตอบ {waiting} คน</span> : null}
        <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => setOpen((v) => !v)}>
          {open ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด'}
        </button>
      </div>

      {open ? (
        <div className="mt-3 space-y-4">
          <section>
            <p className="mb-1 font-medium" style={{ color: 'var(--text)' }}>
              Rich menu ({(menu?.buttons ?? []).join(' / ')})
            </p>
            {!menu?.configured ? (
              <p style={{ color: TONE.warn }}>ยังไม่ได้ตั้งค่า token ของ OA QueueBooking</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p className="w-full" style={{ color: menu.oa ? 'var(--text)' : TONE.warn }}>
                  {menu.oa
                    ? `เมนูจะไปที่ LINE OA: ${[menu.oa.display_name, menu.oa.basic_id].filter(Boolean).join(' · ')} (จาก token ใน env ไม่ใช้ token ของร้านลูกค้า)`
                    : 'ถาม LINE ไม่ได้ว่า token ใน env เป็นของ OA ไหน จึงยังเผยแพร่ไม่ได้ ตรวจ LINE_CHANNEL_ACCESS_TOKEN'}
                </p>
                <span style={{ color: menu.rich_menu_id ? TONE.ok : undefined }}>
                  {menu.rich_menu_id ? `✓ เผยแพร่แล้ว ${formatTime(menu.published_at)} · ${menu.rich_menu_id}` : 'ยังไม่ได้เผยแพร่'}
                </span>
                <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" disabled={!menu.available || !menu.oa} onClick={() => void changeMenu('POST')}>
                  {menu.rich_menu_id ? 'เผยแพร่ใหม่' : 'เผยแพร่เมนู'}
                </button>
                {menu.rich_menu_id ? (
                  <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => void changeMenu('DELETE')}>
                    ยกเลิกเมนู
                  </button>
                ) : null}
              </div>
            )}
            <p className="mt-1">
              ใน LINE OA Manager ตั้ง: แชท เปิด · Webhook เปิด · ข้อความตอบกลับอัตโนมัติ ปิด · ข้อความทักทายเพื่อนใหม่ ปิด (บอทส่งคำทักทายเอง)
            </p>
          </section>

          <section>
            <p className="mb-1 font-medium" style={{ color: 'var(--text)' }}>
              รอเจ้าหน้าที่ตอบ ({waiting})
            </p>
            {waiting === 0 ? (
              <p>ไม่มีเคสค้าง</p>
            ) : (
              <ul className="space-y-1.5">
                {(handoffs ?? []).map((h) => (
                  <li key={h.line_user_id} className="flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span style={{ color: 'var(--text)' }}>{h.display_name ?? 'ไม่ทราบชื่อ LINE'}</span> · ขอเมื่อ {formatTime(h.requested_at)}
                      {h.last_text ? <span className="block truncate">ล่าสุด: {h.last_text}</span> : null}
                    </span>
                    <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => void closeCase(h)}>
                      ปิดเคส คืนให้บอท
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1">ตอบลูกค้าใน LINE OA Manager · ไม่ปิดเคส บอทจะกลับมาตอบเองหลัง 24 ชม.</p>
          </section>

          {stats?.available ? (
            <section>
              <p className="mb-1 font-medium" style={{ color: 'var(--text)' }}>
                {stats.days} วันล่าสุด
              </p>
              <p>
                ข้อความ/ปุ่ม {stats.total ?? 0} · บอทตอบไม่ได้ {stats.unknown ?? 0} ({stats.unknown_rate ?? 0}%) · ขอติดต่อเจ้าหน้าที่ {stats.handoffs ?? 0} · เพื่อนใหม่{' '}
                {stats.follows ?? 0} · บล็อก {stats.unfollows ?? 0}
              </p>
              {(stats.by_intent?.length ?? 0) > 0 ? (
                <p className="mt-1">{stats.by_intent!.map((r) => `${INTENT_LABEL[r.intent] ?? r.intent} ${r.count}`).join(' · ')}</p>
              ) : null}
              {(stats.unanswered?.length ?? 0) > 0 ? (
                <details className="mt-1">
                  <summary className="cursor-pointer">คำถามที่บอทตอบไม่ได้ล่าสุด ({stats.unanswered!.length})</summary>
                  <ul className="mt-1 space-y-0.5">
                    {stats.unanswered!.map((u, i) => (
                      <li key={`${u.created_at}-${i}`}>
                        {formatTime(u.created_at)} — {u.text}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
