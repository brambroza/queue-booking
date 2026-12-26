# CLAUDE.md — LINE Queue Booking SaaS (Queue)

## Project Overview

ระบบจองคิวแบบ SaaS สำหรับร้านค้า SME ไทย (multi-tenant)
ลูกค้าจองผ่าน LINE LIFF / LINE Chatbot — เจ้าของร้านจัดการผ่าน Portal

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 App Router + TypeScript |
| UI | Tailwind CSS (public) + MUI v7 (portal) |
| Auth | Supabase Auth |
| Database | Supabase PostgreSQL + RLS |
| Deployment | Vercel |
| Integration | LINE LIFF, LINE Webhook, SMTP (Nodemailer) |

---

## Critical Files — อ่านก่อนทำงานทุกครั้ง

| ไฟล์ | หน้าที่ |
|---|---|
| `src/lib/auth/context.ts` | RBAC guard — ใช้ `requireAuthContext({ roles: [...] })` ทุก API route |
| `src/lib/supabase/server.ts` | Supabase server client (ใช้ใน Server Component/Route) |
| `src/lib/supabase/admin.ts` | Service-role client — ใช้เฉพาะเมื่อ bypass RLS จำเป็น |
| `src/types/db.ts` | AppRole, BookingStatus, ApiResponse |
| `middleware.ts` | Redirect `/portal/*` ถ้าไม่ได้ login |
| `supabase/rls.sql` | RLS policy หลัก |
| `supabase/migrations/` | Schema migrations ทั้งหมด |

---

## Roles

```
super_admin → shop_owner → branch_manager → staff → customer
```

RBAC ทำผ่าน `requireAuthContext({ roles: ['shop_owner', 'branch_manager'] })` ใน route handler

---

## Tenant Scope (Multi-tenant Rules)

**ทุก query ที่ดึงข้อมูลร้าน ต้องมี `company_id` หรือ `shop_id`**

```ts
// ถูก
.eq('company_id', profile.company_id)
.eq('shop_id', profile.shop_id)

// ผิด — cross-tenant data leak
.select('*').eq('id', someId)
```

---

## Project Structure

```
src/
├── app/
│   ├── api/                    # API Routes (route.ts)
│   │   ├── public/shop/[shopKey]/  # Public LIFF endpoints
│   │   ├── admin/              # super_admin only
│   │   └── line/webhook/[shopKey]/ # LINE Webhook
│   ├── portal/                 # Backoffice (shop owner/staff)
│   ├── liff/[shopKey]/         # LIFF booking (mobile-first)
│   ├── display/[shopKey]/      # Queue signage (TV display)
│   └── (public pages)/         # Landing, pricing, blog, use-cases
├── components/
│   ├── forms/                  # CRUD form components (*-crud.tsx)
│   ├── layout/                 # portal-frame, portal-nav, topbar
│   ├── bookings/               # Queue board, calendar, display client
│   ├── demo/                   # Demo sandbox components
│   └── public/                 # Landing page sections
├── lib/
│   ├── auth/                   # requireAuthContext, session, schemas
│   ├── supabase/               # client, server, admin
│   ├── booking/                # queue-number, slot schemas
│   ├── line/                   # webhook client, messages, signature
│   ├── notifications/          # createNotification helpers
│   ├── i18n/                   # i18n client/server/provider
│   └── demo/                   # sandbox helpers
├── types/
│   └── db.ts                   # AppRole, BookingStatus, ApiResponse
└── services/
```

---

## API Routes

### Portal (ต้องมี auth context)
| Route | Resource |
|---|---|
| `/api/bookings` | Booking CRUD + status update; POST `counter_payment: { method, amount }` = queue created paid, no payment card, confirm + receipt in one push (response `id`, `counter_payment_recorded`, `receipt_sent`) |
| `/api/branches` | Branch CRUD |
| `/api/services` | Service CRUD |
| `/api/staff` | Staff management: invite by email (`redirectTo` = `/auth/accept-invite`, refuses accounts of another shop 409, branch required, rate limit `staffInvite`); delete / `active:false` revoke the staff grants and detach `users_profile` (`src/lib/staff/`) |
| `/api/staff/resend-invite` | Email a staff member a new password link (invite if unconfirmed, else reset) |
| `/api/customers` | Customer CRUD; GET `?q=` searches name / nickname / memo name (ชื่อจำ) / phone / note; PATCH `{ id, memo_name }` alone = memo-only update (works for LINE-only customers without a phone, audit-logged) |
| `/api/services/[id]/price-rules` | Time-range prices + consecutive discount of one service: GET `{ rules, discount, plan_allowed, ready }` (staff may read), PUT replace-all (shop_owner/branch_manager, Professional+ = 402 `feature_locked`; clearing always allowed), invalidates `meta:` cache |
| `/api/packages` | Prepaid hour package templates (`credit_packages`): GET (staff may read), POST/PATCH/DELETE `?id=` (Professional+ except switching off) |
| `/api/customer-packages` | Packages sold to customers: GET list `?status=&q=` / `?id=` detail + ledger + slips (signed URLs); POST sell at counter (activates at once); PATCH `approve\|reject\|adjust\|cancel` |
| `/api/customer-credits` | Store credit of one customer (cancellation policy): GET `?customer_id=` balance + last 50 ledger lines (staff may read); POST `{ customer_id, amount, note }` staff correction +/- baht (shop_owner / branch_manager, audit-logged `customer_credit_adjusted`) |
| `/api/bookings/counter-payment` | POST `{ booking_id, method: cash\|counter_transfer\|counter_other, amount }` → staff received the money for an existing queue: marks it paid + LINE receipt (all staff roles). 409 `code` = `already_paid \| slip_in_review \| package \| cancelled \| paid_by_other_queue` |
| `/api/bookings/counter-payment/slip` | POST multipart `booking_id`, `file` → staff attach the transfer slip of a counter payment (evidence only, stored `approved`, max 3 per booking) |
| `/api/bookings/receipt-resend` | POST `{ booking_id }` → send the LINE receipt of a paid queue again (same number / amount, payment untouched; rate limit `receiptResend` 3 per 10 min per booking; 409 `not_paid \| no_amount \| no_line`, 502 `push_failed`) |
| `/api/line-users` | GET `?q=&limit=` (≤50, default 30) → light LINE-user search for staff pickers: LINE display name + customer name / nickname / memo name / phone; no `q` = most recently active |
| `/api/bookings/cancel-preview` | GET `?id=` → what a staff cancel would give back (`choice`, `kind`, `credit_amount`, `minutes`); `choice:false` = no dialog (no policy / nothing paid) |
| `/api/resources` | Resource management |
| `/api/working-hours` | Shop working hours |
| `/api/holidays` | Holiday blocks |
| `/api/calendar` | Booking timeline (grouped by date) |
| `/api/dashboard` | 14-day trend + status distribution |
| `/api/reports` | Range report (`preset=today|tomorrow|next7|week|month|last7|last30|custom`, max 92 days): KPI, by_day/by_hour/by_status, services/branches/staff, booking list (cap 1,000) · `mode=csv&group=day|staff|bookings` |
| `/api/automation` | Customer automations: GET settings + this month's cap usage, ROI (`automation_sends` converted) and win-back preview (also creates a `quota_80` upgrade lead once/month when a Starter shop passes 80% of its booking quota); PATCH settings (win-back ON needs Professional+, 402) |
| `/api/cron/customer-automations` | pg_cron (`Bearer CRON_SECRET`): `?job=followup` every 5 min, `?job=winback` daily 10:00 Bangkok |
| `/api/notifications` | Notification center |
| `/api/owner-line` | Owner LINE for shop alerts: GET status, POST `create_code` (one-time `OWNER-XXXXXXXX`, 15 min, hash only stored; owner sends it to the shop OA, webhook links the sender) / `test` (push), DELETE unlink. Rate limit `ownerLine` |
| `/api/platform-line-links` | LINE accounts linked to this shop on the platform OA (QueueBooking): GET list + `link_limit` (shop_owner / branch_manager), POST `create_code` (one-time `OWNER-XXXXXXXX`, 409 `link_limit` at 5 people) / `test` with `link_id`, DELETE `link_id`. Tenant-scoped, rate limit `ownerLine`, audit-logged |
| `/api/chat-inbox` | LINE chat inbox + push reply |
| `/api/price-card` | Price card of the shop bot: GET `{ enabled, ready, empty, model, shop_name, auto_reply_enabled, price_button, rich_menu_published }` (staff may read, not cached); PATCH `{ enabled }` (shop_owner / branch_manager, 503 `price_card_not_ready` before the migration, audit-logged `price_card_reply_changed`, clears `price-card:` cache) |
| `/api/line-settings` | LINE OA configuration (incl. `auto_reply_enabled`, `fallback_reply_enabled`, `check_queue_reply_enabled`) |
| `/api/customer-guide` | Data for the customer how-to image on `/portal/line-settings`: OA `basic_id` + add-friend URL (LINE `/v2/bot/info` with the shop token), saved rich menu config (or business template) + `is_saved` / `is_published`, first 3 active services, example `slot_times` from working hours, first `branch_name`, `logo_url` (https only) |
| `/api/settings` | Shop settings |
| `/api/shop-display-settings` | Customer-facing flags on `shops`: `show_service_duration`, `one_booking_per_day`, `multi_slot_enabled`, `require_resource_choice`, `show_resource_capacity`, `liff_show_packages`, `liff_show_multi_pick_hint`, `liff_show_price_bands`, `liff_show_consecutive_discount` (GET all, staff may read; PATCH keys optional, invalidates `meta:`) |
| `/api/fnb-settings` | F&B ordering switch (`shops.fnb_enabled`); turning ON needs Professional+ (`assertFnbPlan`, 402 `feature_locked`), OFF always allowed |
| `/api/fnb-menu` | F&B menu CRUD (writes plan-gated; "sold out" toggle `is_available` allowed on any plan) |
| `/api/fnb-orders` | Staff order board: GET open/all, PATCH status new→preparing→served/cancelled + LINE push to customer |
| `/api/fnb-requests` | Staff board for customer "call staff" / "check bill" requests: GET open+acknowledged, PATCH status open→acknowledged→closed (acknowledge pushes LINE to the customer) |
| `/api/shop-profile` | Shop profile |
| `/api/shop-payment-settings` | Omise + bank transfer settings |
| `/api/shop-payment-settings/deeplink` | Bank deeplink (SCB/KBank) credentials per shop + `/test` connection check |
| `/api/shop-payment-settings/slip-verify` | Slip verification vendor key per shop (GET source `shop\|platform\|none` + `plan_locked`; PATCH `enabled` / `credentials.apiKey`, sealed) + `/test` (vendor quota call, rate-limited `slipVerifyTest`) |
| `/api/cron/slip-recheck` | pg_cron every 5 min (`Bearer CRON_SECRET`): re-runs the bank-side check on pending slips with `next_recheck_at` due, auto-approves when verified |
| `/api/cron/payment-expiry` | pg_cron every 5 min (`Bearer CRON_SECRET`): cancels LIFF orders held `pending_approval` for payment once `payment_expires_at` + 5 min passed unpaid (Omise / deeplink re-checked at the provider first) |
| `/api/payments/webhook` | Omise webhook (shared secret `?key=`) |
| `/api/payments/bank/[provider]/webhook/[shopKey]` | Bank deeplink confirmation (per-shop secret `?key=`, verified by inquiry) |
| `/api/shop-showcase` | Landing-page showcase of this shop: GET consent + fields + review state (staff may read); PATCH `consent`, `show_*`, `area_label`, `quote`, `submit` (shop_owner) — writes via service role, rules in `applyOwnerPatch` |
| `/api/me-profile` | Current user profile |
| `/api/available-slots` | Slot availability check |
| `/api/service-templates` | Service templates |
| `/api/demo-sandbox` | Demo mode management |
| `/api/i18n/*` | i18n translations management |
| `/api/rich-menu` | Rich menu builder state (GET) + save `business_type` / `rich_menu_config` (PATCH) |
| `/api/rich-menu/image` | Upload rendered rich menu PNG/JPEG (2500×1686 / 2500×843, ≤1 MB) → `shop-assets` bucket |
| `/api/rich-menu/publish` | POST = create rich menu on LINE + upload image + set default; DELETE = unpublish |
| `/api/shop-assets/image` | Upload one photo (`kind=resources\|services\|branches`, ≤5 MB, JPEG/PNG/WebP sniffed, re-encoded to JPEG ≤1600px, EXIF stripped) → public `shop-assets` bucket, returns `{ url }` only — no DB write |
| `/api/signage-sheet` | Add-on "จอคิวจาก Google Sheet": GET add-on state + sources + service account email (staff may read); PATCH `{ branch_id, sheet_url, sheet_name, enabled }` (shop_owner; enabling needs the add-on, 402 `addon_required`); POST `{ action: 'test' }` reads the sheet uncached and returns today's count, skipped rows, 10-row preview (rate limit `sheetSignageTest`) |

### Public (ไม่ต้องมี auth)
| Route | Resource |
|---|---|
| `/api/public/shop/[shopKey]/meta` | Shop metadata for LIFF |
| `/api/public/shop/[shopKey]/slots` | Slot list incl. full + past slots (`get_slot_availability`: `capacity`, `booked_count`, `remaining_capacity`; server adds `is_past` via `isSlotPast` in `src/lib/booking/slot-time.ts`, Bangkok clock; `meta.open_slots`, `meta.today`) — LIFF greys full as "เต็ม N/N", past as "ผ่านแล้ว"; `/book` refuses past slots 400 `code: slot_past`; chatbot + portal `/api/available-slots` still use `get_available_slots` (open only, no past check) |
| `/api/public/shop/[shopKey]/book` | Create booking (LIFF); price from `quoteOrder`, `customer_package_id` pays with a prepaid package (409 `package_*`) |
| `/api/public/shop/[shopKey]/packages` | POST `{ id_token }` → caller's packages + online catalog + payee (`enabled:false` below Professional unless the caller already owns one) |
| `/api/public/shop/[shopKey]/packages/buy` | POST `{ package_id }` → `pending_payment` customer package (price from DB) + PromptPay QR URL; reuses an open purchase, max 2 open |
| `/api/public/shop/[shopKey]/packages/qr` | GET `?id=&t=` PNG PromptPay QR of a pending purchase (HMAC `pkg:<id>`) |
| `/api/public/shop/[shopKey]/packages/slip` | POST multipart slip → `awaiting_verification` + staff notification `package_slip` (no auto-approve) |
| `/api/public/shop/[shopKey]/cancel-booking` | Cancel booking; with the shop's cancellation policy a late cancel of a paid / package queue answers 409 `code: cancel_late` until re-sent with `accept_forfeit: true`; response `cancel` = `{ outcome, credit_granted, credit_pending, minutes_refunded }` |
| `/api/public/shop/[shopKey]/acknowledge-booking` | Customer acknowledges a shop-initiated change (mirror of the LINE `ack_change` postback) |
| `/api/public/shop/[shopKey]/check-in` | Customer "ฉันมาถึงแล้ว" → `checked_in` (booking day only, owner-checked) |
| `/api/public/shop/[shopKey]/payment/status` | Payment state for LIFF panel (heals missed bank webhooks) |
| `/api/public/shop/[shopKey]/payment/slip` | Slip upload |
| `/api/public/shop/[shopKey]/payment/deeplink` | Re-issue bank deeplink for a booking |
| `/api/public/shop/[shopKey]/payment/deeplink-return` | Status for bank-app return page (HMAC `?t=` only) |
| `/api/public/shop/[shopKey]/fnb/menu` | Public menu (`enabled:false` + empty when plan < Professional or switch off) |
| `/api/public/shop/[shopKey]/fnb/order` | LIFF order for an on-site booking (checked_in+, booking day only; prices always from DB) |
| `/api/public/shop/[shopKey]/fnb/my-orders` | Caller's orders for one booking (POST: identity token in body) |
| `/api/public/shop/[shopKey]/fnb/request` | LIFF "เรียกพนักงาน" / "ขอเช็คบิล" (one open request per booking+type, unique index; bill stores an estimate snapshot) |
| `/api/public/shop/[shopKey]/fnb/bill` | Read-only bill estimate for the caller's own booking (bay fee unless paid online + non-cancelled food) |
| `/api/public/shop/[shopKey]/display` | Queue display data |
| `/api/public/time` | Server clock (`{ now }`, no DB) for the LIFF release countdown |
| `/api/public/shop/[shopKey]/me` | LIFF user profile |
| `/api/public/shop/[shopKey]/member-context` | Member context |
| `/api/line/webhook/[shopKey]` | LINE Webhook handler |
| `/api/line/webhook/platform` | Webhook of the platform OA (QueueBooking), signed with env `LINE_CHANNEL_SECRET`: links shop owners by `OWNER-XXXXXXXX` code (`linkPlatformLineFromCode`, always on) and runs the self-answer bot (`handlePlatformBotEvent`, off with `PLATFORM_BOT_ENABLED=false`). Always 200 after a valid signature |

### Admin (`super_admin` only)
| Route | Resource |
|---|---|
| `/api/admin/shop-subscriptions` | Manage shop plans; GET also returns `setup` (5-step progress per shop, `src/lib/onboarding/status.ts`, same rules as the dashboard checklist) and `email_log` (last onboarding email per shop) |
| `/api/admin/shop-subscriptions/send-email` | Send an onboarding email to the shop owner: `kind=setup_guide` (LINE OA setup nudge + PDF `public/docs/line-setup-guide.pdf`, source `docs/guides/line-setup-guide.html`) or `kind=go_live` (needs 5/5 steps; closes demo mode via `disableDemoMode` then sends). 409 `line_already_connected` / `recently_sent` need `force`; every send is audit-logged `onboarding_email_sent` |
| `/api/admin/shop-line` | Owner LINE on the platform OA per shop: GET status of all shops + platform OA (`webhook_url`, `basic_id`, configured), POST `{ shop_id, action: create_code\|test }`, DELETE `{ shop_id }` unlink; audit-logged. UI on `/portal/shop-subscriptions` (column "LINE เจ้าของ" + drawer panel) |
| `/api/admin/platform-oa/handoffs` · `/stats` · `/rich-menu` | Platform OA bot: people waiting for a human (GET, PATCH back to bot), 7 / 30-day intent counts, rich menu of the platform OA (GET state, POST publish `public/images/platform-oa/rich-menu.png`, DELETE unpublish). UI `PlatformOaBotCard` on `/portal/shop-subscriptions` |
| `/api/admin/shop-subscriptions/quota-email` | Preview / send one quota email for a shop (`threshold` 80\|90\|100, `audience` owner\|team, `recipient` me\|owner\|team; numbers set to the threshold of the real limit; `me` = admin's login email with `[ทดสอบ]` subject). Rate limit `quotaEmailTest`, audit-logged. UI `QuotaEmailPanel` in the shop-subscriptions drawer |
| `/api/admin/active-shop` | Acting shop for super_admin (GET list + current, POST select, DELETE clear) — stored in httpOnly cookie `portal_admin_shop_id`, applied by `requireAuthContext` |
| `/api/admin/shop-showcase` | Showcase review queue (GET, with real-booking count + LINE flag) and `approve\|reject\|unpublish\|feature\|unfeature` (PATCH, reason required for reject/unpublish, notifies the shop, audit-logged) |
| `/api/admin/shop-addons` | Paid add-ons per shop (GET `?shop_id=`, PATCH `{ shop_id, addon_key, active, expires_on, note }`, audit-logged). Only writer of `shop_addons`. UI `ShopAddonsPanel` in the shop-subscriptions drawer |
| `/api/shop-subscription/current` | Current plan status |

---

## Coding Conventions

### API Route Pattern
```ts
// src/app/api/<resource>/route.ts
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { z } from 'zod';

const BodySchema = z.object({ ... });

export async function POST(req: Request) {
  try {
    const { supabase, profile, roles } = await requireAuthContext({
      roles: ['shop_owner', 'branch_manager'],
    });
    const body = BodySchema.parse(await req.json());
    // query with tenant scope
    const { data, error } = await supabase
      .from('table')
      .insert({ ...body, company_id: profile.company_id, shop_id: profile.shop_id });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ data });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: getErrorStatus(e) });
  }
}
```

### Server Component Pattern
```tsx
// src/app/portal/<page>/page.tsx
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';

export default async function Page() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  // ...
}
```

### Client Component Pattern
```tsx
'use client';
// ใช้เฉพาะที่จำเป็น — useState, useEffect, event handler
```

### Confirm Dialog (portal)
ห้ามใช้ `window.confirm` / modal เขียนเองใน portal — ใช้ `useConfirm()` จาก `src/components/ui/confirm-dialog.tsx` (mount `ConfirmProvider` ไว้ใน `app/layout.tsx` แล้ว)
```ts
const confirm = useConfirm();
const ok = await confirm({
  tone: 'error',                 // error | warning | primary | info (default warning)
  title: 'ลบลูกค้านี้?',          // คำถามสั้น มีกรรม
  description: 'ประวัติการจองยังอยู่ แต่ลูกค้าจะหายจากรายชื่อ', // บอกผลที่ตามมา
  context: { primary: row.full_name, secondary: row.phone }, // ทำกับอะไร
  confirmLabel: 'ลบลูกค้า',      // กริยา+กรรม ห้าม "ตกลง/ยืนยัน/OK"
  cancelLabel: 'ไม่ยกเลิก',      // ใส่เมื่อการกระทำเองคือ "ยกเลิก"
  acknowledge: '...',            // optional checkbox ต้องติ๊กก่อน (งานย้อนกลับไม่ได้)
  onConfirm: () => api(),        // optional: dialog ถือ loading เอง, throw = toast + เปิดค้าง
});
```
`ActionIconButton` / `ActionIconGroup` รับ prop `confirm: ConfirmRequest` (prop เดิม `confirmBeforeClick/confirmTitle/confirmMessage` ยังใช้ได้ แต่ deprecated)
ฝั่ง LIFF (`src/components/line/`) เป็น Tailwind ไม่มี MUI provider — ยังใช้ `window.confirm` อยู่ ตั้งใจไว้ ทำแยก

### Import Alias
```ts
import { xxx } from '@/lib/...';      // ถูก
import { xxx } from '../../lib/...';  // ผิด
```

### Database Migration
```sql
-- supabase/migrations/YYYYMMDDNNNN_description.sql
-- ใช้ IF NOT EXISTS / IF EXISTS ทุกครั้ง
-- ห้ามแก้ไฟล์ migration เก่า
```

---

## Security Rules

- ทุก API route ต้องผ่าน `requireAuthContext` (ยกเว้น `/api/public/*` และ `/api/line/webhook/*`)
- ห้าม leak error detail ใน response body (public route: ข้อความไทยทั่วไป + `console.error` ฝั่ง server)
- ต้อง verify LINE signature ใน webhook (`src/lib/line/signature.ts`, constant-time) ด้วย secret **ของร้าน** เท่านั้น — ไม่ fallback env (ยกเว้น `/api/line/webhook/platform` ซึ่งเป็น OA กลางเอง ใช้ env secret)
- ห้าม query ข้าม tenant (`company_id`/`shop_id` บังคับ)
- ต้อง validate Zod schema ก่อน process ทุก route
- **ตัวตนลูกค้า LIFF** = `resolveLiffCaller` (`src/lib/line/liff-identity.ts`) ตรวจ LIFF ID token กับ LINE แล้วใช้ `sub` — ห้ามเชื่อ `line_user_id` ใน body ตรง ๆ. client ส่ง `id_token` (`liff.getIDToken()`) ทุก call. prod บังคับเสมอ (`LIFF_ID_TOKEN_REQUIRED=false` = ทางหนีชั่วคราวเท่านั้น)
- route public ใหม่ต้องมี `hitRateLimit` (`src/lib/security/rate-limit.ts`, ตาราง `rate_limits`)
- ข้อความค้นหาที่ใส่ใน `.or()` / `.ilike()` ต้องผ่าน `escapePostgrestSearch` / `escapeLike` (`src/lib/utils/postgrest.ts`)
- secret ไม่ส่งกลับ client เต็ม ๆ (mask 4 ตัวท้าย); Omise key เก็บแบบ sealed (`sealOmiseSecretKey`)
- ลิงก์ชำระเงิน public ต้องมี HMAC `t` (`signBookingToken`); prod ไม่มี `PAYMENT_LINK_SECRET` = 404 ทุกลิงก์; Omise webhook prod ต้องมี `OMISE_WEBHOOK_SECRET`
- `users_profile.shop_id/company_id` และ `user_roles` เขียนได้เฉพาะ service role (migration `202610020002`); `requireAuthContext` ไม่ให้ role จาก `users_profile.shop_id` อีกแล้ว
- **สมัครร้าน (`/api/auth/register`) กัน bot** (2026-10-28) ลำดับ: Zod (มือถือ `0[689]` 10 หลัก) → rate limit IP 5/ชม. + `registerEmail` 3/วัน (`normalizeEmailForDedup` รวม gmail จุด/`+tag`) → honeypot `company_website` + `form_token` (`src/lib/security/form-token.ts`, HMAC เวลาเปิดหน้า, <3 วิ = bot, >2 ชม. = 400 `form_expired`) → Turnstile (`src/lib/security/turnstile.ts`, action `register`, ไม่มี secret ใน dev = ข้าม, prod/Cloudflare ล่ม = 503) → `scoreSignup` (`src/lib/auth/signup-risk.ts`) ≥3 = block. Bot ที่โดนจับได้ **ตอบ success หลอก** ไม่เขียน DB (log `[register] blocked as bot:`), score 1–2 ผ่านแต่ติด "Bot risk" ในอีเมลแจ้ง admin. ยังไม่ทำ: สร้างร้านหลังยืนยันอีเมล, ลบร้าน bot เก่าอัตโนมัติ
- CSV export ต้องกัน formula injection (`csvEscape` ใน `/api/reports`); HTML email ต้อง `escapeHtml`

---

## Demo Mode

- Shop มี `demo_mode_enabled = true` เมื่ออยู่ใน demo sandbox
- Demo data tagged ด้วย `is_demo = true`
- Demo banner แสดงทุก `/portal/*` เมื่อ `demo_mode_enabled`
- `convert_to_real` action จะ disable demo mode และ archive demo bookings

---

## Notification System

ใช้ `safeCreateNotification(...)` สำหรับ side-effect — ไม่ break core flow ถ้า fail

```ts
import { safeCreateNotification } from '@/lib/notifications/createNotification';
await safeCreateNotification({ shopId, type: 'booking_created', ... });
```

`safeCreateNotification` = notification center ของ **staff** เท่านั้น ไม่ถึงลูกค้า

**ลิงก์ในปุ่ม Flex / quick reply ที่ส่งหาลูกค้า** ต้องสร้างผ่าน `resolveCustomerLiffUrl` (`src/lib/line/liff-url.ts`) → `https://liff.line.me/{id}?shop_key=…&tab=account|booking` (ลำดับ ID: account = `liff_id_login_shop` → `liff_id` → env `LIFF_ID`; booking กลับกัน) — **ห้าม**ใส่ `${APP_URL}/liff/{shopKey}` ตรง ๆ เพราะ LINE เปิดใน in-app browser นอก LIFF context → `liff.isLoggedIn()` false → หน้าขึ้น "กรุณาเปิดหน้านี้ผ่าน LINE LIFF"; ร้านที่ไม่มี LIFF ID เลยจึงค่อย fallback app URL. ปุ่ม "ดูคิวของฉัน" (เรียกคิว/เตือนคิว) และ "ไม่สะดวก / ยกเลิกคิว" ใช้ `tab: 'account'`; "จองคิวใหม่" และบอทตอบ "จองคิว" ใช้ `tab: 'booking'`. Flex จองสำเร็จ ปุ่ม "ดูคิวของฉัน" ยังเป็น `message` "เช็คคิวของฉัน" (บอทตอบข้อความ) ตั้งใจคงไว้

**ลูกค้ายกเลิกคิวเองจาก LINE** — ปุ่ม "ยกเลิกคิว" บน Flex จองสำเร็จ / ร้านยืนยันคิว / เตือนคิว เป็น postback `action=cancel_booking&booking_id=` (`cancelBookingPostbackData` ใน `messages.ts`) **กดครั้งเดียวยกเลิกทันที** ไม่มี confirm → webhook เรียก `cancelBookingByCustomer` (`src/lib/booking/cancel-by-customer.ts`) ตัวเดียวกับ LIFF `/cancel-booking`: guard `CUSTOMER_CANCELLABLE_STATUSES`, ต่อท้าย `bookings.note` (ไม่ทับ), `booking_logs` `cancel_by_customer_liff|line`, แจ้ง staff `booking_cancelled` (high); Google Calendar sync อยู่ที่ caller. ตอบลูกค้าด้วย `bookingSelfCancelledFlex` ("ยกเลิกคิวแล้ว" + "จองคิวใหม่") — **ไม่ใช่** `bookingCancelledFlex` ซึ่งแปลว่าร้านยกเลิก. พิมพ์ "ยกเลิก…" (หรือกดการ์ดเก่าที่ยังเป็น `message`) → บอทตอบ `bookingCancelPromptFlex` โชว์คิวที่ใกล้สุดที่ยกเลิกได้ + ปุ่ม postback เดียว (text path ถูก gate `auto_reply_enabled`, postback ไม่). ไม่มี `bookingId` → builder fallback เป็น `message` เดิม

แจ้ง **ลูกค้า** ทาง LINE เมื่อร้านย้าย / เปลี่ยนคน / ยกเลิกคิว ใช้ `safeNotifyBookingChange` (`src/lib/line/notify-booking-change.ts`) — ไม่ throw, คิวที่ไม่มี LINE ได้ `{ sent: false }`
- `moved` / `reassigned` → Flex มีปุ่ม postback `action=ack_change` → webhook เรียก `acknowledgeBookingChange` (`src/lib/booking/acknowledge-change.ts`) และ stamp `bookings.change_acknowledged_at`
- `reassigned` ส่งเฉพาะ resource ที่เป็นคน (`isPersonResourceType`) — เปลี่ยนโต๊ะ/ห้องไม่แจ้ง
- `cancelled` ไม่ต้อง ack
- Postback events (`ack_change`, `cancel_booking`) ถูก handle **ก่อน** เช็ค `auto_reply_enabled` ใน webhook
- ปิด `auto_reply_enabled` แล้วข้อความ "เช็คคิวของฉัน" ยังตอบได้ถ้าร้านเปิด `check_queue_reply_enabled` (ดูหัวข้อ Check-queue Reply)

แจ้งเตือน **ลูกค้าล่วงหน้าก่อนถึงคิว** (ค่าเริ่มต้นปิด) — ตั้งค่าที่ `/portal/line-settings` (`shops.reminder_enabled`, `shops.reminder_minutes` preset 15/30/60/120/180/1440)
- Scheduler: **Supabase pg_cron + pg_net** ทุก 5 นาที (migration `202609120005`) เรียก `GET /api/cron/booking-reminders` ด้วย `Bearer CRON_SECRET` — Vercel Hobby ยิง cron ได้แค่รายวัน จึงไม่ใช้ `vercel.json`
- ต้องมี Vault secrets `cron_app_url` + `cron_secret` ใน Supabase ก่อน job ถึงจะยิง (function `trigger_booking_reminders` return เงียบถ้าไม่มี)
- Sender: `safeNotifyBookingReminder` (`src/lib/line/notify-booking-reminder.ts`) → Flex `bookingReminderFlex`; stamp `bookings.reminder_sent_at` ส่งครั้งเดียวต่อคิว (stamp ด้วยเมื่อไม่มี LINE user / token; `push_failed` ไม่ stamp ให้รอบหน้าลองใหม่)
- คิวที่สร้างภายในช่วงเวลาเตือน (จองล่วงหน้าน้อยกว่า `reminder_minutes`) ถูก stamp โดยไม่ส่ง — Flex ยืนยันเพิ่งไปแล้ว
- Window helper: `computeReminderWindow` / `isInReminderWindow` (`src/lib/line/booking-reminder.ts`) เทียบ `booking_date`+`start_time` ใน Asia/Bangkok

---

## Two Languages TH / EN — Phases 0–4 (2026-12-21)

Goal: every surface in Thai or English. **Written for all phases**: foundation, customer LIFF, public API, LINE cards + bot, portal + staff API, owner emails, queue display, mobile app. Typecheck and vitest pass (web 1,845 cases, mobile 109); nothing was tried in a browser, a real LINE app, a TV or a phone, and the English wording has not been read by a person
- **One rule** `resolveLang` (`src/lib/i18n/resolve-lang.ts`, pure + vitest): the person's own choice (cookie `app_lang`, 1 year) → device language (tag starting `th` = Thai, **anything else = English**; only the top `Accept-Language` preference counts) → English. Never write a second rule
- **Dynamic surfaces** (`/portal`, `/liff/[shopKey]`, `/login`, `/register`, `/forgot-password`, `/auth/accept-invite`) wrap their layout in `I18nRequestBoundary` (`src/components/i18n/`, Server Component, `getRequestLang` reads cookie + `Accept-Language`) → nested `I18nProvider initialLang`, so the first paint is already right. **Never put it in the root layout or a marketing page**: it reads cookies and would make every static / ISR page dynamic. Public pages stay language-routed (`/` Thai, `/en` English); the root provider starts from the route language and takes the saved choice after hydration
- `I18nProvider` (`src/lib/i18n/provider.tsx`): code texts of both languages are in the bundle, so a switch is instant; database overrides (`/api/i18n/translations`, cached 60 s + CDN, one fetch per language per page load) arrive after. `setLang` = a choice (cookie + legacy localStorage keys, event `app-lang-change` so every provider follows). `applyDeviceLang(tags)` = follow the device unless a choice exists, not stored (for `liff.getAppLanguage()` in Phase 1). `<html lang>` follows the innermost provider. `t(key, fallback?, params?)` fills `{name}` placeholders
- **Texts**: new namespaces = one file in `src/lib/i18n/dictionaries/` with `defineDictionary(ns, th, en)` (English typed by the Thai keys, so a missing text does not compile), listed in `dictionaries/index.ts`. Legacy `fallback.ts` (547 keys each) stays; vitest checks key parity and no Thai left in the English map. Merge order `composeDictionary`: other language → own code → own database (the old order let Thai hide English for every key)
- **Dates / money**: `src/lib/i18n/format.ts` (`formatDate`, `formatTime`, `formatDateTime`, `formatMoney`, `localeTag`; Thai = Buddhist year, English = Gregorian, always Bangkok time). New code uses these; the ~165 existing `th-TH` calls are converted screen by screen with their phase
- **Phase 1 — LIFF**: every customer screen in `src/components/line/` reads `useTranslation('liff' | 'liffFnb' | 'liffPay')` (215 / 76 / 116 keys). In `liff-booking-client.tsx` the translator is `tr` (a local `t` already means a time) and effects read it through `trRef` / `langRef`: never put `tr` in an effect's dependency list (it changes when texts reload and would re-run LIFF init). `LiffShell langSwitch` shows the TH / EN button (real LIFF pages only, off in previews and the sandbox). After `liff.init` the page calls `applyDeviceLang([liff.getAppLanguage(), liff.getLanguage()])`, which also sets the session cookie `app_lang_auto` so API answers and the next render follow the LINE app language
- **Public API** (`/api/public/shop/[shopKey]/*`, except `/display`): `const lang = langFromRequest(req)` (cookie `app_lang` → `app_lang_auto` → `Accept-Language`) then `apiError(lang, key, status, { code?, params?, extra? })` (`src/lib/i18n/api-error.ts`, texts in `dictionaries/api.ts`, key = response `code` by default). Every error keeps `error` and now has a `code`. **CDN-shared 200 answers (`/meta`, `/slots`, `/bookable-days`) are never localized**: `/slots` keeps the Thai `meta.hint` and adds `meta.reason_detail` (`date_past | day_over | all_full | no_rounds`) which LIFF words itself. The mobile app gets English errors on an English phone (it sends `Accept-Language`)
- **Helpers with Thai text** take a trailing `lang: Lang = 'th'` (Thai output unchanged, so chatbot / portal / LINE callers are untouched): `slotFullMessage`, `dailyLimitMessage`, `bookingWindowMessage`, `bookingWindowStartMessage`, `resourceRequiredMessage`, `cancelPolicyNotice({ lang })`, `cancelLateMessage`, `checkInDenialMessage`, `notReleasedMessage`, `formatPackageMinutes`, `usageWindowsLabel`, `orderEntryMessage`, `resourceTypeLabel`, `resourceHistoryBadge`, `tooManyRequests`. Outside React use `serverT(lang, 'ns.key', params)` (`src/lib/i18n/server-text.ts`, code texts only)
- **Customer language is stored**: LIFF (and the mobile app) sends `language` with `/me` → `rememberLineUserLanguage` (`src/lib/line/line-user-language.ts`, after the response, writes only on change) → `line_users.language`. Migration `202612210003_line_user_language.sql` (**run before deploy**; not run = nothing stored, every card stays Thai). `getLineUserLanguage` answers Thai when nothing is stored
- English wording rules (vitest-checked): never "deposit", store credit is never "refund"; no Thai in an English text
- **Phase 2 — LINE cards + bot**: every builder in `messages.ts`, `messages-payment.ts`, `messages-automation.ts` takes `payload.lang` (positional ones a trailing `lang = 'th'`); Thai without it is byte-identical, so landing / sandbox / customer-guide callers stay Thai. Texts in `line` (97), `linePay` (77), `lineBot` (21). **Senders find the language themselves** (`getLineUserLanguage`) unless `lang` is passed: `safeNotifyBookingStatus|Change|Reminder`, `buildBookingDeliveryMessages`, `pushPaymentReceipt`, `rebalanceOrderAfterCustomerCancel`, automation, package and F&B notices, payment-expired card. `/book` and `/payment/slip` use the request language. Card dates: `cardDateLabel` (`messages-date.ts`). Postback `data` is the same in both languages
- **Bot and echo read both languages**: `parseIntent` (`src/lib/intent/rule-based.ts`) tries Thai first, then whole English words; English buttons send "Check my queue", "Cancel queue", "Book a queue", "Contact staff", "Open times today / tomorrow", "Book a queue {date} {time}" — a new button text must be taught to the parser. Echo: `buildBookingEchoText(input, lang)` / `buildSlipEchoText(queue, lang)` ("Confirm queue A002 · …", "Slip sent for queue A002 · done"), parsers accept both, `echoLang(text)` gives the reply language without a DB read. Webhook: one language per event (`replyLangFor(stored, text)`: stored wins; nothing stored + Latin letters and no Thai = English; else Thai), read at most once and only when a reply is built. Owner link replies stay Thai
- **Phase 3 — portal**: one namespace per area, `useTranslation('<ns>')`: `portalShell` (frame, shared UI, sign-in pages), `portalBookings` (incl. Chat Inbox `chat_*`), `portalForms`, `portalCatalog`, `portalSettings`, `portalOps`, `portalAdmin`; legacy `fallback.ts` keys that already had English stay. Server Component pages use `getRequestLang()` + `serverT` (their heading changes after a reload, not at the switch). Staff API (60 routes): `langFromRequest(req)` + `staffText(lang, key, params)` (`api-error.ts`, namespace `apiStaff`); status, `code` and fields unchanged
- **Phase 4**: owner emails follow `users_profile.language` (`PortalLanguageSync` in the portal layout → `POST /api/me-language`; reader `getShopOwnerLanguage`, `src/lib/notifications/owner-language.ts`; migration `202612210004_user_language.sql`, **run before use**, not run = Thai), namespace `email`; team emails stay Thai. Queue display: `resolveSignageLang` (`src/lib/signage/lang.ts`) = `?lang=` → shop's saved `signage_settings.language` (designer toggle, migration `202612210005_signage_language.sql`, not run = Thai and saving the choice answers 503) → **Thai**, deliberately not the device rule (TV browsers report English). Mobile app: own copy of the rule and texts in `mobile/src/lib/i18n/` (169 keys, **change `resolve-lang` in both places**), sends `Accept-Language` + `language` on `/me`
- Stays Thai on purpose: what the shop's customers read from the shop itself (rich menu image and button labels, customer guide image, e-menu table sign, slip reject presets), messages the admin copies for a Thai shop owner, staff notification rows, booking logs, DB notes, CSV, team emails, the platform OA bot, demo simulations, sheet aliases
- Known gaps: server HTML of dynamic surfaces still says `<html lang="th">` until hydration (root layout is static); an edited translation shows after ≤ 60 s (+ CDN) and a reload; shop-entered names are never translated; service-kind guesses in LIFF match Thai words; `/display` errors and the page `<title>` stay Thai; business-type names from `BUSINESS_TYPE_LABELS` / scenarios, raw `e.message` passed through by staff routes, Zod messages and slip auto-check detail lines are still Thai in an English portal; Supabase invite / reset emails use Supabase templates; a customer who never opened LIFF gets Thai cards

## LINE Push Quota — reply-first delivery (2026-11-11)

vspin's LINE OA Free plan ran out of push quota (each paid booking cost 4 pushes: confirm, QR as a second request, slip received, receipt ≈ 900/month). **Reply messages are free; pushes spend the shop's monthly plan.** LINE bills one push per *request* (≤ 5 message objects), not per card
- **Booking cards as a free reply**: LIFF sends `/book` `will_echo: true` when it runs inside LINE with `liff.sendMessages` (`booking_echo_enabled` not off) → `/book` pushes **nothing** (`line_delivery: 'echo'`) → LIFF posts the echo "ยืนยันคิว A00x · …" → webhook `handleBookingEcho` (runs **before** the `auto_reply_enabled` gate, like postbacks) finds the fresh (`isEchoFresh`, 120 s) undelivered booking of that user, claims it (`claimBookingDelivery` = conditional stamp of `last_line_notify_at`), replies with `buildBookingDeliveryMessages` (`src/lib/line/booking-messages-server.ts`: one `bookingConfirmFlex` per queue of the order + the payment card rebuilt from the booking row / shop payment config), logs `line_delivered_by_reply`. Echo cannot be sent (scope missing, declined, SDK error) → LIFF calls `POST /api/public/shop/[shopKey]/booking-notify` (owner-checked, booking < 10 min, idempotent) → **one** push with the same cards, log `line_delivered_by_push`. `will_echo` false (external browser, echo off, old client) → `/book` sends **one** push with confirm + payment together (`packBookingMessages`, cap 5, payment card never dropped) and stamps `last_line_notify_at` first so a late echo cannot double-send
- **Slip received as a free reply**: `LiffPaymentPanel` sends `will_echo=1` on `/payment/slip` when in LINE → route skips the `slipReceivedFlex` push (`ack: 'echo'`) → panel posts "ส่งสลิปคิว A00x · แล้ว" → webhook `handleSlipEcho` replies `slipReceivedFlex` when a slip for that queue was stored < 120 s ago. Echo fails → nothing (panel already shows รอร้านตรวจสอบ). Receipt on approve stays a push → **a paid booking now costs 1 push** instead of 4
- Pure rules + vitest: `booking-echo.ts` (`parseBookingEcho`, `buildSlipEchoText`, `isSlipEcho`, `parseSlipEcho`, `isEchoFresh`), `booking-delivery.ts` (`packBookingMessages`, `createdTogether`, `needsDelivery`)
- **Quota awareness** (`src/lib/line/quota.ts` pure + vitest, `quota-server.ts`): `pushMessage` throws `LineApiError` (status, body, `quotaExceeded` = 429 + "monthly limit") and on quota error calls `reportLineQuotaExhausted(token)` (shop found by its channel token; platform token ignored) → stamps `shops.line_quota_exhausted_at`, bell `line_quota_exhausted` (critical, once per Bangkok day), owner email (`sendCustomerEmail`) and platform-OA LINE (`safePushOwnerLine only: 'platform'` — does not spend the shop plan); the error is still thrown so every caller keeps its own handling. `refreshLineQuota` reads LINE `GET /v2/bot/message/quota` + `/quota/consumption` (free) cached 10 min, stores `line_quota_*`, bell `line_quota_near_limit` at 80 % / 100 % once per month each, clears the pause when usage drops below the cap; called from `/book` `after()` and `GET /api/line-settings/quota` (`?refresh=1` forces). Card `LineQuotaCard` on `/portal/line-settings#line-quota`. `/meta` sends `shop.line_delivery_paused` (same Bangkok month as the stamp, cached 60 s) → LIFF success screen + account tab show "ร้านส่งข้อความ LINE ไม่ได้ชั่วคราว — ดูที่หน้านี้". Migration `202611110001_line_quota_state.sql` (**run before deploy** for the card / pause; without it the card says ยังไม่พร้อม, nothing is stamped, echo replies still work)
- Not done: SMS / email fallback to customers, per-category push switches for shops, portal-triggered pushes (called / moved / approved / receipt) have no replyToken and stay pushes, Omise/deeplink cards in the echo reply reuse the stored charge (no new charge). Untested against a real LINE OA

## Booking Quota Alerts + Owner LINE (2026-11-02)

Booking quota (`max_monthly_bookings`, counted by `booking_date` inside the shop's quota round) alerts the shop in the bell **and** the owner's linked LINE
- **Quota round = payment cycle (2026-12-16)**: `src/lib/subscription/billing-cycle.ts` (pure, vitest). Paid plan with `expires_at` → round starts the day after the last paid day (expires 14 Jan = 15th–14th; a shorter month starts on its last day); Starter / no `expires_at` → calendar month as before. `SubscriptionState.quotaAnchorDay` carries it (kept after a lapse, so the free quota starts fresh the day after expiry). `/book`, `/api/bookings` POST, `countShopUsage(shopId, anchorDay)`, alerts and emails all use `quotaBounds`; never count a quota by calendar month by hand. `expires_at` must be the last paid day. Alert dedup key `quotaPeriodKey` = `yyyy-mm` or `from_to`. No migration. LINE push quota and the automation cap stay calendar months (LINE resets that way)
- `quota_near_limit` at 80 / 90 / 100 % — once per threshold per quota round (dedup on `notifications.metadata->>period` + `->>threshold`); fired in `after()` from `/api/public/shop/[shopKey]/book` and `/api/bookings` POST. Multi-pick jumping past several thresholds reports the highest only
- `quota_exceeded` when a booking is refused (LIFF customer or portal staff, also suspended plan) — once per shop per Bangkok day (was one per refused tap)
- Rules + vitest `src/lib/subscription/quota-alerts.ts`; senders `quota-alerts-server.ts` (never throw)
- Each threshold (80/90/100, once per month) also: **owner email** (`buildOwnerQuotaEmail`, to `resolveShopOwnerContact` via `sendCustomerEmail` = SMTP sender info@goalong.co.th), **team email** (`buildAdminQuotaEmail` → `SALES_NOTIFY_EMAIL` via `sendSalesEmail`, says whether owner email/LINE got through) and **one Sales Inbox lead per shop per Bangkok month** (`upgrade_requests` source `quota_80`, shared dedup with `/api/automation`, `notifySales: false` so no second plain email). Only the earliest notification row of a race sends LINE/email. Builders + vitest `src/lib/notifications/quota-emails.ts` (layout/`contactBox` exported from `onboarding-emails.ts`). Refused-booking `quota_exceeded` stays bell + LINE only (no email)
- **Owner LINE**: card `OwnerLineCard` on `/portal/line-settings#owner-line` → `/api/owner-line` creates a one-time code → owner sends `OWNER-XXXXXXXX` to the shop OA (button opens `line.me/R/oaMessage/@basicId/?…` prefilled) → webhook `handleOwnerLinkEvent` (runs before the `auto_reply_enabled` gate, not logged to the chat inbox) stores `shops.owner_line_user_id`. Push via the **shop's own token only** (`safePushOwnerLine`, `src/lib/line/owner-line-server.ts`) — each alert spends the shop's LINE OA quota. Pure helpers + vitest `src/lib/line/owner-line.ts`
- Migration `202611020002_shop_owner_line.sql` (**run before deploy** for the card / LINE push; without it the bell alerts still work, card shows "ยังไม่พร้อม")
- **Platform OA link (super_admin)**: `/portal/shop-subscriptions` drawer `ShopLinePanel` (`src/components/admin/shop-line-link.tsx`) → `/api/admin/shop-line` creates a code → admin copies a ready message for the owner (add-friend URL + code + prefilled link) → owner sends it to the QueueBooking OA → `/api/line/webhook/platform` finds the shop by code hash and stores `shops.platform_line_user_id`. Separate columns from the shop-OA link because LINE user ids are per provider. `safePushOwnerLine` tries **platform first** (env token), then the shop OA link; test buttons use `only`. Migration `202611020003_platform_line_link.sql` (**run before deploy**; without it alerts use the shop OA link only). Set the webhook URL `${NEXT_PUBLIC_APP_URL}/api/line/webhook/platform` in LINE Developers for the QueueBooking channel and turn on Use webhook
- Not done: several owner/manager LINE accounts per shop, choosing which alerts go to LINE, alerts for other quotas (branches/services/staff)

## Platform OA Bot — QueueBooking OA answers by itself (2026-12-21)

Phase 1 of `docs/specs/QB-OA-P1-platform-oa-self-service-bot.md`: the platform OA (the QueueBooking channel, env token / secret) answers shop owners and prospects with rules, **no LLM**, replies only (free). Migration `202612210002_platform_oa_bot.sql` (**run before use**; not run = the bot still answers but keeps no state: no dedup, no human mode, no stats, and links fall back to `shops.platform_line_user_id`, one person per shop)
- **Intents** (`src/lib/platform-bot/intents.ts`, pure + vitest): rich menu + quick reply ราคา / ทดลองใช้ / วิธีเชื่อม LINE / ติดต่อเจ้าหน้าที่ (button wording changed from "คุยกับคน" on 2026-12-21; typing either still works), plus demo by business type, "ตรวจการเชื่อมต่อ", link help. Keywords are compared with spaces removed (Thai has none). Postback data is a Zod allowlist (`a`, `code`, `type`, `n`, `link`, `s`); anything else = menu
- **Answers come from the website data**: plans from `src/lib/subscription/plan-content.ts` (`pricingPlans`, moved out of `components/public/content.ts`, which re-exports it), setup steps from the 6-step infographic. Never write a price or a limit into the bot by hand
- **Secrets**: `looksLikeSecret` (32-hex, long base64, text labelled secret / access token) is checked **first**. Such a message is answered with a warning, logged as `[redacted]`, never emailed, never printed. The bot never asks for a token or secret in chat. Keep it that way
- **Setup check** (`setup-diagnosis.ts`, `checkShopSetup` in `bot-server.ts`): the shop is found **only** from the signed LINE user id through its links; a postback may carry a `link` uuid and the server checks it belongs to the sender (`resolveOwnLink`). Reads the shop's setup + LINE `/v2/bot/info` and webhook endpoint with the shop token (cached 30 s) and answers booleans + fixed text only: no token, secret, LIFF id or email in any answer
- **Human handoff** (`conversation.ts`): "ติดต่อเจ้าหน้าที่" = Sales Inbox lead (`upgrade_requests` source `line_oa`) + email to the team, once per 30 min; the bot then stays silent for that person until they send "เมนู", the team hands them back, or 24 h pass. Support hours จ-ศ 09:00–18:00 Bangkok; "ระบบล่ม" outside hours = P1 email, once per 60 min. Team replies by hand in LINE OA Manager
- **Links are many-to-many** (`shop_platform_line_links`, `src/lib/line/platform-links.ts`): up to `MAX_PLATFORM_LINKS_PER_SHOP` = 5 people per shop (DB trigger backstop `link_limit`), one LINE may link several shops and picks one in chat. Owners manage theirs on `/portal/line-settings#platform-line` (`PlatformLineLinksCard`); super_admin per person in the `ShopLinePanel` drawer. `safePushOwnerLine` sends platform alerts to **every** active link (push for one, `multicastMessage` for more); unfollow marks the links blocked, follow clears it
- Guards: rate limit `platformBot` 20 / min per LINE user (memory), dedup on `webhookEventId`, `platform_line_events` kept 90 days (pg_cron purge), kill switch `PLATFORM_BOT_ENABLED=false` (link codes keep working)
- Rich menu: `public/images/platform-oa/rich-menu.png` (rebuild `node scripts/build-platform-rich-menu.mjs "$PWD"`), published from `PlatformOaBotCard`. Chat bar text is "เมนูช่วยเหลือ" (LINE allows 14 characters; the spec's "เมนู QueueBooking" is too long)
- Not done: LLM fallback (Phase 2), answering from the portal, the linked shop's plan in the handoff email, `created_by` on link rows, privacy-policy line about chat logs, runbook for LINE OA Manager settings (chat mode / auto-response must let the webhook answer). Untested against a real LINE OA / DB

## Customer Guide Image (`/portal/line-settings`, 2026-10-28)

`CustomerGuideCard` (`src/components/line-settings/customer-guide-card.tsx`) draws **one** 1080×1920 PNG of this shop's booking flow for the shop to post on Facebook or send in LINE — 5 rows, text left + mock screen right: 1) scan the OA add-friend QR (`https://line.me/R/ti/p/%40{basicId}`) + id, 2) the shop's saved rich menu (`renderRichMenu`) with the booking button ringed + "แตะ", 3) up to 3 real active services (name, duration, price; first selected), 4) date strip (next 5 days from today, Bangkok) + 6 time chips from the shop's first active `working_hours` row (one picked, one "เต็ม"), 5) the **real** booking-confirmed Flex — `exampleConfirmBubble` calls `bookingConfirmFlex` (queue A001, first branch, picks from steps 3–4) and `src/lib/line/flex-canvas.ts` paints it on a LINE chat background (subset renderer: bubble header/body/footer, box, text, button, separator; LINE px sizes — a likeness, not LINE's renderer; a builder change shows up automatically). Step 4 hint says dates are examples. Theme color = rich menu color unless the shop picks a preset / custom color; logo = none, the shop's `logo_url` (needs CORS on storage, else disabled) or a local file (PNG/JPG/WebP ≤5 MB, never uploaded) — shown in the header and as the chat avatar; color/logo changes redraw live. Drawn in the browser only — nothing stored, no migration
- Data `GET /api/customer-guide` (`services`, `slot_times`, `basic_id`, `add_friend_url`, rich menu config or business template + `is_saved` / `is_published`); card reloads after a passing "ทดสอบการเชื่อมต่อ" (`refreshKey`). No basic id (no/bad token) = button disabled with the reason; no rich menu / not published / no services = warning, image still drawn with fallbacks
- Pure rules + vitest: `src/lib/line/customer-guide.ts` (`normalizeBasicId`, `lineAddFriendUrl`, `bookingButtonIndex`, `serviceSubtitle`, `sampleSlotTimes`, `guideFileName`, `isHexColor`, `exampleDays`, `exampleConfirmBubble`), `flex-canvas.ts` (`flexTextSize`, `flexSpace`, `flexBubbleWidth`); painter `customer-guide-render.ts` (browser only, `loadGuideAssets`, `drawGuideImage`)
- Share = `navigator.share` with the PNG (mobile share sheet → LINE / Facebook), falls back to download
- Not done: saving the chosen color/logo, per-branch QR / hours (uses the first working-hours row of any branch), real LIFF screenshots

## Counter Payment + Receipt (2026-12-21)

Staff record money received outside the online flow (cash, a transfer straight to the shop) and the customer gets the same LINE receipt as after an approved slip. Why: a customer who paid the admin directly got no receipt and still received a QR. No migration
- **New queue**: step 2 of `BookingCreateDrawer` shows the checkbox "รับเงินแล้ว ส่งใบเสร็จให้ลูกค้า" when the quoted total > 0 → method (เงินสด / โอนเงิน / อื่น ๆ), amount (prefilled from the quote, editable), optional slip photo for a transfer. `/api/bookings` POST `counter_payment` skips the payment card and sends `bookingConfirmFlex` + receipt in **one** push (`leadMessages` of `pushPaymentReceipt`). Unticked = the old flow exactly (QR sent when the shop takes online payment). Refused with `customer_package_id` (400)
- **Existing queue**: `BookingEditDrawer` button "รับเงินแล้ว ส่งใบเสร็จ" → `CounterPaymentDialog` → `/api/bookings/counter-payment`. Shown only when `counterPaymentBlock` is null: not cancelled / no_show, not paid, no customer slip in review (approve that in the slip inbox, so the money is not recorded twice), no package, not a sibling of an order paid on another queue
- One write path `recordCounterPayment` (`src/lib/payments/counter-payment-server.ts`): conditional update on an open payment state (`unpaid | pending_payment | failed | rejected`, affected row checked) → `payment_status = paid`, `payment_method` `cash | counter_transfer | counter_other` (`CounterPaymentMethod`, **not** in `PAYMENT_METHODS` — those drive the online method pickers), `payment_amount`, `paid_at`; `payment_transactions` `counter.received`, `booking_logs` `payment_counter_received`, audit `booking_counter_payment`, bell `payment_verified`, `releasePaymentHold` (held queues of the order → confirmed), then the receipt. The receipt push is best effort: a LINE failure leaves the payment recorded (`receipt_sent: false`). No LINE user = recorded, no receipt
- Receipt: `paymentReceiptFlex` gained optional `paidBy` → line "รับชำระโดย: เงินสด"; number `counterReceiptRef` = `RCP-<queue>-<Bangkok yyyymmdd>`
- Staff slip: private `payment-slips` bucket + a `payment_slips` row stored `approved` (`reviewed_by` = staff), never in the review queue, never sent to the customer; seen from the drawer link `/portal/payment-verification?booking_id=…&tab=approved` (`initialTab`)
- **ส่งใบเสร็จอีกครั้ง**: drawer button for any paid queue with an amount and a LINE user (slip, Omise, bank app or counter) → `useConfirm` → `/api/bookings/receipt-resend`. The receipt number is **not stored**: `receiptRefForBooking` (`src/lib/payments/receipt-resend.ts`) rebuilds it per method the way the first send did — change both together. Logs `payment_receipt_resent`, audit `booking_receipt_resent`
- Every portal role that can add a queue may do all of this. Pure rules + vitest `src/lib/payments/counter-payment.ts`, `receipt-resend.ts`; UI `src/components/bookings/counter-payment-fields.tsx`
- Not done: undo a counter payment, an open Omise charge of the same queue stays payable until it expires, reports do not split counter money, counter payment for a multi-pick order created by staff (staff create one queue at a time). Untested against a real DB / LINE OA

## Portal Booking Drawers (2026-12-21)

- **LINE user search**: `LineUserPicker` (`src/components/bookings/line-user-picker.tsx`) replaced the select in `BookingCreateDrawer` (it listed only the 100 latest chat users, no search). Tap the field → search screen (full screen on a phone, dialog on desktop; 16px input against iOS zoom, native list scroll) fed by `/api/line-users`, debounced 300 ms. Picking prefills name, nickname and phone without overwriting typed values. `/portal/bookings` no longer calls `/api/chat-inbox?page_size=100` on load. Labels + merge rules, vitest: `src/lib/line/line-user-pick.ts`
- **`BookingEditDrawer` layout**: the body is a scrolling flex column, so every child needs `flexShrink: 0` (`Section` sets it) — without it the cards are squeezed and clip their own buttons. Next-status buttons live in a sticky footer; status chips sit in the header
- Untested on real devices

## Price Card in LINE (2026-12-26, all plans)

The shop bot answers a price question with the shop's prices as a **card message** (Flex carousel: photo, name, price, "จองคิว" button per card). Spec `docs/specs/QB-PRICE-P1-line-price-card.md`. Why: shops asked for a price card and the "…& ราคา" buttons of 9 rich menu templates sent a text the bot did not understand
- **Prices are never typed in twice**: `loadPriceCardData` (`src/lib/line/price-card-server.ts`) reads `services.price`, `booking_resources.unit_price`, `loadShopPricingForMeta` (time-range rules + consecutive discount) and the LIFF display switches (`show_service_duration`, `liff_show_price_bands`, `liff_show_consecutive_discount`). Same precedence as `quoteOrder`
- **One card per priced item** (`buildPriceCardModel`, `src/lib/line/price-card.ts`, pure + vitest): a service whose courts / rooms have `unit_price > 0` = one card per court with its real price (vspin: 3 cards 500 / 500 / 390); otherwise one card per service with a price; a service with no price = no card. Court name = the LIFF rule (`priceCardResourceName`: "code - name"). More than `MAX_PRICE_CARDS` = 12 (LINE carousel limit) falls back to `layout: 'list'` (services in bubbles of 6, courts as a range, bubbles dropped to stay under 50 KB). The shop cannot choose the layout
- **Flex** `priceCardFlex` (`src/lib/line/messages-price.ts`): `hero` = `image_urls[0]` / `services.image_url`, only https URLs inside the shop's own `shop-assets/<shop_id>/` (`isOwnShopAssetUrl`); no photo = a green header with the shop name. Texts in `line` (`price_*`), TH / EN; names the shop typed are not translated
- **Two ways in**: typed text → intent `ask_price` in `parseIntent` (Thai `ราคา|กี่บาท|ค่าบริการ|ค่าสนาม|ค่าเช่า|ค่าใช้จ่าย|เรท`, placed after cancel and before book; English whole words) — goes through the `auto_reply_enabled` gate like any text. Rich menu action `price_card` → postback `action=price_card` (`PRICE_CARD_POSTBACK`, no id) → answered **before** the gate, so it works with Auto Reply off. Message buttons of the old templates now work through the intent without republishing
- **Off / nothing to show**: `shops.price_card_enabled` (default **on**) off, or no price in the system → typed text falls through to the old behaviour (fallback or silence); the postback answers `lineBot.price_ask_staff`. `replyPriceCard` never throws; rate limit `priceCard` 5 / min per shop + LINE user (silent above); model cached `price-card:{shopId}` 60 s
- **Portal**: `PriceCardSettingsCard` on `/portal/line-settings#price-card` (switch, where prices come from, warnings: no price button / rich menu not published / message button with Auto Reply off, preview drawn as HTML from `describePriceItem` = the same texts as the card). Rich menu builder: action "การ์ดราคา (บอทตอบ)" in `button-editor.tsx`, every plan
- Migration `202612260001_price_card_reply.sql` (**not run yet**; not run = the card works as "on", saving the switch answers 503)
- Not done: packages and F&B menu on the card, the booking button preselecting that court, per-branch prices (branch rules only flag "ดูราคาจริงตอนเลือกเวลา"), a switch to answer typed price questions with Auto Reply off, templates still use message buttons, `flex-canvas` cannot draw `hero` (the portal preview is HTML). Untested against a real LINE OA

## Check-queue Reply with Auto Reply off (2026-12-21)

`shops.check_queue_reply_enabled` (default off), checkbox under "เปิด Auto Reply" on `/portal/line-settings`. With `auto_reply_enabled` off and this on, the webhook answers **only** the `check_my_booking` intent (button text "เช็คคิวของฉัน", typed "เช็คคิว" / "คิวของฉัน" / "นัดของฉัน"); every other text stays unanswered and is not logged to the chat inbox, as before. A reply message, so no push quota
- Same parser as the bot (`isCheckQueueText` → `parseIntent`), so "ยกเลิกคิวของฉัน" (cancel) does not pass. The flag is read only when such a message is in the delivery (`isCheckQueueReplyEnabled`, `src/lib/line/check-queue-reply.ts`, vitest; error = off)
- No effect while Auto Reply is on (checkbox disabled)
- Migration `202612210001_check_queue_reply.sql` (**run before use**; not run = off, turning it on returns 500 with a Thai message, other settings still save)

## Reports (`/portal/reports`)

- UI ที่ `src/components/reports/` — `ReportDocument` คือตัวรายงานแบบเอกสาร (หัวรายงาน → ตัวเลขสำคัญ+เทียบช่วงก่อน → กราฟ → ตารางสรุป → รายการคิว; section บทสรุปเป็นข้อความถูกตัดออกแล้ว 2026-09-13 — `src/lib/reports/summary.ts` ยังอยู่แต่ไม่ถูกใช้) ใช้ตัวเดียวทั้งหน้าจอ (paper card) และ PDF — PDF มี section ครบและเรียงเหมือนหน้าจอ (`print` แค่ล็อก grid 2 คอลัมน์ + โชว์รายการคิวทั้งหมด); presets ใน `src/lib/reports/range-presets.ts`; `today`/`tomorrow`/`next7` = ใบรายการคิว (รายการคิวขึ้นก่อน มีช่องหมายเหตุ), `last7`/`last30`/`custom` = วิเคราะห์ย้อนหลัง
- **PDF = browser print** (`usePrintReport` + `ReportPrintSheet` portal เข้า `document.body`, CSS `body.report-printing` ใน `globals.css`) — ไม่มี PDF lib; ฟอนต์ Kanit/ภาษาไทยจึง render ตรงกับหน้าจอ ทั้ง dark mode ก็พิมพ์เป็น light เสมอ
- CSV ผ่าน `/api/reports?mode=csv&group=day|staff|bookings` (มี BOM ให้ Excel อ่านไทย)

## Resource ↔ Service Link (optional)

`booking_resources.service_ids uuid[]` — บริการที่ resource นี้ให้บริการได้ (เช่น ครูโยคะ ↔ คลาสโยคะ). `NULL`/ว่าง = ใช้ได้ทุกบริการ (พฤติกรรมเดิม)
- Helper: `src/lib/booking/resource-service-link.ts` (`resourceServesService`, `filterResourcesForService`)
- ตั้งค่าที่ `/portal/resources` (single + bulk) — API ตรวจว่า id เป็น service ของร้านนี้
- LIFF / portal create drawer / move dialog กรองตัวเลือก resource ตาม service ที่เลือก; `/api/public/shop/[shopKey]/book`, `/api/bookings` POST+PATCH ปฏิเสธ 400 ถ้า resource ไม่ให้บริการนั้น
- Migration `202609120003_resource_service_link.sql`

## Require Resource Choice (ปิด "ไม่ระบุสนาม", 2026-11-06)

Shop switch `shops.require_resource_choice` (default off) on `/portal/resources` (`ResourceChoiceSettingCard`, `src/components/forms/resource-choice-setting-card.tsx`) via `PATCH /api/shop-display-settings`. Why: vspin prices courts on `booking_resources.unit_price` with service price 0, so a LIFF customer who picked "ไม่ระบุสนาม" paid nothing and got a confirmed queue (A005, 2026-11-06)
- On: LIFF hides the "ไม่ระบุ" option and blocks "ถัดไป" until a resource is picked; `/meta` sends `shop.require_resource_choice` (cached ≤ ~45s)
- `/api/public/shop/[shopKey]/book` refuses no `resource_id` with 400 `code: resource_required` when the service has ≥1 active resource in the branch (`eligibleResourcesFor`); `party_size > 0` passes (table auto-assign). LIFF goes back to step 1 on that code
- Only when the service has resources to pick; staff (`/api/bookings`) not affected; chatbot does not book
- Rules + vitest `src/lib/booking/resource-choice.ts`; flag read defensively `isResourceChoiceRequired` (`display-settings.ts`)
- Migration `202611060001_require_resource_choice.sql` (**run before use** — not run = switch off, saving it fails)
- Second switch on the same card (2026-11-13): `shops.show_resource_capacity` (default **on**) — off hides "N ที่นั่ง" on LIFF resource cards (vspin courts all capacity 1). Display only; `/meta` sends `shop.show_resource_capacity`, read via `isResourceCapacityVisible` (error = shown). Migration `202611130001_show_resource_capacity.sql` (not run = text shown, saving the switch fails). Mobile app never showed it
- Third group on the same card (2026-11-16): helper lines under the LIFF time grid, each default **on**: `shops.liff_show_multi_pick_hint` ("แตะเลือกได้หลายช่อง สูงสุด N ช่อง …"; "เลือกแล้ว N ช่อง" always shown), `liff_show_price_bands` ("ราคาต่อรอบ: …" in `LiffPriceBands`), `liff_show_consecutive_discount` ("จองรอบต่อเนื่อง ลด …"). Display only — price, discount and the order summary line are unchanged. One read `getLiffBookingHints` (`display-settings.ts`, vitest; error = all shown), sent by `/meta`. The portal shows a switch only when its feature is on (GET `hint_features`: multi-slot enabled / an active price rule / a discount > 0, via `loadShopPricingUsage`, plan below Professional = none); none on = the group is hidden. Saving prices on the page re-checks. Migration `202611160005_liff_booking_hints.sql` (not run = all shown, saving fails)

## Resource / Service Images (ช่วยลูกค้าจำสนาม/ห้อง)

- Columns (migration `202609210001_resource_service_images.sql` — **must run before deploy**, `/meta` selects them): `booking_resources.image_urls text[]` (≤5, first = cover), `services.image_url`, `branches.layout_image_url` (venue map)
- Flow: form uploads first via `POST /api/shop-assets/image` (`ImageUploader`, `src/components/forms/image-uploader.tsx`) → URL saved by the normal `/api/resources|services|branches` POST/PATCH. Those routes reject any URL outside the shop's own `shop-assets/<shop_id>/` prefix (`findForeignAssetUrl`) and delete detached objects best-effort (`removeDetachedShopAssets`, `src/lib/storage/shop-assets-server.ts`). PATCH only touches the image column when the key is present in the body
- Pure helpers + vitest: `src/lib/storage/shop-assets.ts` (`isOwnShopAssetUrl`, `removedAssetPaths`), `src/lib/booking/resource-history.ts` (`summarizeResourceHistory`, `sortResourcesByHistory`, `resourceHistoryBadge`)
- LIFF: `OptionCard` takes `imageUrl` / `badge` / `onPreview`; `LiffGalleryDialog` (scroll-snap, no carousel dep) shows photos + floor/zone/description, "ดูผัง" opens the branch map. Previously booked resources sort first with "จองล่าสุด / เคยจอง N ครั้ง" derived from `/me` history — no favourites table, never auto-selects. Booking cards look the photo up live by `resource_id` (no URL snapshot on `bookings`)
- `SimpleCrud` column `type: 'image'` (+ `imageKind`) = single uploaded photo; resource type `court` ("สนาม") added in `resource-types.ts` (DB column is free text)
- Images render with plain `<img>` — `next.config.ts` has no `images.remotePatterns`
- Not done: pins on the venue map, heart/favourite button, photo in LINE Flex, photos in bulk create

## Slot Capacity (จำนวนคิวต่อรอบ)

ตั้งค่า **ที่เดียว** = `services.capacity_per_slot` (หน้า `/portal/services` ช่อง "จำนวนคิวต่อรอบ"). `working_hours.capacity_per_slot` และ `branches.max_parallel_queues` เป็น **deprecated** — column ยังอยู่ แต่ไม่มีโค้ดอ่าน และถอดออกจากฟอร์มแล้ว (schema เป็น optional, insert ใช้ DB default 1, update ไม่แตะค่าเดิม)
- กฎ: นับต่อ `shop + branch + service + booking_date + start_time`, ทุกสถานะยกเว้น `cancelled`/`no_show`, เต็มเมื่อ `count >= capacity_per_slot` — ตรงกับ `get_slot_availability` / `get_available_slots`
- นับ **แยกต่อบริการ**: 2 บริการใน slot เดียวกันมี capacity ของตัวเอง — ร้านที่ช่างคนเดียวทำหลายบริการต้องใช้ resource กันซ้อน
- คิวที่มี `resource_id` **ข้าม** กฎนี้ — `is_resource_available` คุมแทน
- Migration `202609290001_slot_capacity_guard.sql` (**run before deploy** — ไม่รันก็ไม่พัง แต่ race ยังเปิด): trigger `enforce_slot_capacity` (before insert, advisory lock ต่อ slot) raise `slot_full`; ข้ามแถว `created_by is not null` (staff), `is_demo`, `resource_id is not null`. Trigger ไม่คุม update
- Helpers + vitest: `src/lib/booking/slot-capacity.ts` (`countSlotBookings`, `isSlotFull`, `occupiesSlot`, `slotFullMessage`, `slotFullStaffMessage`, `isSlotFullDbError`, `SLOT_FULL_CODE`)
- ลูกค้า: `/api/public/shop/[shopKey]/book` count ก่อน insert → 409 `{ error, code: 'slot_full' }`; LIFF โหลด slot ใหม่
- Staff: `/api/bookings` POST + PATCH (ย้ายคิว) คืน 409 `slot_full` ครั้งแรก → portal ถาม `useConfirm` ("จองเกินรอบนี้") → ส่งซ้ำพร้อม `allow_overbook: true` (จองเกินได้ตั้งใจ)
- **Time-range rules** `service_capacity_rules` (migration `202610010001`): capacity per time range of a service, edited in the service drawer, `GET/PUT /api/services/[id]/capacity-rules` (replace-all); precedence in SQL `resolve_slot_capacity`. Policies fixed for super_admin acting shop / `user_roles` users by `202612080002_service_capacity_rules_policy.sql` (`can_access_shop`; **run it** — without it the PUT fails 42501 for those accounts)
- **รับจองเฉพาะช่วงเวลาที่กำหนด (2026-12-08)**: per-service switch `services.capacity_rules_only` (migration `202612080003_service_capacity_rules_only.sql`, default off; not run = switch shown disabled, turning on 503 `rules_only_not_ready`, booking unchanged). On = customers get only rounds whose start time sits in an active rule: `/slots` drops the rest (also when a resource is picked), `/book` refuses 400 `code: slot_not_offered` (LIFF reloads the grid), chatbot lists only offered rounds. Filter is in the app, slot RPCs unchanged: `src/lib/booking/rules-only.ts` (`loadRulesOnlyWindows`, `isSlotOffered`, `filterOfferedSlots`, `previewRounds`; vitest). Switch on + no active rule = off. Staff (`/api/bookings`, `/api/available-slots`) not restricted. Saved with the rules (`PUT … { rules, rules_only }`, GET returns `rules_only`, `rules_only_ready`). Drawer shows "รอบที่ลูกค้าเห็น" (`CapacityRulesPreview`, `src/components/forms/capacity-rules-preview.tsx`: rounds of one branch + weekday from working hours, warns when a rule runs past closing). Not done: LIFF calendar still shows a day with no offered round, dashboard capacity ignores the switch, mobile app untested
- Dashboard: `CapacityModel` รับ `perSlotSeats` = `seatsPerSlot(services)` (ผลรวม `capacity_per_slot` ของบริการ active) — เป็นค่าประมาณ, บริการที่ผูก resource capacity จริงคือจำนวน resource

## Multi-slot Booking + ต่อเวลา (2026-10-14)

ความยาวคิว = `end_time - start_time` อย่างเดียว ไม่มี column ความยาว
- **LIFF เลือกหลายช่อง = หลายคิว (2026-10-14, แทนการแตะขยายช่วงต่อเนื่อง)**: เปิด switch ร้านอย่างเดียว ใช้ได้ทุกบริการ ไม่ต้องตั้ง `flexible_duration` / ไม่ต้องมี resource. ลูกค้าแตะช่องที่ว่างกี่ช่องก็ได้ (ไม่ต้องติดกัน) สูงสุด `MAX_SLOTS_PER_ORDER` = 4, แตะซ้ำ = เอาออก (`toggleSlotPick`); ปิดเมื่อร้านเปิด `one_booking_per_day` (server ตอบ 409 `daily_limit`). LIFF ส่ง `start_times[]` → `/book` ตรวจ**ทุกช่องก่อนเขียน** (past, resource/capacity ผ่าน `planSlot` ตัวเดียวกับคิวเดี่ยว), resource เดียวกันต้องห่าง ≥ ความยาวบริการ (`picksOverlap`, 400 `multi_pick_invalid`), insert ทีละคิว — ถ้าคิวไหนพัง (trigger race) คิวที่เขียนไปแล้วของ order นั้นถูก `cancelled` + `is_deleted`. คิวแรก (เวลาเร็วสุด) ถือ payment ยอดรวม × จำนวนคิว; คิวอื่นไม่มี payment และมี `note` "จองพร้อมคิว X (ชำระรวมที่คิวนั้น)". Flex ยืนยันส่ง 1 การ์ดต่อคิว (ปุ่มยกเลิกแยก), notification staff 1 รายการ, quota นับครบทุกคิว. Response มี `bookings[]`. **ลูกค้ายกเลิกบางคิวของ order (2026-11-07, vspin A002/A003)**: LIFF `/cancel-booking` + LINE postback เรียก `rebalanceOrderAfterCustomerCancel` (`src/lib/payments/order-rebalance-server.ts`, ไม่ throw) — ยังไม่จ่าย = ยอดลดตามคิวที่เหลือ (`rebalancedOrderAmount`) แล้วออกใบชำระใหม่วิธีเดิม (โอน = คง deadline เดิม; Omise/deeplink = charge ใหม่) ส่ง QR ใหม่ทาง reply/push; ถ้าคิวที่ยกเลิกคือคิวจ่าย ย้ายการชำระไปคิวที่เร็วสุดที่เหลือ (`pickOrderPayer`, `payment_hold_booking_id` + note `retargetOrderNote`); ส่งสลิปแล้ว/จ่ายแล้ว = ไม่แตะยอด แจ้ง staff `payment_amount_check` (ตรวจยอด/คืนเงิน). ใช้ได้เฉพาะ order ที่มี hold (ไม่มี online payment = ไม่ผูกกัน). QR URL มี `&a=<amount>` กัน LINE/LIFF cache รูปเดิม. ข้อจำกัด: ไม่มี column group, charge Omise เก่ายังจ่ายได้จนหมดอายุ (เงินเข้าแต่ไม่ match booking)
- `slot_count` (คิวเดียวยาวหลายรอบ, `flexible_duration` + resource) ยังมีใน `/book` และ portal create drawer แต่ LIFF ไม่ส่งแล้ว; ส่ง `slot_count > 1` พร้อม `start_times` หลายค่า = 400
- **Switch ทั้งร้าน `shops.multi_slot_enabled` (default ปิด)** ที่หน้า `/portal/services` ผ่าน `PATCH /api/shop-display-settings { multi_slot_enabled }` (GET อ่านได้ถึง role `staff`); migration `202610140001_multi_slot_toggle.sql` (**run before deploy** — อ่านผ่าน `isMultiSlotEnabled` แบบ defensive: ยังไม่รัน = ฟีเจอร์ปิด แต่กด switch จะ error). ปิด = LIFF ไม่โชว์ stepper, `/book` + `/api/bookings` POST ปฏิเสธ `slot_count > 1`, PATCH `end_time` (ต่อเวลา) 400, portal ซ่อนปุ่มต่อเวลา + ช่องจำนวนรอบ
- Opt-in ต่อบริการ: `services.booking_mode = 'flexible_duration'` (column เดิมจาก `202605100002`); 1 รอบ = `duration_minutes`, จองได้ถึง `floor(max_duration_minutes / duration)` รอบ (cap 24), ถ้าเกิน 1 รอบต้อง ≥ `min_duration_minutes`
- **เฉพาะคิวที่ผูก resource** (สนาม/ห้อง/ครู/โต๊ะ auto-assign) — resource guard เช็คแบบช่วงเวลาจึงกันรอบถัดไปให้เอง; ไม่มี resource + `slot_count > 1` = 400 `multi_slot_needs_resource` (slot capacity ปกตินับ start_time ตรงตัว จะไม่กันรอบหลัง)
- (เดิม) LIFF แตะขยายช่วงต่อเนื่อง (`nextSlotSelection`) — เลิกใช้ใน LIFF แล้ว helper ยังอยู่; `/book` ตรวจทุกรอบด้วย `get_slot_availability` ของ resource นั้น (ในเวลาทำการ ไม่ทับพัก ไม่ผ่านแล้ว) → 409 `multi_slot_unavailable` + `is_resource_available` ช่วงเต็ม; ราคา = ราคาต่อรอบ × `slot_count`; Flex/ข้อความเวลาเป็น `HH:MM–HH:MM`
- Portal สร้างคิว: select จำนวนรอบใน `BookingCreateDrawer` (`/api/bookings` POST `slot_count`, ไม่ตรวจเวลาทำการ — staff override)
- **ต่อเวลา (staff เท่านั้น)**: `PATCH /api/bookings { id, end_time }` — คิวต้องมี `resource_id`, สถานะ `EXTENDABLE_STATUSES`, end ใหม่ > เดิม, วันเดียวกัน, `is_resource_available` (exclude ตัวเอง) ไม่ว่าง = 409; log + notification `booking_updated`; **ไม่ส่ง LINE ลูกค้า**, ไม่สร้าง payment เพิ่ม (เก็บเงินส่วนต่อที่หน้าร้าน). UI = ปุ่ม `+30 นาที` / `+1 รอบ` ใน `BookingEditDrawer` ผ่าน `useConfirm`
- ย้ายคิว (PATCH move) คงความยาวเดิมของคิว (`bookingDurationMinutes`) ไม่รีเซ็ตเป็น duration ของบริการแล้ว
- `end_time` ใน `/book` และ `/api/bookings` POST คำนวณด้วย string (`bookingEndTime`) ไม่ใช้ `Date#getHours()` ที่อ่าน timezone ของ server
- Pure helpers + vitest: `src/lib/booking/multi-slot.ts` (`maxSlotCount`, `minSlotCount`, `isSlotCountAllowed`, `bookingEndTime`, `consecutiveSlotsOpen`, `maxOpenSlotCount`, `nextSlotSelection`, `selectedSlotTimes`, `bookingDurationMinutes`, `isExtendableStatus`)
- Not done: ลูกค้าต่อเวลาเองใน LIFF, จ่ายเงินส่วนต่อออนไลน์, multi-slot สำหรับบริการไม่ผูก resource, chatbot ยังจองได้ทีละรอบ

## Time-range Price + Consecutive Discount (2026-11-16, Professional+)

**Owner switch `shops.pricing_enabled` (default off, 2026-11-16)** at the top of the price card on `/portal/resources` (`ResourcePriceRulesCard`, `PATCH /api/shop-display-settings { pricing_enabled }`, ON needs Professional+ = 402, OFF asks `useConfirm`). Off = editor hidden (service drawer shows an info alert), `/meta` sends no pricing, `/book` + `/api/bookings` price the old way; stored rules/discount stay. Read via `isPricingEnabled` (`display-settings.ts`, vitest; error = on, so nothing changes before the migration). Migration `202611160006_shop_pricing_enabled.sql` turns it on for shops that already have an active rule or a discount

One engine `quoteOrder` (`src/lib/pricing/quote.ts`, pure + vitest) prices every order: LIFF summary, `/book`, `/api/bookings` POST, portal create drawer, re-price after partial cancel. **No rules / plan below Professional = the old price exactly** (resource `unit_price` when > 0, else `services.price`, × slots)
- `service_price_rules` (migration `202611160002_service_price_rules.sql`, **run before deploy**; not run = old price everywhere, editor says ยังไม่พร้อม): `service_id`, optional `resource_id` / `branch_id` / `weekday`, `time_from`–`time_to` (exclusive, `00:00` = end of day), `price`. A slot is priced by its **start time**; most specific wins (resource > branch > weekday), overlap in the same tier refused 400 `rule_overlap`. A rule beats the resource price
- Consecutive discount `services.consecutive_discount_type` (`amount|percent`) + `_value`: a slot that starts when the previous slot of the same order on the same resource (same day) ends is discounted **once** (500, 450, 450 …), on that slot's own band price, floor 0. Works across multi-pick queues and inside `slot_count`
- `bookings.price_amount` + `price_breakdown` (v1: per-slot base/discount/price, `unit_minutes`, discount in force) written at insert when the schema is in. Customer cancels part of an order → `rebalanceOrderAfterCustomerCancel` re-prices the rest from the stored bases (`requoteStoredOrder`): the queue that lost its predecessor goes back to full price; rule edits after booking do not change it. Orders without stored prices keep the proportional rule
- Multi-pick: each queue now uses **its own** resource price (was the first queue's resource for all)
- Editor `ServicePriceRulesEditor` (`src/components/forms/service-price-rules-editor.tsx`) in the service drawer (existing services) and on `/portal/resources` (`ResourcePriceRulesCard`: pick a service, same editor and same rules), saves separately, live example. `/meta` sends `pricing` (per service id, `{}` below Professional) → LIFF `LiffPriceBands` under the time grid + summary "08:00 500 · 09:00 450 (ต่อเนื่อง −50)"; `/book` response `price`
- Loaders `src/lib/pricing/pricing-server.ts` (`loadServicePricing`, `loadShopPricingForMeta`, defensive); plan `planAllowsPricing`
- Not done: staff move / extend do not re-price (`price_amount` kept), price in LINE Flex, chatbot slot list prices, holiday-specific prices, reports still read service price for revenue estimate except the automation ROI (uses quote when ruled)

## Prepaid Hour Packages (2026-11-16, Professional+)

Shop sells hours ahead (e.g. 10 ชม. 4,500 บาท, valid 90 days); bookings deduct minutes. Migration `202611160003_customer_packages.sql` (**run before deploy**; not run = package UI says ยังไม่พร้อม / hidden in LIFF, booking unaffected, refund calls no-op)
- Tables: `credit_packages` (template: `credit_minutes`, `price`, `valid_days` null = no expiry, `service_ids` null = all, `usage_windows` jsonb `[{weekday,time_from,time_to,rate}]`, `sell_online`), `customer_packages` (snapshot of the template + `remaining_minutes`, `expires_on` inclusive Bangkok, status `pending_payment|awaiting_verification|active|rejected|cancelled`, source `staff|liff`), `package_ledger` (append-only `grant|redeem|refund|adjust|void`), `package_slips`, `bookings.package_id/package_minutes/package_refunded_at`. RLS select-only; writes via service role; balance only through security-definer RPCs (row lock): `redeem_customer_package`, `refund_customer_package_booking` (once per redeem), `reredeem_customer_package_booking` (restore), `adjust_customer_package`, `activate_customer_package` (balance = total, expiry from activation day)
- Deduction: per slot `ceil(slot minutes × rate)` of the first usage window covering the slot start (day-specific window first); no windows = any time ×1; slot outside every window = package cannot pay (409 `package_not_covered`). Rules + vitest `src/lib/packages/rules.ts`
- Pay with package: LIFF `LiffPackagePayPicker` (shows minutes needed / left) → `/book` `customer_package_id` (needs verified LINE; checked before insert by `planPackageCharge`, deducted after insert by `redeemPackage`; race lost = whole order withdrawn, 409 `package_insufficient`). No payment, no hold. Staff `/api/bookings` POST accepts `customer_package_id` too
- Refund: customer cancel (`cancelBookingByCustomer`), staff cancel status, staff delete → `safeRefundPackageForBooking`. **no_show = no refund**. Restore (`กู้คิวกลับ`) re-deducts first, 409 when not enough
- Sell (3A): `/portal/packages` "ขายแพ็กเกจที่ร้าน" (cash/transfer received → active now, LINE text to the customer). Buy online (3B): LIFF member tab `LiffPackagesPanel` → `/packages/buy` → shop PromptPay QR → slip upload → staff approve/reject in the package drawer (LINE text to the customer). Templates + sold packages + ledger at `/portal/packages` (`src/components/packages/`)
- Plan: selling needs Professional+ (`planAllowsPackages`); packages already sold stay usable after a downgrade
- Load (booking rush): opening LIFF makes **no package request**. Shop-level data (catalog, masked payee, plan, owner switch) rides `/meta` as `packages` (`loadShopPackagesPublic`, cached with meta, only read when `shopUsesPackages` or the switch is on); the caller's packages ride `/me` as `packages` (one indexed read, skipped via cached flag `packages-flag:{shop}` 60 s for shops that never used packages). LIFF combines both with `composeLiffPackages` (`src/lib/packages/liff-view.ts`, vitest) — the same rule `/packages` uses; `/packages` is called only to refresh after a purchase, slip upload or package booking. Section renders only when there is something to show. Owner switch `shops.liff_show_packages` (migration `202611160004_liff_show_packages.sql`, default off; card `LiffPackagesVisibilityCard` on `/portal/packages`) = always show the section, empty state "ยังไม่มีแพ็กเกจ" (Professional+; not run = off, saving fails). Template / switch writes invalidate `meta:` + `packages-flag:`
- Not done: slip auto-verify for package slips, Omise / deeplink purchase, expiry reminders, package revenue in reports, refund policy per package (always refunds on cancel), customer page link to packages, untested against a real LINE OA / DB

## Customer Memo Name — ชื่อจำ (2026-12-08)

`customers.memo_name` (≤60) = a name **staff** give a customer to find the person again. Why: at vspin 565 of 672 customers carry their LINE display name as `full_name`, 352 have no phone, 178 a nickname, so staff could not find the right person when selling a package
- Not the nickname: `nickname` is set by the customer in LIFF and shown on the queue display; `memo_name` is written by staff only and **never sent to the customer** (no LIFF, LINE, signage, public route). Keep it that way
- Migration `202612080001_customer_memo_name.sql` (**run before use**; read defensively via `isMissingMemoNameError` → retry without the column: not run = portal as before, saving a memo name returns 503 "ยังใช้ชื่อจำไม่ได้")
- Edit: `/portal/customers` column "ชื่อจำ" (click to type, Enter / blur saves, `MemoNameCell`) + the customer form; sell dialog on `/portal/packages` (field under the picked customer)
- Sell-package picker (`customer-packages-card.tsx`): option = LINE photo, memo name / name (nickname), phone, LINE display name, chip "LINE" / "ไม่ผูก LINE"; picking a customer without LINE shows a warning (the package cannot be seen or used in LINE)
- Helpers + vitest `src/lib/booking/customer-label.ts` (`normalizeMemoNameInput`, `memoNamePatch`, `customerPickLabel`, `isMissingMemoNameError`)
- Not done: memo name on booking screens (queue board, bookings list, create drawer search), search by current LINE display name, "customers with a queue today" first in the picker, merging duplicate customers

## Cancellation Policy + Customer Credit (2026-12-09)

Owner switch `shops.cancel_policy_enabled` (default **off** = everything as before) + `cancel_cutoff_hours` (0–168, default 4) on `/portal/payment-settings#cancel-policy` (`CancelPolicyCard`, `PATCH /api/shop-display-settings { cancel_policy_enabled, cancel_cutoff_hours }`, all plans). Migration `202612090001_cancel_policy_credit.sql` (**run before use**, additive; not run = policy reads off, balances 0, grants no-op, card says ยังไม่พร้อม, saving 503 `cancel_policy_not_ready`)
- **Rule** (one function, `decideCancelOutcome` in `src/lib/booking/cancel-policy.ts`, pure + vitest). Customer cancels (LIFF / LINE postback) a queue the policy covers: at or before `start − cutoff` (Bangkok) → paid with money = **store credit** equal to the queue's value (`bookings.price_amount`, fallback share of the order payment), never cash; paid with a package = minutes back; slip not approved yet = `credit_pending`, granted when the slip is approved. Later than that → `forfeit`: still cancellable, nothing back, and the customer must confirm (LIFF 409 `code: cancel_late` → re-send `accept_forfeit: true`; LINE replies `bookingCancelLateFlex`, its button posts `confirm=1`). Unpaid queue = plain cancel at any time
- The policy covers only queues **created after** it was switched on (`shops.cancel_policy_enabled_at`, stamped on off → on). Older queues and shops with the switch off keep the old behaviour: package minutes always go back, money is left to the shop (`payment_amount_check` notice)
- **Staff cancel** is not bound by the deadline: the portal asks `/api/bookings/cancel-preview` and, when there is something to give back, shows `useCancelRefundChoice` (`src/components/bookings/cancel-refund-dialog.tsx`: ยกเลิกและคืน / ยกเลิก ไม่คืน); `PATCH /api/bookings { status: 'cancelled', refund }` (default true). Staff delete = refund true. `no_show` and payment-expiry never give credit for money (credit that paid part of an expired order is returned)
- **Credit**: `customers.credit_balance` (baht, per shop) + append-only `customer_credit_ledger` (`grant|redeem|reverse|adjust`), changed only by security-definer RPCs with a row lock on the customer (`redeem_customer_credit`, `grant_booking_cancel_credit` once per booking, `reverse_booking_cancel_credit`, `adjust_customer_credit`); RLS select-only. Server helpers `src/lib/credits/credits-server.ts` (`getCancelPolicy`, `planBookingCancel` → `settleBookingCancel`, `redeemCredit`, `grantPendingCancelCredits`, all defensive). No expiry, 100 % of the queue value
- **Paying with credit**: LIFF order step shows "เครดิตของคุณ" (switch on by default) → `/book` `use_credit: true` (verified LINE only, not with a package): `allocateCredit` spends queue by queue, deducted after insert (race lost = order withdrawn, 409 `credit_insufficient`), the rest goes through the normal payment (`amountDue`); fully covered = no invoice, no hold. `bookings.credit_amount` per queue. Cancelling such a queue in time returns the credit part + the money part as credit; an order whose money part was never paid returns the credit part at any time. Partial cancel of an unpaid order subtracts the credit of the remaining queues (`rebalanceOrderAfterCustomerCancel`), and confirms the rest when credit covers it
- **Restore** (`กู้คิวกลับ`, late-slip auto-restore) takes the cancel credit back (`reverseCancelCredit`); 409 `credit_insufficient` when the customer already spent it
- Which queue carries an order's money: the queue itself, `payment_hold_booking_id`, or — the hold id is cleared on payment — the `payment_hold_released` log of the queue (`planBookingCancel`)
- **Customer sees the terms**: `/meta` `shop.cancel_policy` → LIFF order step + success screen (under "กรุณามาก่อนเวลาประมาณ 10 นาที") and the LINE confirm card (`bookingConfirmFlex` `cancelNotice`), text from `cancelPolicyNotice` — only when the order was paid with money / credit / a package; a queue booked inside the cutoff says so. The wording is "เครดิต", never "คืนเงิน". `/me` sends `credit_balance`; member tab shows "เครดิตของฉัน"
- Portal: `/portal/customers` wallet action → `CustomerCreditDialog` (balance, ledger, adjust)
- Not done: credit expiry, percentage refund, policy per service / branch, cash refund through Omise, credit for F&B or package purchase, staff booking (`/api/bookings` POST) paid with credit, a slip rejected after a `credit_pending` cancel that also used credit (adjust by hand), mobile app late-cancel confirm (it shows the 409 message), credit liability report. Untested against a real DB / LINE OA

## Daily Booking Limit (ลูกค้าจองได้วันละ 1 คิว)

Opt-in ต่อร้าน `shops.one_booking_per_day` (default false) — switch อยู่หน้า `/portal/services` ผ่าน `PATCH /api/shop-display-settings` (ทุก key optional, เขียนเฉพาะที่ส่งมา); migration `202609220002_daily_booking_limit.sql` (**must run before deploy** — app อ่าน flag ผ่าน `isOneBookingPerDay` แบบ defensive จึงไม่พัง แต่ trigger กัน race ต้องมี)
- ขอบเขต **ทั้งร้าน** (ไม่ว่าบริการไหน) key = `bookings.customer_id`; นับทุกสถานะยกเว้น `cancelled`/`no_show` (completed ยังนับ — เหมือน slot capacity)
- บังคับ **เฉพาะลูกค้าจองเองผ่าน LIFF** — `/api/public/shop/[shopKey]/book` count ก่อน insert → 409 `{ error, code: 'daily_limit' }`; DB trigger `enforce_daily_booking_limit` (advisory lock ต่อ shop+customer+วัน) เป็น backstop กัน 2 device/double-tap, raise `daily_limit` → route map เป็น 409 เดียวกัน
- Trigger ข้ามแถวที่ `created_by is not null` (portal staff = override ได้ตั้งใจ) และ `is_demo` — `/api/bookings` POST ไม่มี check นี้
- Pure helpers + vitest: `src/lib/booking/daily-limit.ts` (`countsTowardDailyLimit`, `findSameDayBooking`, `dailyLimitMessage`, `isDailyLimitDbError`); `/meta` ส่ง `shop.one_booking_per_day` ให้ LIFF เตือนใต้วันที่ + ปิดปุ่มยืนยันจาก `[...upcoming, ...history]` (`upcoming` ไม่มี completed จึงต้องรวม history)

## Advance Booking Window (จำกัดระยะจองล่วงหน้า)

Opt-in **ต่อสาขา** ตั้งที่ฟอร์ม `/portal/branches`; migration `202609290002_branch_booking_window.sql` (**must run before deploy** — flow จองอ่านผ่าน helper แบบ defensive จึงไม่พัง แต่บันทึกสาขาจาก portal จะ error เพราะฟอร์มส่ง 2 column นี้)
- `branches.booking_advance_window` = ระยะเลื่อนตามวัน รหัส `<จำนวน><d|w|m>` เช่น `1w`, `1m`, `3m` (CHECK constraint); เดือนนับ **ตามปฏิทิน** (29/09 + 1 เดือน = 29/10, 31/01 + 1 เดือน = วันสุดท้ายของ ก.พ.) ไม่ใช่ 30 วัน
- `branches.booking_open_until` = วันสุดท้ายที่จองได้แบบตายตัว
- ตั้งทั้งคู่ = ใช้วันที่ถึงก่อน; `NULL` ทั้งคู่ = ไม่จำกัด (พฤติกรรมเดิม); วันสุดท้าย **จองได้** (inclusive)
- บังคับ **ทั้งลูกค้าและ staff** (ไม่มี override ต่างจาก slot capacity / daily limit): `/api/public/shop/[shopKey]/book`, `/api/bookings` POST และ PATCH (เฉพาะเมื่อย้าย **วัน** — เปลี่ยนเวลา/คนในวันเดิมไม่ตรวจ) คืน 400 `{ error, code: 'beyond_booking_window' }`. ไม่มี DB trigger (ไม่มี race ให้กัน)
- `/slots` คืน `meta.reason: 'beyond_window'` + `meta.max_date` และข้าม slot lookup; `/meta` ส่ง `branches[].max_booking_date` (คำนวณฝั่ง server ด้วยวัน Bangkok) ให้ LIFF ตั้ง `max` ของช่องวันที่ก่อนโหลด slot ครั้งแรก
- Pure helpers + vitest: `src/lib/booking/booking-window.ts` (`resolveMaxBookingDate`, `advanceWindowEnd`, `addCalendarMonths`, `isBeyondBookingWindow`, `bookingWindowMessage`, `getBranchBookingWindow`, `getShopBookingWindows`, `ADVANCE_WINDOW_OPTIONS`)
- `SimpleCrud` column `type: 'select'` (+ `options`) และ `optional: true` (ไม่บังคับกรอก) เพิ่มมาพร้อมฟีเจอร์นี้
- Portal: `BookingCreateDrawer` ตั้ง `max` ช่องวันที่ตามสาขาที่เลือก; `BookingMoveDialog` (รับ prop `branches`) ขึ้น error + ปิดปุ่มเมื่อย้ายไปวันที่เกิน — คำนวณจาก `/api/branches` (`select *`) ด้วย `resolveMaxBookingDate`
- Chatbot (`ask_available_slots`) ตอบ `bookingWindowMessage` แทนรายการเวลาเมื่อวันที่ถามเกิน window; `/api/available-slots` คืน `data: []` + `meta.reason: 'beyond_window'`
- Not done: ยังไม่มี integration test ของ route; ยังไม่ได้ทดสอบกับสาขาที่ตั้ง window จริง (ทุกสาขาใน DB ยังเป็น NULL)

### เปิดจองตั้งแต่วันที่ (2026-10-16)

`branches.booking_open_from` (migration `202610160001_branch_booking_open_from.sql`, **must run before deploy** — ฟอร์มสาขาส่ง column นี้) = **วันแรกที่จองได้** (ขอบล่างของ `booking_date`) คู่กับ `booking_open_until` เป็นช่วงตายตัว เช่น ร้าน SHOP-PDCLSQ "เปิดจอง 23–25" = ลูกค้าจองได้ตั้งแต่วันนี้ แต่เลือกได้แค่ 23, 24, 25. `NULL` = ตั้งแต่วันนี้. DB CHECK + zod refine: `booking_open_from <= booking_open_until`. (เคยลองความหมายแบบ "วันที่เริ่มรับจอง / pre-sale" แล้ว user ยกตัวอย่างชัดว่าต้องการขอบล่าง จึงเปลี่ยนในวันเดียวกัน)
- Helper: `resolveMinBookingDate(today, settings)` คืน from เฉพาะเมื่อ > วันนี้ (ไม่งั้น null — กฎวันผ่านแล้วคุมเอง), `isBeforeBookingWindow`, `bookingWindowStartMessage(min, max?)` ("เปิดจองเฉพาะวันที่ 23 ต.ค. ถึง 25 ต.ค. 2569" / "เปิดจองตั้งแต่วันที่ …"); ใช้ code เดิม `beyond_booking_window`
- บังคับทั้งลูกค้าและ staff เหมือน window เดิม: `/api/public/shop/[shopKey]/book`, `/api/bookings` POST และ PATCH (เฉพาะย้าย**วัน**) 400; `/slots` + `/api/available-slots` คืน `data: []` + `meta.reason: 'before_window'` + `meta.min_date`; chatbot ตอบข้อความช่วง; `/meta` ส่ง `branches[].min_booking_date`; `/bookable-days` ส่ง `min_date` (holiday query เริ่มที่ min)
- LIFF: `BookableDayRules.minDate` — ปฏิทินไม่โชว์วันก่อน from, `firstBookableDay` / `bookableMonths` เริ่มจาก from; caption ใต้ปฏิทิน "เปิดจองวันที่ A ถึง B"; fallback native input ตั้ง `min`
- Portal: `BookingCreateDrawer` ตั้ง `min` ช่องวันที่ + helper text ช่วง; `BookingMoveDialog` error + ปิดปุ่มเมื่อย้ายไปวันก่อน from
- Not done: ยังไม่ได้ทดสอบกับสาขาจริง (SHOP-PDCLSQ ยังไม่ได้ตั้งค่าใน DB)

## LIFF ปฏิทินแสดงเฉพาะวันที่จองได้ (2026-09-29)

ลูกค้า **ไม่เห็นวัน** ที่จองไม่ได้ — กันลูกค้างง. **ช่วงเวลา** ยังแสดงครบแบบ disabled เหมือนเดิม
- **วัน**: ช่องวันที่ native ถูกแทนด้วย `LiffDateCalendar` (`src/components/line/liff-date-calendar.tsx`, ปฏิทินรายเดือน อาทิตย์ขึ้นก่อน). วันที่ผ่านแล้ว / เกิน booking window / weekday ที่ไม่มี `working_hours` active / วันหยุด = ช่องว่าง; เดือนที่ไม่มีวันจองได้เลยถูกข้าม. สาขาไม่จำกัดระยะ = เลื่อนได้ 12 เดือน (`UNLIMITED_HORIZON_MONTHS`) — เป็นขีดของ **ปฏิทิน** เท่านั้น server ไม่ได้บังคับ
- กฎมาจาก `GET /api/public/shop/[shopKey]/bookable-days?branch_id=` → `{ today, max_date, open_weekdays, holidays }` (scope `branch_id` หรือ null เหมือน `/slots`); โหลดใหม่ทุกครั้งที่เปลี่ยนสาขา แล้วเลื่อน `date` ไปวันแรกที่จองได้ถ้าวันเดิมไม่อยู่ในปฏิทิน. โหลดไม่สำเร็จ → fallback เป็นช่องวันที่ native (server ยังตรวจ)
- **เวลา**: ไม่เปลี่ยน — grid วาดทุก slot, เต็ม = สีเทา "เต็ม N/N", ผ่านแล้ว = เส้นประ, กดไม่ได้. เคยลองซ่อน slot ที่จองไม่ได้แล้ว user ให้กลับเป็น disabled (2026-09-29) อย่าซ่อนอีก
- วันที่ **คิวเต็มทั้งวัน** ยังแสดงในปฏิทิน (ปฏิทินไม่รู้ occupancy)
- Pure helpers + vitest: `src/lib/booking/bookable-days.ts` (`isDayBookable`, `firstBookableDay`, `bookableMonths`, `buildMonthGrid`, `calendarEndDate`, `formatThaiMonthTitle`)
## Booking Rush Protection (2026-10-22)

เหตุ: ร้านประกาศเปิดจอง 19:00 ลูกค้ารีเฟรช LIFF รัว ~1M request → Supabase ล่ม (1 refresh เคย = ~23 Supabase calls, 2 writes)
- **Cache** `src/lib/cache/kv.ts` `cached(key, { ttlSeconds }, loader)`: memory ต่อ instance → Upstash Redis REST (optional, `UPSTASH_REDIS_REST_URL/TOKEN`, ไม่มี dependency ใช้ `fetch`) → loader; coalesce miss พร้อมกันเป็น loader เดียว, loader พัง = เสิร์ฟค่าเก่า (stale), Redis timeout 150ms + circuit breaker 30s — **Redis ล่มต้องไม่ทำให้ request พัง**. loader ต้อง throw เมื่อ query error (ห้าม cache ค่าว่างจาก error). `invalidateCache([...])` รับ prefix `*` (memory เท่านั้น)
- Keys: `shop:{shopKey}` 60s (`resolveShopCached`), `meta:{shopId}` 30s, `bookable-days:{shop}:{branch}` 60s, `slots:{shop}:{branch}:{service}:{date}:…` 3s (ลบ prefix หลัง `/book` สำเร็จ), `release:{shopId}` 15s, `liff-channels:{shopId}` 60s, `liffsub:{shop}:{sha256(token)}` ≤600s/≤token exp. `/api/branches` POST/PATCH ลบ `release`/`meta`/`bookable-days`; settings อื่นรอ TTL (≤ ~45s รวม CDN)
- **CDN**: `/meta`, `/bookable-days`, `/slots` ส่ง `Cache-Control: s-maxage` (`src/lib/cache/http.ts`) — ห้ามใส่ข้อมูลรายลูกค้าใน response เหล่านี้
- **Rate limit** `src/lib/security/rate-limit.ts`: Redis (fixed window) → memory เมื่อ Redis error (**ไม่ตก DB**); ไม่ตั้ง Redis = limit เดิมยังใช้ RPC `hit_rate_limit`, limit `noDb` (`liffRead`, `liffIp`) ใช้ memory. `/me` + `/book` key ด้วย `liffSubject` (hash ของ id_token) + `liffIp` 600/min กัน CGNAT มือถือ 429 ปลอม. 429 มี `code: rate_limited`, `retry_after`
- `/me` view mode อ่าน `line_users` ก่อน เขียนเฉพาะเมื่อ display name/รูปเปลี่ยน
- **`/book` guards** `src/lib/security/request-guard.ts`: `acquireSeat('book:{shop}', 20)` เกิน = 503 `code: busy`; `idempotency_key` (client ส่งต่อการกด 1 ครั้ง) → `pending` = 409 `busy`, สำเร็จแล้ว = replay response เดิม 10 นาที; Google Calendar sync ย้ายไป `after()`
- **ห้องรอ** `branches.booking_release_at timestamptz` (migration `202610220001`, **run before deploy** — ฟอร์มสาขาส่ง column นี้; flow จองอ่านแบบ defensive): ฟอร์ม `/portal/branches` ช่อง `type: 'datetime'` (SimpleCrud ใหม่, เวลาไทยเสมอ `bangkokLocalToIso`). ก่อนเวลา: LIFF โชว์นับถอยหลัง (offset จาก `/api/public/time`), ไม่โหลด slot/ไม่ให้จอง, ถึงเวลาสุ่มรอ 0–5s (`releaseJitterMs`) ก่อนโหลด; `/slots` + `/book` ตอบ 400 `code: not_released`. `/me` ยังโหลดตามปกติ. Helpers + vitest: `src/lib/booking/booking-release.ts`
- LIFF client: `fetchJsonWithBusyRetry` (`src/lib/line/liff-fetch.ts`) retry 429/5xx/network เอง (backoff ×2 cap 15s + jitter) พร้อมข้อความ "ไม่ต้องรีเฟรช"; `/book` network error ไม่ค้าง loading แล้ว
- เลขคิว: migration `202610220002_queue_number_counter.sql` เปลี่ยน `assign_queue_number` จาก `count(*)` ทั้งวันเป็น counter row `queue_counters` (UPDATE … RETURNING), seed จากจำนวนแถวเดิมของวัน — format/unique index เดิม; รันตอน live ได้
- Load test: `scripts/load/liff-rush.k6.js` (staging เท่านั้น)
- Not done: sessionStorage cache ฝั่ง LIFF, รวม query `shops` ใน `/meta` (cache แทนแล้ว), `payment/status` polling ยังไม่ผ่าน cache, invalidate meta จาก settings/services routes

## Customer Automations (2026-10-23, rule-based, no LLM)

Two LINE automations that bring customers back, both **default off**, set at `/portal/line-settings#automation` (`AutomationSettingsCard`) via `/api/automation`. Migrations `202610230001_customer_automations.sql` + `202610230002_customer_automations_cron.sql` (**run before use** — app reads the columns defensively: not run = automations off, settings save returns 400)
- **Follow-up (all plans)**: after a queue becomes `completed` (`bookings.completed_at` stamped by DB trigger `stamp_booking_completed_at`, every path) + `shops.followup_delay_minutes` → `followupThanksFlex` (review button when `shops.google_review_url` https, "จองครั้งถัดไป" LIFF booking tab). Claimed via `bookings.followup_sent_at` (one per booking, also unique index); a failed push is recorded and **not retried**; older than delay + 24 h = skipped. Old completed rows (NULL `completed_at`) never get one
- **Win-back (Professional+, `planAllowsWinback`)**: daily; per customer the median gap between completed visits (≥2 visits, else `shops.winback_default_days`), clamped 7–120 days, + grace max(3, 25%). Skip: has an upcoming queue, last visit > 180 days, any win-back attempt in 30 days, no LINE user. Longest overdue first. Rules in `src/lib/automation/visit-interval.ts` (`decideWinback`); history loader `customer-history.ts` (paged, tenant + `is_demo=false`)
- **Cap**: both share `shops.automation_monthly_cap` (default 300), Starter ceiling 100 (`effectiveAutomationCap`), counted from `automation_sends` `status=sent` since Bangkok month start — every push spends the shop's own LINE OA quota. Unknown usage = send nothing
- **ROI**: `/book` `after()` → `safeRecordAutomationConversion` credits the latest unconverted send to the same customer within 14 days (`pickAttributableSend`), `revenue_estimate` = service price × queues. Estimate, labelled "≈" in UI
- **Upsell**: dashboard `AutomationRoiCard` shows ROI, or for Starter the real overdue count + baht as a locked card → `openUpgrade('automation')`; `/api/automation` GET creates a `quota_80` `upgrade_requests` lead once per month at ≥80% of the monthly booking quota
- Senders `src/lib/line/notify-automation.ts` (`safeSendFollowup`, `safeSendWinback`, never throw, record every attempt); Flex in `messages-automation.ts`; vitest in `src/lib/automation/automation-rules.test.ts` + `src/lib/line/notify-automation.test.ts`
- Not done: `ref` param on the LIFF link (attribution is time-window only), customers page "เลยกำหนด" badge, weekly owner digest, RFM segments, no-show risk → deposit, waitlist. Untested against a real LINE OA

## Shop Showcase บนหน้าแรก (2026-10-27)

ร้านยินยอม (PDPA แยกจาก terms, ไม่ติ๊กไว้ก่อน) ให้แสดงชื่อ/โลโก้/ประเภท/พื้นที่/คำรีวิว/ปุ่มจองบน `/` — ช่องที่ `/register` และการ์ด `ShowcaseSettingsCard` ที่ `/portal/settings#showcase`; super_admin ตรวจที่ `/portal/shop-showcase`
- Migration `202610270001_shop_showcase.sql` (**run before use** — app อ่านแบบ defensive: ไม่รัน = หน้าแรกไม่มี section, การ์ดขึ้น "ยังไม่พร้อม", สมัครไม่พัง). `shop_showcase` RLS select-only (`can_access_shop`) — **เขียนผ่าน service role เท่านั้น** กันร้านตั้ง published เอง; `shop_showcase_events` = หลักฐาน consent/revoke/review (append-only)
- สถานะ `draft → pending → approved | rejected`, ถอน = `revoked`. หน้าแรกแสดงเมื่อ `consent && published_at` และใช้ `published_quote` (snapshot ตอนอนุมัติ) — แก้คำรีวิวหลังอนุมัติต้องส่งตรวจใหม่ ระหว่างนั้นข้อความเดิมยังแสดง; reject ของการส่งซ้ำคงของเดิม, `unpublish` เอาออก. ถอนความยินยอม = ล้าง snapshot + featured ทันที
- Rules + vitest: `src/lib/showcase/showcase-rules.ts` (`applyOwnerPatch`, `applyAdminAction`, `toPublicShowcaseCard` กรองช่องที่ร้านปิดฝั่ง server, logo https เท่านั้น, ลิงก์จองผ่าน `resolveCustomerLiffUrl` tab booking); server `showcase-server.ts` (`loadPublicShowcase` cache `showcase:public` 60s, error = `[]`; `invalidatePublicShowcase` ลบ cache + `revalidatePath('/')`). `/` เป็น `revalidate = 300`
- Landing: `ShopShowcaseSection` (`landing-shop-showcase.tsx`) แถบโลโก้ทุกร้าน + การ์ดรีวิว ≤6 (featured ก่อน) — ไม่มีร้าน = ไม่ render เลย, ห้ามใส่ข้อมูลตัวอย่าง. `testimonials` ตัวอย่างเดิมใน `content.ts` ถูกลบแล้ว
- เกณฑ์ช่วยตรวจ (ไม่บังคับ): เชื่อม LINE, คิวจริง ≥ 20, ไม่อยู่ demo mode (`showcaseEligibility`); ร้าน demo mode ถูกกรองออกจากหน้าแรกเสมอ
- Banner ชวนร้านเดิม `ShowcasePromptBanner` (ใน `portal-frame`, ใต้ demo banner) ขึ้นครั้งเดียวต่อร้าน: เฉพาะ `shop_owner` (ไม่ใช่ super_admin), ไม่ใช่ demo mode, ยังไม่ยินยอม/ไม่เคยถอน และ `shop_showcase.prompt_dismissed_at` ว่าง (`shouldShowShowcasePrompt`). กด "ดูรายละเอียด" หรือ "ไม่สนใจ" / ✕ = `PATCH /api/shop-showcase { dismiss_prompt: true }` เก็บใน DB ไม่ใช่ localStorage
- `SHOWCASE_CONSENT_VERSION` ต้อง bump เมื่อแก้ข้อความยินยอม (ตอนนี้แค่บันทึก ไม่บังคับยืนยันใหม่)
- Not done: สิ่งจูงใจ (ส่วนลด/โควตา — รอ management), กรองตามประเภทในหน้า use case, หน้า `/en`, public API route, บังคับยืนยันใหม่เมื่อ version เปลี่ยน

## Signage from Google Sheet (add-on, 2026-11-04)

Paid add-on (`shop_addons.addon_key = 'sheet_signage'`, sold outside the plans, switched on by super_admin) for shops that run their queue in a Google Sheet — first customer a veterinary hospital, 1 branch, one sheet for every day, no LINE. The sheet **only feeds the queue display**: nothing is written to `bookings`, so LIFF, LINE, quota, reports and cron never see it
- Migration `202611040001_signage_sheet_addon.sql` (`shop_addons`, `signage_sheet_sources`; RLS select-only, writes via service role). **Not run = everything as before** (lookups return null, card says "ยังไม่พร้อม")
- Switch: `/api/public/shop/[shopKey]/display` and `/api/queue-display` call `resolveSheetSignageSource` (add-on live today via `isAddonActive` + scope source `enabled`; branch row, else shop-wide row). Null = the booking feed, unchanged. Sheet rows go through the same `buildSignageData`, so every template works
- Read: platform service account (`GOOGLE_SHEETS_SA_EMAIL` / `GOOGLE_SHEETS_SA_PRIVATE_KEY`, JWT signed with node `crypto`, no googleapis), shop shares the sheet as viewer — never "publish to web" (owner names/phones, PDPA). `src/lib/signage/sheet/google-sheets.ts` (`SheetReadError` codes `not_configured|not_shared|not_found|bad_tab|google_error`)
- Cache: parsed feed `sheet-signage:{sourceId}:…:{today}` 10 s (stale 10 min when Google fails), source lookup `sheet-source:{shop}:…` 30 s on the TV route. ~6 Sheets reads/min per source whatever the TV count; project quota is 300/min, so past ~40 live sources move to an Apps Script push (Phase 2)
- Parser (pure + vitest) `src/lib/signage/sheet/parse-rows.ts`: headers by name (`SHEET_HEADER_ALIASES`, any order), `สถานะ` required + one of `เลขคิว|ชื่อสัตว์|ชื่อเจ้าของ`; date column = today only (D/M/Y, Buddhist year ok), no date column = every row; status words `SHEET_STATUS_ALIASES` (blank = รอ, ยกเลิก dropped); pet name → `customers.nickname` with species emoji, owner → `full_name`; `ฉุกเฉิน` → `priority: 'emergency'` (front of the waiting line via `byQueueOrder` in `normalize.ts`, 🚨, "ฉุกเฉิน · " on the service); `เวลาเรียก` → `called_at`. The phone column is never read
- Portal: `SheetSourceCard` (`src/components/signage/sheet-source-card.tsx`) above the designer on `/portal/queue-display`, rendered **only when the add-on is live** for the shop (not migrated / not bought / expired = nothing, no teaser); designer shows an info/error alert when the scope reads the sheet. Template `public/templates/vet-queue-sheet-template.csv`, guide + `onEdit` Apps Script (stamps เวลาเรียก) at `public/docs/sheet-signage-guide.html`
- Not done: Apps Script push / instant ping, custom column mapping UI, "last updated" badge on the TV when serving stale data, two-way sync with LIFF bookings, add-on billing. Untested against a real Google service account

## Customer Mobile App (`mobile/`, 2026-11-13)

Expo SDK 58 / React Native app for customers (iOS + Android), separate from the web: own `package.json`, excluded in root `tsconfig.json` and `.vercelignore`. Details in `mobile/README.md`
- Sign-in = LINE Login SDK (`@xmartlabs/react-native-line`) on the platform channel `LINE_LOGIN_CHANNEL_ID`; the app sends `id_token` + `line_user_id` to the **unchanged** `/api/public/shop/[shopKey]/*` routes (`resolveLiffCaller` accepts it via the platform channel id). No server code, no migration
- `will_echo: false` on `/book` → the server pushes the LINE confirm as for an external browser; notifications stay on LINE
- Shops on their own LINE provider get a different user id from the app, so their LIFF history is not visible in the app (per-shop link needs `/api/app/*`, not built)
- `mobile/src/lib/calendar.ts` / `booking-status.ts` copy rules from `src/lib/booking/bookable-days.ts` / `status-flow.ts` — change both together

## Landing Page v2 (`/`, 2026-11-10)

Rebuilt from the GSC baseline (63 clicks / position 14.8 for `/`, 0 clicks on "ระบบจองคิวออนไลน์") and the production audit (whole page was one `'use client'` tree, every section `opacity: 0` until GSAP ran, 4,738-line CSS module, copy promising "มัดจำ" / "24/7" the product does not do)
- `landing-page.tsx` is a **Server Component**; sections in `src/components/public/landing/landing-sections.tsx`, copy + FAQ + tiles in `landing-content.ts` (one source for the page, FAQPage JSON-LD and `llms.txt`), styles in `landing/landing.module.css` (fixed light look, tokens on `.root`). Client islands only: `LandingNavbar`, `LandingLineDemo` (3-tap booking simulation), `LandingLineMoments` + `FlexBubbleCanvas` (the 4 customer cards drawn with `drawFlexBubble` from the **real** builders `bookingConfirmFlex` / `bookingReminderFlex` / `bookingCalledFlex` / `followupThanksFlex`), `LandingRichMenuGallery` (`renderRichMenu(templateForBusiness(type))`), `LandingMotion`
- **Nothing is hidden before JS**: `LandingMotion` sets `data-motion` on the root after hydration and only then does CSS hide `[data-reveal]` blocks not yet on screen; hero uses CSS keyframes. Keep it that way (crawlers, thumbnails, slow phones). No GSAP on `/` any more (still used by signage scenes)
- Order: hero (H1 "ระบบจองคิวออนไลน์ผ่าน LINE OA …", definition paragraph `#definition` = `speakable`) → business strip → 3 steps → 12 business tiles (search phrase as anchor, `/solutions/*` or `/sandbox-demo/<slug>`) → LINE experience → feature bento → rich menu gallery → signage (only dark section, static `signage-tv.webp`, links `/features/queue-display`) → pricing from `pricingPlans` + 4-way comparison table → showcase (hidden when empty) → trust facts + support hours → FAQ (10, search-language) + 3 posts → CTA. Mobile: sticky bottom CTA, images never above the buttons
- Icons: inline SVG `landing-icons.tsx` (no `@mui/icons-material` on `/`). Images: real `public/images/product/*.webp`, hero two with `priority`
- Copy rules: brand is **"QueueBooking"** (not "QueueBooking LINE", not "GoAlong Queue"); payment is **"ชำระค่าบริการล่วงหน้า"** never "มัดจำ" (the product charges the service price; a partial deposit is a separate service); support is **จ-ศ 09:00–18:00 + เหตุล่ม 24 ชม.** (matches the FAQ and the GoAlong SLA). `/features/promptpay-payment` still says มัดจำ in places; not yet rewritten
- New page `/features/queue-display` = the full `DigitalSignageShowcase` (TV + kiosk + tablet) moved off the home page; in sitemap and footer. Root `title` uses `{ absolute }` because it already carries the brand. Organization JSON-LD lives **only** in `layout.tsx` (`@id #organization`, logo, sameAs LINE); `page.tsx` has SoftwareApplication (featureList, screenshot, offers from `pricingPlans`), WebPage (speakable) and FAQPage. Navbar = 5 entries, no dropdown; cookie banner is one short line on phones
- Old `landing-page.module.css` (4,738 lines) still serves navbar / footer / showcase / signage showcase / `sections.tsx`; the home-page-only rules in it are dead and not yet removed
- vitest `landing-content.test.ts` checks FAQ length, tile hrefs exist, post slugs exist, support hours agree. Not done: PageSpeed baseline (API quota), real shops in the showcase, 30-second video (the hero has no play button until one exists), usage numbers from the DB

## SEO: use-case merge, internal links, titles (2026-12-09)

Goal 100 Google clicks/day. GSC had 61 pages indexed and 61 not (mostly discovered / crawled, not indexed): thin and duplicate pages, few inbound links
- **Merged use cases**: `/use-cases/{barber-shop,clinic,nail-salon,restaurant,buffet,meeting-room}` and their `/en/` twins answer **308** to the matching `/solutions/*` page. Map + rules in `src/lib/seo/use-case-redirects.ts` (no `@/` imports: `next.config.ts` `redirects()` reads it); the page also calls `permanentRedirect` as a safety net. Merged slugs are left out of `generateStaticParams` and `sitemap.ts`. **Link with `getUseCaseHref(slug)`**, never a literal `/use-cases/<slug>`
- **Seven use-case pages with their own content** (mobile-repair, car-service, service-center, government, hospital, consulting, installation-team): `src/components/public/use-case-details.ts` (answer, problems, setup steps, one day, "สิ่งที่ระบบยังไม่ทำ", FAQ + FAQPage JSON-LD, `blogMatch`). FAQ must not repeat a sandbox FAQ (vitest). The LIFF booking page shows **no service description**: copy must not promise one
- **Internal links** `src/lib/seo/related-content.ts`: `SOLUTION_TOPICS` (incl. `/features/queue-display`), `SANDBOX_TOPICS` (one per scenario, order matters: narrow topics first), `postsForLanding` / `postsForSandbox` / `postsForTopic` = posts about the page first, padded with general guides from a per-page offset. Components in `related-articles.tsx` (`SolutionRelatedArticles`, `SandboxRelatedArticles`, `TopicRelatedArticles`, `BlogReadNext` also links the matching demo page). vitest: every post is linked from at least one landing page, every landing page shows three posts
- **Titles** `src/lib/seo/page-title.ts`: `fitTitle` (adds " | QueueBooking" only when the whole title stays ≤ 60), `shortPostTitle` (`BlogPost.seoTitle` → full title → part before the colon), `clampDescription` (155). Width = visible characters (`visibleLength` skips Thai marks above / below a consonant). The H1 keeps the long title. vitest fails when a post title passes 60
- Not done: `/contact` has no H1, `www` answers 307 (Vercel domain setting), new `/solutions` pages for types without one, images on sandbox pages, English pages still noindex

## Business Sandbox — 21 types (public + portal, 2026-11-06)

One data source `src/lib/demo/scenarios/` (one file per `BusinessType`, `BUSINESS_SCENARIOS` is a `Record` so a missing type fails to compile): services, resources (`unitPrice`, `serviceKeys`), a day of sample queues, chats, promos, signage template/theme and the SEO copy (`seo.title/description/answer/painPoints/benefits/faqs`). vitest `scenarios.test.ts` checks references, statuses, SEO lengths and that no FAQ question repeats across types
- **Pricing in scenario copy must match the product**: the online charge = service price, or resource `unitPrice` when the service price is 0, per booking. No deposit, no "pay the rest at the shop", never × party size. A "deposit" is modelled as a separate service whose whole price is a booking fee
- **Public** `/sandbox-demo` (picker, ItemList + FAQ JSON-LD) → `/sandbox-demo/[slug]` (21 static pages, `dynamicParams = false`): server-rendered answer-first text, service table, steps, FAQ; JSON-LD WebPage + SoftwareApplication + FAQPage + HowTo built from the same record (`src/lib/demo/scenarios/seo.ts`, vitest); per-type `opengraph-image` / `twitter-image` (Kanit via `src/lib/seo/og-fonts.ts`); listed in `sitemap.ts` and `llms.txt`; linked from `/solutions/*` (`seo.solutionPath`) and `/use-cases/[slug]` (`seo.useCaseSlug`). Bump `SANDBOX_CONTENT_UPDATED` when copy changes
- Widget `BusinessSandbox` (`src/components/sandbox/`, client, no fetch/DB): choose payment on/off → LINE chat with the real rich menu (`templateForBusiness` + `renderRichMenu`) → LIFF built from real `liff-ui` parts + `LiffDateCalendar` → real Flex builders painted by `flex-canvas` → simulated PromptPay / bank app / slip → staff board → real `SignageBoard`. Pure logic + vitest in `src/lib/demo/sandbox-sim/`. Amount 0 skips payment like the real flow
- **Role frames** (2026-11-06): `RolePanel` (`src/components/sandbox/role-panel.tsx`, `ROLE_META`) frames each side — ฝั่งลูกค้า green (phone, sticky on desktop), ฝั่งร้าน / แอดมิน blue (board), จอหน้าร้าน orange nested in the shop frame ("ร้านควบคุม · ลูกค้าดู"). Mobile tabs: ลูกค้า / ร้าน (แอดมิน) / จอหน้าร้าน with the role colour; tour text uses these tab names
- **Guided tour** (2026-11-06): `SandboxTour` (`src/components/sandbox/sandbox-tour.tsx`) rings a part + tooltip ("ขั้น x/7", "อธิบาย i/n", bullet tips), never blocks clicks, clips the ring to what is visible inside the phone. Logic `src/lib/demo/sandbox-sim/tour.ts` (vitest): **explain** sequences (`explainFor`, manual "ถัดไป" / "ข้ามคำอธิบาย", once per visit, keyed by mode e.g. `liff-confirm-request_approval-pay`, `pay-transfer`) then **action** steps (`tourStep`, move on when the visitor presses the control). Text follows the scenario, chosen service mode, resource rule, payment mode and method (LIFF reports `LiffProgress` via `onProgress`; payment sim `onMethod`). Final step lists untried paths (`suggestions`) + "จองอีกแบบ" (tour lets go of the finished booking). Targets are `data-tour` attributes; controls carry them only when worth pressing; a manual part whose element is missing is skipped after ~0.8 s. Closing is remembered in localStorage `qb-sandbox-tour-off`; "วิธีเล่น" restarts. New step = `data-tour` + candidate in `tour.ts`
- **Portal** `/portal/demo-sandbox`: pick any of the 21 types + with/without payment; `buildDemoSeedPlan` (`src/lib/demo/seed-plan.ts`, vitest) turns a scenario into rows; legacy `barber` / `general_service` normalize to `salon`. No migration
- Not done: multi-pick / check-in / customer cancel inside the public widget, `/register?business_type=` prefill, storing the portal payment choice, a light scenario list for the portal bundle (it ships the SEO text), old `src/components/demo/demo-line-experience-panel.tsx` + friends are unused but not deleted

## Queue Number

เลขคิวออกโดย **DB trigger** `assign_queue_number` (migration `202609220001_queue_number_sequence.sql` — **must run before deploy**: app ไม่ส่ง `queue_number` ตอน insert แล้ว ถ้าไม่มี trigger จะพัง NOT NULL)
- นับต่อ `shop + branch + booking_date` ทุกสถานะ (รวมยกเลิก/ลบ/demo) → เลขไม่ถูกใช้ซ้ำในวันนั้น, reset รายวันต่อสาขา
- รูปแบบ `A001–A999 → B001 … Z999` (`format_queue_number(ordinal)`; เกิน Z999 คง `Z` เลขวิ่งต่อ) — mirror ใน TS `src/lib/booking/queue-number.ts` (`formatQueueNumber`, มี vitest) ไว้อ้างอิง ไม่ได้ใช้ออกเลขจริง
- Race: advisory lock ต่อ (shop, branch, วัน) ใน trigger + unique index `uq_bookings_queue_number_per_day` — insert ซ้ำได้ 23505; migration มี `do` block renumber เลขซ้ำเก่าก่อนสร้าง index (แถวแรกสุดคงเลขเดิม แถวหลังได้เลขว่างถัดไปของวันนั้น)
- Row ที่ส่ง `queue_number` มาเอง trigger ไม่แตะ (demo sandbox ใช้ prefix `D` ใน `src/lib/demo/sandbox.ts`)
- อ่านเลขที่ DB ออกให้ผ่าน `.select('id,queue_number')` หลัง insert (`/api/bookings`, `/api/public/shop/[shopKey]/book`)

## Signage Scene Templates (`/display/[shopKey]`)

Six illustrated 2D templates next to the original five: `lane` (queue as people walking to a service point), `timeline` (one row per court / room, free stretches shown), `route` (queue as stops on a line), `floor` (every service point, dashed route to the called one), `invite` (shop-front poster with a large QR when nobody is waiting), `flap` (split-flap board)
- Migration `202609280001_signage_scene_templates.sql` (**must run before a shop can save** a new template or `day_*` theme — `signage_settings` has CHECK constraints on both; `?template=&theme=` on the display URL works without it). Keep the lists equal to `SIGNAGE_TEMPLATES` / `SIGNAGE_THEMES` in `src/lib/signage/types.ts`
- Feed: `SignageData` gained `resources` (all active `booking_resources` of the scope) and `schedule` (every booking of the day incl. served, by start time); `SignagePerson` gained `end_time`. Built in `buildSignageData`; both `/api/public/shop/[shopKey]/display` and `/api/queue-display` load resources (a failed lookup is logged, never fatal). A queue is tied to its service point by **name** (`bookings.resource_name`)
- Pure rules + vitest: `src/lib/signage/scene.ts` (`buildTimeline`, `buildStations`, `diffScene`, `minutesUntil`, `isIdle`, `bangkokMinutes`). "Now" is always Bangkok time, never the TV's clock
- UI: `src/components/signage/scenes/` — `scenes.module.css` is written in `em` (scene root sets `font-size: var(--sg-unit)`, ×1.7778 in portrait so the board is 56.25em × 100em), `scene-parts.tsx` (`SceneShell`, `HeroPanel`, `PosterQr`), `scene-art.ts` (fixed SVG markup, artwork chosen by **theme** because the feed carries no business type)
- Motion = GSAP, loaded on demand in `use-scene-motion.ts`. Resting positions are plain CSS; GSAP only plays the way there (`useMoveTo` is a hand-rolled FLIP), so the board is correct without it. Off in `thumbnail` mode and under `prefers-reduced-motion`. Movement is read from the difference between two polls (`refresh_seconds`), not pushed in real time
- Themes: palettes gained `highlight` / `highlightContrast` / `deep`; eight flat light themes `day_navy|teal|brick|chili|indigo|court|rose|lime`
- Known limits: `floor` is an automatic grid, **not** a real floor plan (no positions are stored); `timeline` gaps are gaps between bookings, not checked against working hours; `route` counts down to the appointment time, it is not a wait estimate; `invite` shows no free slots (not in the feed) and needs `show_qr` + a LIFF id for its QR; a called queue with no `resource_name` has no figure in `lane` / `floor`

## Booking Status Flow

```
LIFF book ─┬─ service.requires_approval / booking_mode=request_approval ─▶ pending_approval ─(staff อนุมัติ → LINE "ร้านยืนยันคิว")─▶ confirmed
           └─ otherwise ───────────────────────────────────────────────────────────────────────────────────────────────────────────▶ confirmed

confirmed ─(ลูกค้ากด "ฉันมาถึงแล้ว" ใน LIFF, เฉพาะวันจอง)─▶ checked_in
confirmed | checked_in ─(staff รอเรียก)─▶ waiting
confirmed | checked_in | waiting ─(staff เรียกคิว → LINE "ถึงคิวของคุณแล้ว")─▶ called ─(เรียกซ้ำ = called อีกครั้ง, call_count+1)
called | waiting ─(เริ่มบริการ)─▶ serving ─▶ completed
                                          ↘ cancelled / no_show
pending | pending_approval | confirmed | checked_in | waiting ─(ลูกค้ากด "ยกเลิกคิว" ใน LIFF หรือ Flex)─▶ cancelled
```

- Rules ทั้งหมดอยู่ที่ `src/lib/booking/status-flow.ts` (`resolveInitialBookingStatus`, `checkInEligibility`, `isCallTransition`, `isApprovalTransition`, `CUSTOMER_*_STATUSES`) — LIFF, public API และ portal ใช้ตัวเดียวกัน
- **เรียกคิว** = `PATCH /api/bookings { status: 'called' }` → stamp `called_at`, `called_by`, `call_count` แล้ว push `bookingCalledFlex` ผ่าน `safeNotifyBookingStatus` (`src/lib/line/notify-booking-status.ts`, ไม่ throw, stamp `last_line_notify_at`) — signage เรียงคิว "กำลังเรียก" ตาม `called_at`
- **อนุมัติ** = `pending_approval → confirmed` → push `bookingApprovedFlex`; ปฏิเสธใช้ปุ่มยกเลิกเดิม (ลูกค้าได้ Flex ยกเลิก)
- **ลูกค้ายกเลิกเอง** = `cancelBookingByCustomer` (`src/lib/booking/cancel-by-customer.ts`) ใช้ทั้ง `POST /api/public/shop/[shopKey]/cancel-booking` (LIFF) และ webhook postback `cancel_booking`; อนุญาตเฉพาะ `CUSTOMER_CANCELLABLE_STATUSES`, `called|serving` ต้องติดต่อร้าน
- **เช็คอิน** = `POST /api/public/shop/[shopKey]/check-in` → `checkInBookingByCustomer` (`src/lib/booking/check-in.ts`) stamp `bookings.checked_in_at` + แจ้ง staff ผ่าน notification center; อนุญาตเฉพาะ `pending|confirmed` และ `booking_date` = วันนี้ (Asia/Bangkok, `/me` ส่ง `today` มาให้ LIFF ใช้กฎเดียวกัน)
- **อนุมัติคิว ≠ อนุมัติเงิน**: `pending_approval → confirmed` ไม่แตะ `payment_status` — `/portal/bookings` และ queue board ถาม `useConfirm` ก่อนเมื่อยังมีใบชำระ/สลิปค้าง (`approvalPaymentWarning` ใน `payment-hold.ts`)
- บอท "เช็คคิวของฉัน" (`myBookingStatusMessage`) = คิวที่ใกล้สุดที่ยังไม่จบ + สถานะจริง; order ที่ยังค้างจ่ายโชว์ยอด/deadline + quick reply uri "อัปโหลดสลิป"/"ชำระเงิน" เปิด LIFF `tab=account&booking_id=<คิวจ่าย>` (`customerPaymentState`)
- ปุ่ม staff ต่อสถานะอยู่ที่ `NEXT_STATUSES` ใน `src/components/bookings/booking-types.ts`; kanban `/portal/queue-board` รวม `checked_in` ไว้คอลัมน์ "รอเรียก"
- Migration `202609130001_booking_checkin.sql` (เพิ่ม `checked_in_at`) — enum `called`/`checked_in`/`pending_approval` มีตั้งแต่ `202605110001`

## Rich Menu Builder (`/portal/rich-menu`)

เลือกประเภทธุรกิจ → master template (layout + ไอคอน + ข้อความไทย + สี) → preview → ดาวน์โหลด / บันทึกรูป / เผยแพร่ไป LINE
- Lib ทั้งหมดที่ `src/lib/line/rich-menu/` (pure, มี vitest): `business-types.ts` (`BUSINESS_TYPES` 21 ค่า — 2026-10-27 เพิ่ม spa, sports_court, outdoor, pet, beauty_clinic, car_care, photo_studio, tutoring, event; หน้าสมัครส่ง key เหล่านี้ตรง ๆ และ `service_templates` ของ 9 ประเภทนี้อยู่ใน migration `202610270002_more_business_templates.sql` (ไม่รัน = ร้านใหม่ได้ "บริการทั่วไป" 1 รายการ ไม่พัง), `normalizeBusinessType` map จาก registration `business_category` + `demo_business_type`), `layouts.ts` (cells integer ใน 2500-space: `hero3|grid3x2|grid2x2|grid3x1|grid2x1`), `templates.ts` (`templateForBusiness`, `refitButtonsForLayout`), `schema.ts` (`RichMenuConfigSchema` v1: label ≤20, chatBarText ≤14, buttons = จำนวน cell), `render.ts` (`renderRichMenu` วาดใน 2500-space แล้ว `scale` — preview กับ export ใช้โค้ดเดียว), `line-request.ts` (`buildRichMenuRequest` → LINE `areas` จาก cell เดียวกับภาพ, throw `RichMenuConfigError` ถ้าไม่มี LIFF ID), `line-api.ts` (create / upload content ผ่าน **api-data.line.me** / set default / delete), `canvas.ts` (browser only: `ensureFontsLoaded`, `canvasToBlobUnderCap` PNG→JPEG ถ้าเกิน 1 MB), `image-size.ts` (ตรวจขนาด PNG/JPEG ฝั่ง server)
- UI: `src/components/rich-menu/` (`RichMenuBuilder` container + pickers + `PhonePreview` + `ExportBar`); studio ไอคอนรายชิ้นเดิม (`src/components/onboarding/rich-menu-icon-studio.tsx`) ใช้ icons/colors/canvas จาก lib เดียวกัน ไม่มี sheet export แล้ว
- Publish flow: ต้อง save config → บันทึกรูปลงระบบ (`shops.rich_menu_image_url`) → publish; server อ่านรูปกลับจาก storage, ตรวจขนาดตรง layout, สร้าง menu บน LINE, ถ้า upload/set default พังจะลบ menu ที่เพิ่งสร้าง; menu เก่าของระบบถูกลบ best-effort; เก็บ `shops.line_rich_menu_id` + `rich_menu_published_at`
- Rich menu ที่สร้างผ่าน API **ไม่แสดงใน LINE OA Manager** — UI โชว์ id + วันที่ + ปุ่มยกเลิกการเผยแพร่
- **ปุ่ม "สั่งอาหาร" (`liff_order`, 2026-10-29, Professional+)**: เปิด member LIFF ด้วย `tab=order` → หน้า `/liff/{shopKey}/order` (`LiffBookingClient initialTab="order"`, login + `/me` ชุดเดียวกับหน้าสมาชิก แต่ไม่แสดงการ์ดสมาชิก/รายการคิว; `/member?tab=order` redirect มาที่นี่ด้วย) → `resolveOrderEntry` (`src/lib/fnb/order-entry.ts`, vitest): คิววันนี้ที่สั่งได้ 1 คิว = เมนูสั่งอาหารเต็มหน้า (`LiffFnbOrderSheet variant="page"`), หลายคิว = ปุ่มเลือกคิว, ยังไม่เช็คอิน = ปุ่ม "ฉันมาถึงแล้ว" บนหน้านั้นเลย, ร้านปิด F&B = แจ้งว่ายังไม่เปิด. `PATCH /api/rich-menu` และ `/publish` เรียก `assertFnbPlan` เมื่อ `configUsesFnbOrder` (402 paywall). Builder ปิดตัวเลือกนี้สำหรับ Starter + ปุ่มอัปเกรด. Template ไม่ใส่ปุ่มนี้ให้อัตโนมัติ (Starter จะบันทึกไม่ได้). ไม่ต้องรัน migration. ภาพคู่มือ: `npm run screenshots -- fnbo-...` (`scripts/screenshots/shots-fnb-order.mts`)
- `shops.business_type` ถูก set ตอน register (`normalizeBusinessType(business_category)`) และ sync จาก demo sandbox ถ้ายัง null
- Migration `202609140001_rich_menu_generator.sql` (business_type, rich_menu_config, rich_menu_image_url, line_rich_menu_id, rich_menu_published_at + backfill จาก demo_business_type)

## Payment Methods

| `payment_method` | Flow | Confirmed by |
|---|---|---|
| `omise_promptpay` | Omise QR | Omise webhook + charge re-fetch |
| `omise_mobile_banking` | Bank buttons in LIFF (`MOBILE_BANKS` in `src/lib/payments/mobile-banking/banks.ts`: kbank/scb/bay/bbl/ktb) → Omise `source[type]=mobile_banking_*` charge with `return_uri` → `authorize_uri` opens bank app, amount locked; bank in `bookings.bank_provider`, link in `bank_deeplink_url`, charge in `omise_charge_id` | `confirmOmiseCharge` (`src/lib/payments/omise-confirm.ts`) — shared by webhook, `/payment/status` polling and `/payment/deeplink-return`; re-fetches charge, checks satang, conditional `paid` update |
| `bank_transfer` | Shop PromptPay QR + slip upload | Staff approves slip |
| `bank_deeplink` | Open bank app (SCB Easy / K PLUS) via `src/lib/payments/deeplink/` adapters; bank in `bookings.bank_provider` | Bank inquiry API (`confirmDeeplinkPayment`) — never the webhook body |

**Payment Flex buttons** ("อัปโหลดสลิป", "อัปโหลดสลิปใหม่", "ดูคิวของฉัน" on QR/deeplink cards) link via `resolveCustomerLiffUrl({ tab: 'account', bookingId })` → `…&booking_id=`. After `/me` loads, the LIFF client opens that queue's payment panel when `pickLinkedPaymentTarget` (`src/lib/line/liff-payment-link.ts`) finds it among the caller's own upcoming queues and it still owes a slip / bank-app payment; otherwise the queue list shows. `/liff/[shopKey]?tab=account` (old raw links) redirects to `/member`, keeping `booking_id`; outside LIFF the page hands over to `liff.line.me` once per session.

### Payment hold + auto-expiry (2026-10-25)

Applies only when a LIFF booking gets an online invoice with a deadline (`resolvePaymentForBooking` returned `expiresAt`). Shops without a payment method, staff-created bookings (`/api/bookings`) and services that already need approval keep the old flow
- `/book` runs payment setup **before** the staff notice and LINE confirm, then `holdBookingsForPayment`: every queue of the order `confirmed` → `pending_approval` + `bookings.payment_hold_booking_id` = the paying (first) booking. Response `awaiting_payment: true`; Flex/LIFF say "รอชำระเงิน"
- Paid (`confirmOmiseCharge`, `confirmDeeplinkPayment`, `approveSlip`) → `releasePaymentHold` before the receipt: held queues → `confirmed`. A queue the cron already cancelled is **not** revived — staff get `payment_after_expiry` (refund / rebook by hand)
- `/api/cron/payment-expiry` (migration `202610250002_payment_hold_expiry.sql`, **run before deploy** for the hold to exist; without it the app keeps the old behaviour): unpaid = `pending_payment|failed|rejected` (slip in review `awaiting_verification` never cancelled), grace `PAYMENT_EXPIRY_GRACE_MINUTES` = 5, provider error = retry next tick. Cancel → note marker, `booking_logs` `cancel_payment_expired`, staff notification, customer `bookingPaymentExpiredFlex`, Google Calendar sync. `payment_status` is left as is; hold id kept on cancelled rows
- Staff can still press "อนุมัติ" on a held queue (cash at the counter) → `confirmed`, cron skips it
- **กู้คิวกลับ (2026-11-03)**: a cancelled booking (cron expiry, or any cancel by mistake) → `PATCH /api/bookings { id, restore: true }` (shop_owner / branch_manager / super_admin, 403 for staff) → `confirmed`. Whole held order comes back together (same `payment_hold_booking_id`), hold id cleared, expiry note marker swapped for "กู้คิวกลับโดยร้าน", log `restore_booking`, LINE `bookingApprovedFlex` per queue. Checks first: booking day not past (400 `restore_past`), resource free (409), slot capacity → 409 `slot_full` then `allow_overbook: true` after `confirmOverbook`. Payment rows untouched (collect at counter / slip inbox). UI: restore action on cancelled rows + drawer section (alert when cron-cancelled / paid late) in `/portal/bookings`; `?booking_id=` now opens that booking's drawer (GET `/api/bookings?id=`), used by the `payment_after_expiry` notification. Rules + vitest `src/lib/booking/restore.ts`. No migration. Not done: quota re-check on restore
- Rules + vitest: `src/lib/payments/payment-hold.ts` (`shouldHoldForPayment`, `isPaymentHoldExpired`, `isAwaitingPayment`); server side `payment-hold-server.ts`
- Not done: per-shop switch (always on when the shop takes online payment), siblings of a multi-pick stay held if staff approve only the paying queue, `/me` does not read the hold column (LIFF infers from status pair)

### Slip auto-check (`bank_transfer`)

On upload (`/api/public/shop/[shopKey]/payment/slip`) the server runs `autoVerifySlip` (`src/lib/payments/slip/`) on the stored bytes — never throws, never fails the upload:
- `decode-image.ts` (sharp + jsQR, server-only) → `slip-qr.ts` parses the BoT slip mini-QR (EMVCo TLV: tag 00 = api id `000001` + sending bank + `transRef`, tag 51 `TH`, tag 91 CRC-16/CCITT-FALSE, reuses `crc16ccitt` from `promptpay.ts`)
- The slip QR carries **no amount / receiver / time** — those need a bank-side source. `provider.ts` is that seam: `resolveSlipProvider` → `providers/settings.ts` picks the key (**shop's own key** in `shop_slip_verify_providers`, any plan → **platform key** `EASYSLIP_API_KEY` for Professional+ (`planAllowsSlipVerify`) → none) and binds the adapter from `providers/registry.ts`. `evaluate.ts` / `approve.ts` never import an adapter
- Adapters: `providers/easyslip.ts` (EasySlip API v2, `POST /verify/bank` with `{ payload, checkDuplicate: false }`, `GET /info` for the test button — the only file with vendor field names, `VERIFY` markers on the PromptPay proxy shape). Only the decoded QR payload is sent, never the image. `checkDuplicate` stays off: the cross-tenant DB check is the authority and the vendor flag would false-positive on every recheck. Kill switch `SLIP_VERIFY_EASYSLIP_ENABLED` stops both key sources. Adding a vendor = new adapter + registry entry + widen the table CHECK; a direct bank adapter (KBank/SCB) slots in the same way once GoAlong signs with a bank
- `SlipProviderResult.pending` (bank still posting, e.g. Bangkok Bank) → `bank_found` warn, status `plausible`, **never** `suspicious`. Receiver match accepts `receiverAccount` **or** `receiverProxy` (PromptPay transfers report the shop's phone/tax id as a proxy). Vendor `duplicate: true` → `verified` but `autoApprove: false` (`bank_duplicate` warn)
- Recheck: `verifySlipPayload` (shared by upload and cron, uses stored `qr_payload`) sets `payment_slips.provider_recheck_count` / `next_recheck_at` from `recheck.ts` (`shouldRecheck`, backoff 5/10/15/30/60 min, max 5; retried: vendor down, quota out, `pending`, plus one grace look for a bank "not found" on attempt 0). Cron route approves via the same `approveSlip`; `uploadedAt` = original `created_at` so the "late" rule is not judged by cron time. Demo bookings skip the vendor
- `quota_exceeded` / `invalid_api_key` → staff notification `slip_provider_problem` once per shop per Bangkok day (`notify-provider.ts`, deduped by querying `notifications`); invalid key is not retried
- Portal: card `slip-verify-card.tsx` on `/portal/payment-settings#slip-verify`; inbox shows provider + source, bank-confirmed amount/sender/receiver/time, recheck schedule, and a setup/upgrade hint when `meta.slip_verify.source === 'none'`
- Migrations `202610090001_slip_verify_provider.sql` (table + `payment_slips.provider_recheck_count/next_recheck_at` — **must run before deploy**, approve/reject/GET write or select them) and `202610090002_slip_recheck_cron.sql` (pg_cron job `slip-recheck`, same Vault secrets as booking reminders)
- `evaluate.ts` (pure, vitest) → `auto_check_status`: `verified` (bank confirmed amount+receiver+time) | `plausible` (valid unseen QR, amount NOT confirmed) | `suspicious` (bad CRC / duplicate `transRef` / bank mismatch) | `unreadable` | `error`
- **Auto-approve only on `verified`**, not past `payment_expires_at`, and only when the shop chose `shops.slip_auto_mode = 'auto_approve'`. Local checks alone never mark a booking paid (QR + CRC are forgeable). No auto-reject — every doubt goes to the manual queue
- **`shops.slip_auto_mode`** (2026-11-02, migration `202611020001_slip_auto_mode.sql`, **run before deploy** for the setting to save; read defensively via `getSlipAutoMode` in `src/lib/payments/slip/auto-mode.ts`, unreadable = `check_only`): `off` = no vendor call and no recheck (local QR + duplicate checks still run), `check_only` (default) = vendor call, staff press approve, `auto_approve` = system approves. Set in the radios on `SlipVerifyCard` via `PATCH /api/shop-payment-settings/slip-verify { auto_mode }` (audit-logged, turning on goes through `useConfirm`). Applies to shop and platform keys alike. Migration backfills `auto_approve` for shops with their own enabled key, because that screen promised it; everyone else opts in
- Duplicate lookup is cross-tenant by design (service role, boolean only); rejected/superseded slips release their `transRef`
- `approve.ts` `approveSlip` = single approval path for staff PATCH and auto (`slip.auto_approved` event, `reviewed_by` null); unique index `uq_payment_slips_approved_trans_ref` → 409 "สลิปซ้ำ"
- Migration `202609190001_slip_auto_verify.sql` (must run before deploy — `/api/payment-slips` selects the new columns)

Bank deeplink field names are unverified against bank portals — every literal in `deeplink/scb.ts` and `deeplink/kbank.ts` is marked `VERIFY`. KBank ships disabled (`DEEPLINK_KBANK_ENABLED`). Requires `PAYMENT_LINK_SECRET`.

Omise Mobile Banking: toggle `shops.mobile_banking_enabled` (migration `202609160001`), same Omise keys as QR, needs `PAYMENT_LINK_SECRET` (return page) and https `NEXT_PUBLIC_APP_URL`. Always offers all 5 banks — a bank not activated on the shop's Omise account fails at charge creation (booking still saved, LIFF toast + "เปลี่ยนธนาคาร"). Limits 20–150,000 THB (`isMobileBankingAmountOk`; out of range → method skipped, falls through). Re-issue/switch bank = `POST /api/public/shop/[shopKey]/payment/mobile-banking` (new charge; old one lapses on Omise). Hidden on desktop like `bank_deeplink`. `BankCode` (5) ⊃ `BankProvider` (scb/kbank, direct-API only) — never widen `BankProvider`, it keys `Record`s in `deeplink/registry.ts`.

---

## Environment Variables

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Service-role client |
| `NEXT_PUBLIC_APP_URL` | ✅ | Base URL |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE | LINE OA token |
| `LINE_CHANNEL_SECRET` | LINE | Webhook signature |
| `LIFF_ID` | LINE | LIFF App ID |
| `RESEND_API_KEY` | Email | Signup notification |
| `SMTP_*` | Email | Gmail SMTP fallback |
| `SUBSCRIPTION_NOTIFY_EMAIL` | Email | Extra recipients (comma-separated) of the plan-expiry digest, 14 / 7 / 1 days ahead, on top of `SALES_NOTIFY_EMAIL` (`/api/cron/subscription-reminders`, Vercel cron 09:00 Bangkok, needs `CRON_SECRET`) |
| `SLIP_VERIFY_PROVIDER` / `EASYSLIP_API_KEY` | Slip | Platform slip-verification key (Professional+); shops may use their own instead |
| `SLIP_VERIFY_EASYSLIP_ENABLED` | Slip | Kill switch for the EasySlip adapter (default on) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Rush | Optional shared cache + rate limit + booking guards (memory-only without) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Signup | Cloudflare Turnstile on `/register` (prod without secret = signup 503) |
| `FORM_TOKEN_SECRET` | Signup | HMAC for the signed form-open time (falls back to `PAYMENT_LINK_SECRET`; prod without either = signup 503) |
| `GOOGLE_SHEETS_SA_EMAIL` / `GOOGLE_SHEETS_SA_PRIVATE_KEY` | Sheet add-on | Service account that reads shop sheets (Sheets API enabled on its project; PEM may use literal `\n`) |

---

## Hard Limits — ห้ามทำเด็ดขาด

- ห้าม query ข้าม tenant โดยไม่มี `company_id`/`shop_id`
- ห้ามแก้ migration ไฟล์เก่า — ต้องสร้างไฟล์ใหม่
- ห้าม expose `SUPABASE_SERVICE_ROLE_KEY` ใน client component
- ห้าม bypass RLS โดยไม่มีเหตุผลชัดเจน
- ห้าม `createAdminClient()` ใน public routes
- ห้าม skip LINE signature verification

---

## Development Commands

```bash
npm run dev          # Start dev server (port 3000)
npm run build        # Production build
npm run typecheck    # tsc --noEmit (ต้องผ่านก่อน commit)
npm run lint         # ESLint check
npm run create:super-admin  # Create super admin user
```

---

## AI Skills อยู่ที่

- `ai/skills/engineer/SKILL.md` — Engineering patterns + quality gate
- `ai/skills/fixbug/SKILL.md` — Bug debug workflow
- `ai/skills/SKILL.md` — (ถ้ามี) project-level skill index
