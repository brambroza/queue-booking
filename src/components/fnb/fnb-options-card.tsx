'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Card, CardContent, Divider, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { FNB_OPTIONS_OFF, type FnbOptions } from '@/lib/fnb/options';
import { BESTSELLER_DAYS_CHOICES, BESTSELLER_TOP, BESTSELLER_TOP_RANGE, BESTSELLER_WINDOW_DAYS, bestsellerRuleTh } from '@/lib/fnb/bestsellers';

type Settings = {
  enabled: boolean;
  options: FnbOptions;
  promptpay_ready: boolean;
};

type ServiceOption = { id: string; service_name: string };

/** Minutes before the booked time a paid pre-order goes to the kitchen. */
const LEAD_CHOICES = [10, 15, 20, 30, 45, 60];

/** Request field of each switch, as `/api/fnb-settings` names them. */
type PatchBody = Partial<{
  fnb_preorder_enabled: boolean;
  fnb_pickup_enabled: boolean;
  fnb_pickup_service_id: string | null;
  fnb_pay_enabled: boolean;
  fnb_preorder_require_prepay: boolean;
  fnb_preorder_lead_minutes: number;
  fnb_photo_menu_enabled: boolean;
  fnb_order_at_booking_enabled: boolean;
  fnb_auto_bestseller_enabled: boolean;
  fnb_bestseller_top: number;
  fnb_bestseller_days: number;
}>;

type Props = {
  /** F&B itself is on (plan allows and the main switch is on). The card is hidden otherwise. */
  masterOn: boolean;
};

/**
 * Portal: the optional F&B switches — pre-order for a booked table, pre-order
 * for pickup, pay the food bill in LIFF. Every one is off until the owner
 * turns it on, and the shop runs the standard flow (order after check-in, pay
 * at the counter) until then.
 *
 * Each change is saved on the spot and reverted when the server refuses it.
 */
export function FnbOptionsCard({ masterOn }: Props) {
  const { push } = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [resSettings, resServices] = await Promise.all([
      fetch('/api/fnb-settings', { cache: 'no-store' }),
      fetch('/api/services?page_size=100&active=true', { cache: 'no-store' }),
    ]);
    if (resSettings.ok) {
      const json = await resSettings.json();
      setSettings({
        enabled: Boolean(json.data?.enabled),
        options: (json.data?.options as FnbOptions | undefined) ?? FNB_OPTIONS_OFF,
        promptpay_ready: Boolean(json.data?.promptpay_ready),
      });
    }
    if (resServices.ok) {
      const json = await resServices.json();
      setServices(((json.data ?? []) as ServiceOption[]).map((s) => ({ id: s.id, service_name: s.service_name })));
    }
  }, []);

  useEffect(() => {
    if (masterOn) void load();
  }, [masterOn, load]);

  /** Save one change; on refusal show why and reload what is really stored. */
  async function save(body: PatchBody) {
    if (saving) return;
    setSaving(true);
    const res = await fetch('/api/fnb-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) push((json as { error?: string; message?: string }).error ?? (json as { message?: string }).message ?? 'บันทึกการตั้งค่าไม่สำเร็จ', 'error');
    await load();
  }

  if (!masterOn || !settings) return null;
  const o = settings.options;
  const bestsellerTop = o.bestsellerTop ?? BESTSELLER_TOP;
  const bestsellerDays = o.bestsellerDays ?? BESTSELLER_WINDOW_DAYS;
  // A stored value outside the offered list (set another way) still shows as itself.
  const dayChoices = BESTSELLER_DAYS_CHOICES.includes(bestsellerDays) ? BESTSELLER_DAYS_CHOICES : [...BESTSELLER_DAYS_CHOICES, bestsellerDays].sort((a, b) => a - b);

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" fontWeight={600}>ตัวเลือกเสริม</Typography>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
          ทุกข้อปิดไว้เป็นค่าเริ่มต้น ร้านทำงานแบบมาตรฐาน (ลูกค้าเช็คอินแล้วสั่ง จ่ายที่ร้าน) จนกว่าจะเปิดข้อใดข้อหนึ่ง
        </Typography>

        <Stack spacing={1.5} divider={<Divider flexItem />}>
          <div>
            <FormControlLabel
              control={<Switch checked={o.photoMenu} disabled={saving} onChange={(e) => void save({ fnb_photo_menu_enabled: e.target.checked })} />}
              label="แสดงเมนูแบบรูปภาพ"
            />
            <Typography variant="caption" color="text.secondary" display="block">
              ลูกค้าเห็นเมนูเป็นการ์ดรูปใหญ่ แตะรูปเพื่อดูรายละเอียด เหมาะเมื่อใส่รูปเมนูครบแล้ว เมนูที่ยังไม่มีรูปจะแสดงภาพแทน · ปิด = รายการแบบเดิม
            </Typography>
          </div>

          <div>
            <FormControlLabel
              control={<Switch checked={o.autoBestseller} disabled={saving} onChange={(e) => void save({ fnb_auto_bestseller_enabled: e.target.checked })} />}
              label="ติดป้าย “ขายดี” อัตโนมัติจากยอดสั่งจริง"
            />
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.25 }}>
              ระบบติดป้ายให้ {bestsellerRuleTh(bestsellerTop, bestsellerDays)} อัปเดตทุก 10 นาที · ป้ายขายดีที่ร้านเปิดเองในแต่ละเมนูยังแสดงเหมือนเดิม · ปิด = มีเฉพาะป้ายที่ร้านเปิดเอง
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                select
                size="small"
                label="จำนวนเมนูขายดี"
                value={bestsellerTop}
                disabled={saving}
                onChange={(e) => void save({ fnb_bestseller_top: Number(e.target.value) })}
                sx={{ minWidth: 180 }}
              >
                {Array.from({ length: BESTSELLER_TOP_RANGE.max - BESTSELLER_TOP_RANGE.min + 1 }, (_, i) => BESTSELLER_TOP_RANGE.min + i).map((n) => (
                  <MenuItem key={n} value={n}>{n} เมนู</MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="นับยอดสั่งย้อนหลัง"
                value={bestsellerDays}
                disabled={saving}
                onChange={(e) => void save({ fnb_bestseller_days: Number(e.target.value) })}
                sx={{ minWidth: 180 }}
              >
                {dayChoices.map((n) => (
                  <MenuItem key={n} value={n}>{n} วัน</MenuItem>
                ))}
              </TextField>
            </Stack>
          </div>

          <div>
            <FormControlLabel
              control={<Switch checked={o.preorderEnabled} disabled={saving} onChange={(e) => void save({ fnb_preorder_enabled: e.target.checked })} />}
              label="ให้ลูกค้าที่จองโต๊ะสั่งอาหารล่วงหน้า"
            />
            <Typography variant="caption" color="text.secondary" display="block">
              ลูกค้าที่คิวยืนยันแล้วสั่งได้ก่อนมาถึง ออเดอร์จะรอที่แท็บ “สั่งล่วงหน้า” และเข้าครัวเองเมื่อถึงเวลาหรือเมื่อลูกค้าเช็คอิน
            </Typography>
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={Boolean(o.orderAtBooking) && (o.preorderEnabled || o.pickupEnabled)}
                  disabled={saving || !(o.preorderEnabled || o.pickupEnabled)}
                  onChange={(e) => void save({ fnb_order_at_booking_enabled: e.target.checked })}
                />
              }
              label="ให้ลูกค้าเลือกอาหารและชำระเงินต่อทันทีในหน้าจอง"
            />
            <Typography variant="caption" color="text.secondary" display="block">
              เมื่อลูกค้ากดยืนยันจองแล้ว หน้าจองจะเปิดเมนูให้สั่งล่วงหน้าต่อเลย และแสดง QR ชำระค่าอาหารถ้าเปิด “ชำระค่าอาหารในระบบ” ไว้ ลูกค้าปิดเพื่อข้ามได้ คิวยังอยู่ · ปิด = ลูกค้ากด “สั่งอาหารล่วงหน้า” เองที่หน้าคิวของฉันแบบเดิม · ต้องเปิดสั่งล่วงหน้าหรือมารับเองก่อน
            </Typography>
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={o.pickupEnabled}
                  disabled={saving || (!o.pickupEnabled && !o.pickupServiceId)}
                  onChange={(e) => void save({ fnb_pickup_enabled: e.target.checked })}
                />
              }
              label="รับออเดอร์ล่วงหน้าแบบมารับเอง"
            />
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              เลือกบริการที่ลูกค้าใช้จองเวลารับ (เช่น “สั่งกลับบ้าน / มารับเอง”) คิวของบริการนี้จะสั่งอาหารได้ทันทีหลังจอง และขึ้นจอคิวเหมือนคิวอื่น
            </Typography>
            <TextField
              select
              size="small"
              fullWidth
              label="บริการสำหรับมารับเอง"
              value={o.pickupServiceId ?? ''}
              disabled={saving}
              onChange={(e) => void save({ fnb_pickup_service_id: e.target.value || null })}
            >
              <MenuItem value="">ยังไม่ได้เลือก</MenuItem>
              {services.map((s) => (
                <MenuItem key={s.id} value={s.id}>{s.service_name}</MenuItem>
              ))}
            </TextField>
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={o.payEnabled}
                  disabled={saving || (!o.payEnabled && !settings.promptpay_ready)}
                  onChange={(e) => void save({ fnb_pay_enabled: e.target.checked })}
                />
              }
              label="ให้ลูกค้าชำระค่าอาหารในระบบ (QR พร้อมเพย์ + ส่งสลิป)"
            />
            <Typography variant="caption" color="text.secondary" display="block">
              เงินเข้าบัญชีพร้อมเพย์ของร้านโดยตรง พนักงานกดยืนยันสลิปที่หน้า “ออเดอร์อาหาร” ไม่กระทบการชำระค่าจองคิว
            </Typography>
            {!settings.promptpay_ready ? (
              <Alert severity="info" sx={{ mt: 1 }}>ต้องตั้งค่าพร้อมเพย์ของร้านที่หน้า “ตั้งค่าการชำระเงิน” ก่อน จึงจะเปิดข้อนี้ได้</Alert>
            ) : null}
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={o.requirePrepay && o.payEnabled}
                  disabled={saving || !o.payEnabled}
                  onChange={(e) => void save({ fnb_preorder_require_prepay: e.target.checked })}
                />
              }
              label="ออเดอร์ล่วงหน้าต้องชำระก่อน ร้านจึงเริ่มทำ"
            />
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              ปิด = ออเดอร์ที่ยังไม่ชำระจะเข้าครัวเมื่อลูกค้าเช็คอิน · เปิด = ต้องชำระก่อนเท่านั้น (กันลูกค้าไม่มาแล้วอาหารเสีย)
            </Typography>
            <TextField
              select
              size="small"
              label="ออเดอร์ที่ชำระแล้ว เริ่มทำก่อนเวลานัด"
              value={LEAD_CHOICES.includes(o.leadMinutes) ? o.leadMinutes : ''}
              disabled={saving}
              onChange={(e) => void save({ fnb_preorder_lead_minutes: Number(e.target.value) })}
              sx={{ minWidth: 260 }}
            >
              {LEAD_CHOICES.includes(o.leadMinutes) ? null : <MenuItem value="">{o.leadMinutes} นาที</MenuItem>}
              {LEAD_CHOICES.map((n) => (
                <MenuItem key={n} value={n}>{n} นาที</MenuItem>
              ))}
            </TextField>
          </div>
        </Stack>
      </CardContent>
    </Card>
  );
}
