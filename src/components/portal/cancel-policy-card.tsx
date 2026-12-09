'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Card, CardContent, Chip, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  CANCEL_CUTOFF_PRESETS,
  DEFAULT_CANCEL_CUTOFF_HOURS,
  MAX_CANCEL_CUTOFF_HOURS,
  cancelDeadlineMs,
  formatCancelDeadline,
  normalizeCutoffHours,
} from '@/lib/booking/cancel-policy';

/** Example queue used in the card's preview line. */
const EXAMPLE_DATE = '2026-01-15';
const EXAMPLE_TIME = '18:00';

/**
 * Owner card on /portal/payment-settings#cancel-policy: switch the shop's
 * cancellation policy on / off and set how many hours before the queue a
 * customer must cancel to get the value back (paid queue → store credit,
 * package → minutes). Saved through `PATCH /api/shop-display-settings`.
 *
 * Off (default) = cancelling behaves as it always did. Before migration
 * 202612090001 the card says the feature is not ready and saves nothing.
 */
export function CancelPolicyCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [savedHours, setSavedHours] = useState(DEFAULT_CANCEL_CUTOFF_HOURS);
  const [hoursText, setHoursText] = useState(String(DEFAULT_CANCEL_CUTOFF_HOURS));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch('/api/shop-display-settings', { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) return setLoadError(true);
        const hours = normalizeCutoffHours(json.data?.cancel_cutoff_hours);
        setReady(json.data?.cancel_policy_ready === true);
        setEnabled(json.data?.cancel_policy_enabled === true);
        setSavedHours(hours);
        setHoursText(String(hours));
      } catch {
        if (alive) setLoadError(true);
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const typed = hoursText.trim();
  const hoursValid = /^\d{1,3}$/.test(typed) && Number(typed) <= MAX_CANCEL_CUTOFF_HOURS;
  const hours = hoursValid ? Number(typed) : savedHours;
  const dirty = hoursValid && hours !== savedHours;
  const exampleDeadline = formatCancelDeadline(cancelDeadlineMs(EXAMPLE_DATE, EXAMPLE_TIME, hours), EXAMPLE_DATE);

  /**
   * Write the policy keys; on failure nothing local changes.
   * @param patch - Keys for `PATCH /api/shop-display-settings`.
   * @returns true when saved.
   */
  async function save(patch: { cancel_policy_enabled?: boolean; cancel_cutoff_hours?: number }): Promise<boolean> {
    setSaving(true);
    try {
      const res = await fetch('/api/shop-display-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? 'บันทึกนโยบายไม่สำเร็จ', 'error');
        return false;
      }
      if (patch.cancel_policy_enabled !== undefined) setEnabled(patch.cancel_policy_enabled);
      if (patch.cancel_cutoff_hours !== undefined) {
        setSavedHours(patch.cancel_cutoff_hours);
        setHoursText(String(patch.cancel_cutoff_hours));
      }
      push('บันทึกนโยบายยกเลิกคิวแล้ว');
      return true;
    } catch {
      push('บันทึกนโยบายไม่สำเร็จ', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Turning the policy on changes what customers get back, so the owner confirms the terms first. */
  async function onToggle(next: boolean) {
    if (!next) {
      const ok = await confirm({
        tone: 'warning',
        title: 'ปิดนโยบายยกเลิกคิว?',
        description: 'ลูกค้าที่ยกเลิกคิวที่จ่ายเงินแล้วจะไม่ได้เครดิตอัตโนมัติอีก ร้านต้องจัดการคืนเงินเอง ส่วนแพ็กเกจจะคืนนาทีทุกครั้งเหมือนเดิม เครดิตที่ลูกค้ามีอยู่ยังใช้ได้',
        confirmLabel: 'ปิดนโยบาย',
        cancelLabel: 'เปิดไว้ตามเดิม',
      });
      if (ok) await save({ cancel_policy_enabled: false });
      return;
    }
    const ok = await confirm({
      tone: 'primary',
      title: 'เปิดนโยบายยกเลิกคิว?',
      description: `ลูกค้าที่ยกเลิกก่อนถึงคิวอย่างน้อย ${hours} ชม. ได้เครดิต (คิวที่จ่ายเงิน) หรือได้นาทีคืน (คิวที่ใช้แพ็กเกจ) ยกเลิกช้ากว่านั้นไม่ได้คืน ใช้กับคิวที่จองหลังจากเปิดเท่านั้น คิวที่จองไว้ก่อนหน้ายังเป็นแบบเดิม`,
      confirmLabel: 'เปิดนโยบาย',
    });
    if (ok) await save({ cancel_policy_enabled: true, ...(dirty ? { cancel_cutoff_hours: hours } : {}) });
  }

  return (
    <Card id="cancel-policy">
      <CardContent>
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <div>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>นโยบายยกเลิกคิว</Typography>
              <Typography variant="body2" color="text.secondary">
                กำหนดว่าลูกค้าต้องยกเลิกก่อนถึงคิวกี่ชั่วโมง จึงจะได้เครดิตหรือได้นาทีแพ็กเกจคืน
              </Typography>
            </div>
            <FormControlLabel
              sx={{ m: 0 }}
              control={<Switch checked={enabled} disabled={!loaded || !ready || saving} onChange={(e) => void onToggle(e.target.checked)} />}
              label={enabled ? 'เปิด' : 'ปิด'}
              labelPlacement="start"
            />
          </Stack>

          {loaded && loadError ? <Alert severity="error">โหลดการตั้งค่าไม่สำเร็จ กรุณารีเฟรชหน้า</Alert> : null}
          {loaded && !loadError && !ready ? (
            <Alert severity="info">ยังไม่พร้อมใช้งาน (รอเปิดใช้ฐานข้อมูล) การยกเลิกคิวยังทำงานแบบเดิม</Alert>
          ) : null}

          {loaded && ready ? (
            <>
              <div>
                <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>ลูกค้าต้องยกเลิกก่อนถึงคิว</Typography>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                  {CANCEL_CUTOFF_PRESETS.map((preset) => (
                    <Chip
                      key={preset}
                      label={`${preset} ชม.`}
                      color={hours === preset ? 'primary' : 'default'}
                      variant={hours === preset ? 'filled' : 'outlined'}
                      onClick={() => setHoursText(String(preset))}
                    />
                  ))}
                  <TextField
                    id="cancel-cutoff-hours"
                    size="small"
                    label="กำหนดเอง (ชม.)"
                    value={hoursText}
                    onChange={(e) => setHoursText(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                    error={!hoursValid}
                    helperText={!hoursValid ? `0–${MAX_CANCEL_CUTOFF_HOURS} ชั่วโมง` : undefined}
                    slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    sx={{ width: 150 }}
                  />
                  <Button variant="contained" disabled={!dirty || saving} onClick={() => void save({ cancel_cutoff_hours: hours })}>
                    บันทึกจำนวนชั่วโมง
                  </Button>
                </Stack>
              </div>

              <Alert severity={enabled ? 'success' : 'info'} icon={false}>
                <Typography variant="body2">
                  <b>ยกเลิกทัน:</b> คิวที่จ่ายเงินแล้วได้เครดิตเท่าราคาคิว ใช้จองครั้งถัดไป (ไม่คืนเงินสด) · คิวที่ใช้แพ็กเกจได้นาทีคืน
                </Typography>
                <Typography variant="body2">
                  <b>ยกเลิกช้า:</b> ยกเลิกได้ แต่ไม่ได้เครดิตและไม่ได้นาทีคืน ลูกค้าต้องกดยืนยันอีกครั้ง
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  ตัวอย่าง: คิว {EXAMPLE_TIME} {hours === 0 ? 'ยกเลิกได้จนถึงเวลาเริ่มคิว' : `ต้องยกเลิกก่อน ${exampleDeadline}`}
                </Typography>
              </Alert>

              <Typography variant="caption" color="text.secondary">
                {enabled
                  ? 'ลูกค้าเห็นเงื่อนไขนี้ในหน้าจองและบนการ์ดยืนยันใน LINE · ร้านยกเลิกให้จากหลังบ้าน เลือกได้ว่าจะคืนหรือไม่คืน · ดูและปรับเครดิตรายคนได้ที่หน้าลูกค้า'
                  : 'ปิดอยู่: ยกเลิกคิวทำงานแบบเดิม (แพ็กเกจคืนนาทีทุกครั้ง คิวที่จ่ายเงินร้านจัดการคืนเงินเอง)'}
              </Typography>
            </>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}
