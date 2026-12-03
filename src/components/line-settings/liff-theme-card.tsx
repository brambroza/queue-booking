'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { LiffThemeScope } from '@/components/line/liff-theme-scope';
import { LiffSection, LiffShell, LiffStepper, OptionCard } from '@/components/line/liff-ui';
import { LIFF_FONT_FAMILIES } from '@/lib/liff-theme/fonts';
import {
  DEFAULT_LIFF_THEME,
  LIFF_COLOR_PRESETS,
  LIFF_FONT_KEYS,
  LIFF_FONT_LABELS,
  PALE_COLOR_THRESHOLD,
  isDefaultLiffTheme,
  isHexColor,
  relativeLuminance,
  type LiffHeaderStyle,
  type LiffLogoShape,
  type LiffTheme,
} from '@/lib/liff-theme/liff-theme';

type ShopInfo = { name: string; shop_key: string | null; logo_url: string | null };
type Loaded = { theme: LiffTheme; shop: ShopInfo | null; migrated: boolean };

/** The system green, shown in the picker while the shop has no colour of its own. */
const SYSTEM_COLOR = LIFF_COLOR_PRESETS[0];

const SHAPE_OPTIONS: Array<[LiffLogoShape, string]> = [
  ['rounded', 'เหลี่ยมมน'],
  ['circle', 'วงกลม'],
];
const HEADER_OPTIONS: Array<[LiffHeaderStyle, string]> = [
  ['white', 'พื้นขาว'],
  ['brand', 'พื้นสีร้าน'],
];

/** Two-or-more choice toggle used for logo shape and header style. */
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<[T, string]>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-lg border border-slate-200">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`px-3 py-1.5 text-sm ${value === key ? 'bg-emerald-50 font-semibold text-emerald-700' : 'bg-white text-slate-700'} border-l border-slate-200 first:border-l-0`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** The real LIFF components under the draft theme, so the owner sees exactly what customers get. */
function LiffPreview({ theme, shop }: { theme: LiffTheme; shop: ShopInfo | null }) {
  return (
    <div className="mx-auto w-full max-w-[320px] overflow-hidden rounded-[28px] border-[8px] border-slate-800 [&>div]:!min-h-0 [&_main]:!min-h-0">
      <LiffThemeScope branding={{ theme, logoUrl: shop?.logo_url ?? null }}>
        <LiffShell shopName={shop?.name} title="จองคิว">
          <LiffStepper step={1} />
          <LiffSection title="เลือกบริการ">
            <OptionCard icon="⭐" title="บริการตัวอย่าง A" badge="จองล่าสุด" subtitle="45 นาที" trailing="฿250" selected onClick={() => undefined} />
            <OptionCard icon="🕒" title="บริการตัวอย่าง B" subtitle="30 นาที" trailing="฿180" selected={false} onClick={() => undefined} />
          </LiffSection>
          <Button variant="contained" size="large" fullWidth tabIndex={-1}>
            ถัดไป
          </Button>
        </LiffShell>
      </LiffThemeScope>
    </div>
  );
}

/**
 * "ธีมหน้าจองคิว (LIFF)" section of /portal/line-settings: the shop's own
 * colour, font and logo for every LIFF screen, with a live preview.
 */
export function LiffThemeCard() {
  const { push } = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<LiffTheme>({ ...DEFAULT_LIFF_THEME });
  const [hexText, setHexText] = useState<string>(SYSTEM_COLOR);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/liff-theme', { cache: 'no-store' });
        const json = (await res.json().catch(() => ({}))) as { data?: Loaded };
        if (!res.ok || !json.data) return setLoadError(true);
        setLoaded(json.data);
        setDraft(json.data.theme);
        setHexText(json.data.theme.color ?? SYSTEM_COLOR);
      } catch {
        setLoadError(true);
      }
    })();
  }, []);

  /** Apply a colour from a swatch, the native picker or a completed HEX entry. */
  function setColor(hex: string) {
    const value = hex.toUpperCase();
    setDraft((d) => ({ ...d, color: value }));
    setHexText(value);
  }

  function onHexInput(text: string) {
    setHexText(text);
    const candidate = text.trim().startsWith('#') ? text.trim() : `#${text.trim()}`;
    if (isHexColor(candidate)) setDraft((d) => ({ ...d, color: candidate.toUpperCase() }));
  }

  async function save(theme: LiffTheme, success: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/liff-theme', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(theme),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: { theme: LiffTheme }; error?: string };
      if (!res.ok || !json.data) {
        push(res.status === 403 ? 'บัญชีนี้ไม่มีสิทธิ์เปลี่ยนธีม LIFF' : json.error ?? 'บันทึกไม่สำเร็จ', 'error');
        return;
      }
      const saved = json.data.theme;
      setLoaded((l) => (l ? { ...l, theme: saved } : l));
      setDraft(saved);
      setHexText(saved.color ?? SYSTEM_COLOR);
      push(success);
    } catch {
      push('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง', 'error');
    } finally {
      setBusy(false);
    }
  }

  const shell = 'mt-4 max-w-4xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
  const heading = <h3 className="text-sm font-semibold text-slate-900">ธีมหน้าจองคิว (LIFF)</h3>;

  if (loadError) {
    return (
      <section className={shell}>
        {heading}
        <p className="mt-1 text-sm text-rose-600">โหลดการตั้งค่าธีมไม่สำเร็จ ลองรีเฟรชหน้านี้อีกครั้ง</p>
      </section>
    );
  }
  if (!loaded) {
    return (
      <section className={shell}>
        {heading}
        <p className="mt-1 text-sm text-slate-500">กำลังโหลด...</p>
      </section>
    );
  }
  if (!loaded.migrated) {
    return (
      <section className={shell}>
        {heading}
        <p className="mt-1 text-sm text-amber-700">ฟีเจอร์นี้ยังไม่พร้อมใช้งานบนระบบ กรุณาแจ้งผู้ดูแลระบบ</p>
      </section>
    );
  }

  const activeColor = draft.color ?? SYSTEM_COLOR;
  const hexInvalid = !isHexColor(hexText.trim().startsWith('#') ? hexText.trim() : `#${hexText.trim()}`);
  const pale = relativeLuminance(activeColor) > PALE_COLOR_THRESHOLD;
  const dirty = JSON.stringify(draft) !== JSON.stringify(loaded.theme);
  const hasLogo = Boolean(loaded.shop?.logo_url);

  return (
    <section className={shell}>
      {heading}
      <p className="mt-1 text-xs text-slate-500">
        สี ฟอนต์ และโลโก้ที่ลูกค้าเห็นเมื่อเปิดจองคิว คิวของฉัน สั่งอาหาร และชำระเงินผ่าน LINE ของร้านนี้ ร้านที่ไม่ตั้งค่าจะใช้สีเขียวและฟอนต์ Kanit ของระบบ
      </p>

      <div className="mt-4 grid gap-6 md:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">สีธีม</p>
            <div className="flex flex-wrap gap-2">
              {LIFF_COLOR_PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`สี ${hex}`}
                  aria-pressed={activeColor === hex}
                  onClick={() => setColor(hex)}
                  className={`h-8 w-8 rounded-lg border-2 border-white ring-1 ${activeColor === hex ? 'ring-2 ring-slate-900' : 'ring-slate-200'}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="เลือกสีเอง"
                value={activeColor.toLowerCase()}
                onChange={(e) => setColor(e.target.value)}
                className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5"
              />
              <input
                className="input max-w-[9rem] font-mono uppercase"
                aria-label="รหัสสี HEX"
                maxLength={7}
                spellCheck={false}
                value={hexText}
                onChange={(e) => onHexInput(e.target.value)}
                onBlur={() => setHexText(activeColor)}
              />
            </div>
            {hexInvalid ? <p className="text-xs text-rose-600">ใส่รหัสสีแบบ #RRGGBB เช่น #1F6FEB</p> : null}
            {pale ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                สีนี้อ่อนมาก ระบบจะเปลี่ยนตัวอักษรบนปุ่มเป็นสีเข้มให้ แต่เส้นขอบและข้อความสีธีมบนพื้นขาวอาจอ่านยาก
              </p>
            ) : (
              <p className="text-xs text-slate-500">เลือกสีเดียว ระบบคิดสีอ่อน สีเข้ม และสีตัวอักษรบนปุ่มให้เอง</p>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">ฟอนต์</p>
            <div className="grid grid-cols-2 gap-2">
              {LIFF_FONT_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={draft.font === key}
                  onClick={() => setDraft((d) => ({ ...d, font: key }))}
                  className={`min-w-0 rounded-xl border px-3 py-2 text-left ${draft.font === key ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white'}`}
                >
                  <span className="block truncate text-[15px] text-slate-900" style={{ fontFamily: LIFF_FONT_FAMILIES[key] }}>
                    จองคิว 13:00
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {LIFF_FONT_LABELS[key]}
                    {key === DEFAULT_LIFF_THEME.font ? ' · ค่าเริ่มต้น' : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">โลโก้ร้าน</p>
            <div className="flex items-center gap-3">
              {hasLogo ? (
                // Plain <img>: Supabase Storage is not in next.config `images.remotePatterns`.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={loaded.shop?.logo_url ?? ''} alt="โลโก้ร้าน" className="h-12 w-12 rounded-xl border border-slate-200 bg-white object-contain" />
              ) : (
                <span className="grid h-12 w-12 place-items-center rounded-xl border border-dashed border-slate-300 text-[11px] text-slate-400">ไม่มี</span>
              )}
              <p className="text-xs text-slate-500">
                {hasLogo ? 'ใช้โลโก้จากข้อมูลร้าน' : 'ร้านยังไม่ได้อัปโหลดโลโก้'}{' '}
                <Link href="/portal/settings" className="font-semibold text-emerald-700 underline">
                  {hasLogo ? 'เปลี่ยนโลโก้' : 'อัปโหลดโลโก้'}
                </Link>
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 accent-emerald-600"
                checked={draft.show_logo}
                onChange={(e) => setDraft((d) => ({ ...d, show_logo: e.target.checked }))}
              />
              แสดงโลโก้ที่มุมซ้ายบนของ LIFF
            </label>
            <p className="text-xs text-slate-500">ปิดไว้ หรือร้านยังไม่มีโลโก้ จะแสดงตัวอักษรแรกของชื่อร้านบนพื้นสีธีม</p>
            <Segmented label="รูปทรงกรอบโลโก้" options={SHAPE_OPTIONS} value={draft.logo_shape} onChange={(v) => setDraft((d) => ({ ...d, logo_shape: v }))} />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">แถบหัว</p>
            <Segmented label="แถบหัว" options={HEADER_OPTIONS} value={draft.header} onChange={(v) => setDraft((d) => ({ ...d, header: v }))} />
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy || !dirty || hexInvalid} onClick={() => void save(draft, 'บันทึกธีม LIFF แล้ว')}>
              {busy ? 'กำลังบันทึก...' : 'บันทึกธีม'}
            </button>
            <button
              type="button"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-50"
              disabled={busy || (isDefaultLiffTheme(draft) && isDefaultLiffTheme(loaded.theme))}
              onClick={() => void save({ ...DEFAULT_LIFF_THEME }, 'กลับเป็นธีมของระบบแล้ว')}
            >
              กลับเป็นค่าเริ่มต้นของระบบ
            </button>
          </div>
          <p className="text-xs text-slate-500">หลังบันทึก ลูกค้าจะเห็นธีมใหม่ภายในประมาณ 1 นาที</p>
        </div>

        <div className="min-w-0">
          <p className="mb-2 text-center text-xs text-slate-500">ตัวอย่างที่ลูกค้าเห็น</p>
          <LiffPreview theme={draft} shop={loaded.shop} />
        </div>
      </div>
    </section>
  );
}
