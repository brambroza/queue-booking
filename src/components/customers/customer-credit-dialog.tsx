'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useToast } from '@/components/ui/toast';

type LedgerLine = {
  id: string;
  kind: string;
  amount: number;
  balance_after: number;
  note: string | null;
  queue: string | null;
  created_at: string;
};

const KIND_LABEL: Record<string, string> = {
  grant: 'ยกเลิกคิว ได้เครดิต',
  redeem: 'ใช้จองคิว',
  reverse: 'กู้คิวกลับ หักเครดิตคืน',
  adjust: 'ร้านปรับ',
};

/** "9 ธ.ค. 13:10" in Bangkok time. */
function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function baht(value: number): string {
  return value.toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

/**
 * Store credit of one customer: balance, ledger and a staff correction form
 * (`/api/customer-credits`). Credit comes from queues cancelled in time under
 * the shop's cancellation policy and is spent in LIFF on the next booking.
 *
 * @param props.customer - Customer to show; null keeps the dialog closed.
 * @param props.onClose - Called when the dialog is dismissed.
 */
export function CustomerCreditDialog({ customer, onClose }: { customer: { id: string; name: string } | null; onClose: () => void }) {
  const { push } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(true);
  const [balance, setBalance] = useState(0);
  const [ledger, setLedger] = useState<LedgerLine[]>([]);
  const [direction, setDirection] = useState<'add' | 'subtract'>('add');
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const customerId = customer?.id ?? null;

  const load = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/customer-credits?customer_id=${encodeURIComponent(customerId)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setError(json.error ?? 'โหลดเครดิตไม่สำเร็จ');
      setReady(json.data?.ready !== false);
      setBalance(Number(json.data?.balance ?? 0));
      setLedger((json.data?.ledger ?? []) as LedgerLine[]);
    } catch {
      setError('โหลดเครดิตไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    if (!customerId) return;
    setAmountText('');
    setNote('');
    setDirection('add');
    void load();
  }, [customerId, load]);

  const amount = Number(amountText);
  const amountValid = /^\d{1,6}(\.\d{1,2})?$/.test(amountText.trim()) && amount > 0;
  const overdraw = direction === 'subtract' && amountValid && amount > balance;
  const canSave = amountValid && !overdraw && note.trim().length > 0 && !saving;

  /** Post the correction; the dialog stays open and reloads the ledger. */
  async function onAdjust() {
    if (!customerId || !canSave) return;
    setSaving(true);
    try {
      const res = await fetch('/api/customer-credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customerId, amount: direction === 'add' ? amount : -amount, note: note.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return push(json.error ?? 'ปรับเครดิตไม่สำเร็จ', 'error');
      push(direction === 'add' ? `เพิ่มเครดิต ${baht(amount)} บาทแล้ว` : `ลดเครดิต ${baht(amount)} บาทแล้ว`);
      setAmountText('');
      setNote('');
      await load();
    } catch {
      push('ปรับเครดิตไม่สำเร็จ กรุณาลองใหม่', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(customer)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>เครดิตของ {customer?.name ?? ''}</DialogTitle>
      <DialogContent dividers>
        {loading ? (
          <Stack sx={{ alignItems: 'center', py: 4 }}><CircularProgress size={28} /></Stack>
        ) : error ? (
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>ลองใหม่</Button>}>{error}</Alert>
        ) : !ready ? (
          <Alert severity="info">ระบบเครดิตยังไม่พร้อม (รอเปิดใช้ฐานข้อมูล)</Alert>
        ) : (
          <Stack spacing={2}>
            <div>
              <Typography variant="caption" color="text.secondary">เครดิตคงเหลือ</Typography>
              <Typography variant="h4" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{baht(balance)} บาท</Typography>
              <Typography variant="caption" color="text.secondary">ลูกค้าใช้เครดิตนี้จ่ายตอนจองคิวใน LINE ได้ แลกเป็นเงินสดไม่ได้</Typography>
            </div>

            <Divider />
            <Typography variant="subtitle2">ปรับเครดิต</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
              <ToggleButtonGroup size="small" exclusive value={direction} onChange={(_, v) => v && setDirection(v)}>
                <ToggleButton value="add">เพิ่ม</ToggleButton>
                <ToggleButton value="subtract">ลด</ToggleButton>
              </ToggleButtonGroup>
              <TextField
                id="credit-adjust-amount"
                size="small"
                label="จำนวน (บาท)"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))}
                error={overdraw}
                helperText={overdraw ? `ลดได้ไม่เกิน ${baht(balance)} บาท` : undefined}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                sx={{ width: { sm: 150 } }}
              />
              <TextField
                id="credit-adjust-note"
                size="small"
                label="เหตุผล"
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 200))}
                placeholder="เช่น ชดเชยสนามไม่พร้อม"
                sx={{ flex: 1 }}
              />
              <Button variant="contained" disabled={!canSave} onClick={() => void onAdjust()}>
                {saving ? 'กำลังบันทึก…' : direction === 'add' ? 'เพิ่มเครดิต' : 'ลดเครดิต'}
              </Button>
            </Stack>

            <Divider />
            <Typography variant="subtitle2">ประวัติ (ล่าสุด 50 รายการ)</Typography>
            {ledger.length === 0 ? (
              <Typography variant="body2" color="text.secondary">ยังไม่มีรายการเครดิต</Typography>
            ) : (
              <Stack divider={<Divider flexItem />}>
                {ledger.map((line) => (
                  <Stack key={line.id} direction="row" spacing={1.5} sx={{ py: 1, alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <div>
                      <Typography variant="body2">
                        {KIND_LABEL[line.kind] ?? line.kind}
                        {line.queue ? ` · คิว ${line.queue}` : ''}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatWhen(line.created_at)}
                        {line.kind === 'adjust' && line.note ? ` · ${line.note}` : ''}
                      </Typography>
                    </div>
                    <Stack sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: line.amount >= 0 ? 'success.main' : 'text.primary' }}>
                        {line.amount >= 0 ? '+' : '−'}{baht(Math.abs(line.amount))}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        คงเหลือ {baht(line.balance_after)}
                      </Typography>
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>ปิด</Button>
      </DialogActions>
    </Dialog>
  );
}
