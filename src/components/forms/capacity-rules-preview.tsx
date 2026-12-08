'use client';

import { useMemo, useState } from 'react';
import { Alert, Box, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from '@mui/material';
import type { SelectChangeEvent } from '@mui/material/Select';
import { CAPACITY_RULE_WEEKDAYS } from '@/lib/booking/capacity-rules';
import { findRuleWindow, previewRounds, timeToMinutes, type PreviewHours, type RuleWindow } from '@/lib/booking/rules-only';

/** One `working_hours` row as `/api/working-hours` returns it. */
export type PreviewWorkingHour = PreviewHours & {
  branch_id: string | null;
  weekday: number;
  active?: boolean | null;
};

type Props = {
  /** Rules in the editor, saved or not. */
  rules: RuleWindow[];
  /** Switch "รับจองเฉพาะช่วงเวลาที่กำหนด" as shown in the editor. */
  rulesOnly: boolean;
  branches: Array<{ id: string; branch_name: string }>;
  workingHours: PreviewWorkingHour[];
  /** Length of one round of the service; null = the working-hours interval. */
  durationMinutes: number | null;
  /** `services.capacity_per_slot`, used where no rule covers a round. */
  defaultCapacity: number;
};

/**
 * "รอบที่ลูกค้าเห็น" — the rounds of one branch on one weekday as LIFF will
 * offer them with the rules and the switch currently in the editor.
 *
 * A preview only: rounds are generated with the same rule as the slot SQL, but
 * holidays, the booking window and how full a round is are not shown.
 */
export function CapacityRulesPreview({ rules, rulesOnly, branches, workingHours, durationMinutes, defaultCapacity }: Props) {
  const [branchId, setBranchId] = useState('');
  const [weekday, setWeekday] = useState(() => new Date().getDay());
  const activeBranchId = branchId || branches[0]?.id || '';

  const view = useMemo(() => {
    const rows = workingHours.filter((h) => h.active !== false && h.weekday === weekday);
    const hours = rows.find((h) => h.branch_id === activeBranchId) ?? rows.find((h) => h.branch_id === null) ?? null;
    if (!hours) return null;
    // The switch does nothing until at least one rule exists.
    const inForce = rulesOnly && rules.length > 0;
    const cells = previewRounds(hours, durationMinutes).map((time) => {
      const rule = findRuleWindow(rules, activeBranchId, weekday, time);
      return { time, open: !inForce || rule !== null, seats: rule?.capacity ?? defaultCapacity };
    });
    let close = timeToMinutes(hours.close_time);
    if (close === 0 && timeToMinutes(hours.open_time) > 0) close = 24 * 60;
    const pastClose = rules.filter(
      (r) =>
        (r.branch_id === null || r.branch_id === activeBranchId) &&
        (r.weekday === null || r.weekday === weekday) &&
        timeToMinutes(r.time_to) > close,
    );
    return { cells, pastClose, closeLabel: hours.close_time.slice(0, 5), inForce };
  }, [workingHours, weekday, activeBranchId, rules, rulesOnly, durationMinutes, defaultCapacity]);

  const openCount = view ? view.cells.filter((c) => c.open).length : 0;

  return (
    <Stack spacing={1.25} sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>รอบที่ลูกค้าเห็น</Typography>
        {branches.length > 1 ? (
          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel>สาขา</InputLabel>
            <Select value={activeBranchId} label="สาขา" onChange={(e: SelectChangeEvent) => setBranchId(String(e.target.value))}>
              {branches.map((b) => <MenuItem key={b.id} value={b.id}>{b.branch_name}</MenuItem>)}
            </Select>
          </FormControl>
        ) : null}
        <FormControl size="small" sx={{ minWidth: 96 }}>
          <InputLabel>วัน</InputLabel>
          <Select value={String(weekday)} label="วัน" onChange={(e: SelectChangeEvent) => setWeekday(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <MenuItem key={d} value={String(d)}>{CAPACITY_RULE_WEEKDAYS[d]}</MenuItem>)}
          </Select>
        </FormControl>
      </Stack>

      {!view ? (
        <Typography variant="body2" color="text.secondary">สาขานี้ไม่มีเวลาทำการในวันที่เลือก ลูกค้าจองวันนี้ไม่ได้</Typography>
      ) : view.cells.length === 0 ? (
        <Typography variant="body2" color="text.secondary">เวลาทำการสั้นกว่าหนึ่งรอบของบริการ จึงไม่มีรอบให้จอง</Typography>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary">
            {view.inForce
              ? `เปิด ${openCount} รอบ · ไม่เปิดรับ ${view.cells.length - openCount} รอบ`
              : `เปิดทั้ง ${view.cells.length} รอบ`}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(4, minmax(0, 1fr))', sm: 'repeat(6, minmax(0, 1fr))' }, gap: 0.75 }}>
            {view.cells.map((c) => (
              <Box
                key={c.time}
                sx={{
                  border: 1,
                  borderStyle: c.open ? 'solid' : 'dashed',
                  borderColor: c.open ? 'primary.main' : 'divider',
                  bgcolor: c.open ? 'action.hover' : 'transparent',
                  color: c.open ? 'text.primary' : 'text.secondary',
                  borderRadius: 1,
                  py: 0.5,
                  textAlign: 'center',
                  lineHeight: 1.25,
                }}
              >
                <Typography component="div" variant="body2" sx={{ fontWeight: c.open ? 600 : 400, textDecoration: c.open ? 'none' : 'line-through', fontVariantNumeric: 'tabular-nums' }}>
                  {c.time}
                </Typography>
                <Typography component="div" variant="caption">{c.open ? `รับ ${c.seats}` : 'ไม่เปิดรับ'}</Typography>
              </Box>
            ))}
          </Box>
        </>
      )}

      {rulesOnly && rules.length === 0 ? (
        <Alert severity="info">ยังไม่มีช่วงเวลา สวิตช์นี้จึงยังไม่มีผล ลูกค้าจองได้ทุกรอบ เพิ่มช่วงเวลาอย่างน้อย 1 ช่วง</Alert>
      ) : null}
      {view
        ? view.pastClose.map((r) => (
            <Alert severity="warning" key={`${r.branch_id}-${r.weekday}-${r.time_from}`}>
              ช่วง {r.time_from.slice(0, 5)}–{r.time_to.slice(0, 5)} เลยเวลาปิด {view.closeLabel} รอบที่จบหลังเวลาปิดไม่มีให้จอง ถ้าต้องการ ให้เลื่อนเวลาปิดที่เมนูเวลาทำการ
            </Alert>
          ))
        : null}
      <Typography variant="caption" color="text.secondary">
        ตัวอย่างจากเวลาทำการและช่วงเวลาด้านบน ไม่รวมวันหยุดและคิวที่เต็มแล้ว
      </Typography>
    </Stack>
  );
}
