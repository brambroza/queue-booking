# Technical Specification: LINE OA QueueBooking ตอบเองได้ + ผู้ช่วยตั้งค่าเชื่อม LINE (Phase 1)

**Ticket:** QB-OA-P1
**Author:** GoAlong Dev Team (ร่างโดย Claude)
**Date:** 2026-12-21
**Status:** Draft — blocker ข้อ 1–4 เคาะแล้ว รอ review

---

## 1. Overview

ตอนนี้ OA กลางของ QueueBooking (`/api/line/webhook/platform`) ทำได้อย่างเดียวคือรับรหัส `OWNER-XXXXXXXX` เพื่อผูก LINE เจ้าของร้าน ข้อความอื่นทั้งหมดทีมงานต้องตอบเองใน LINE OA Manager ผลคือคำถามซ้ำ ๆ (ราคา, ทดลองใช้ยังไง, เชื่อม LINE ยังไง) กินเวลาทีม และลูกค้าที่ทักนอกเวลาทำการไม่ได้คำตอบ

Phase 1 ทำให้ OA กลางตอบเองได้แบบ **rule-based (ไม่มี LLM)** ผ่าน Rich menu 4 ปุ่ม + quick reply: **ราคา / ทดลองใช้ / วิธีเชื่อม LINE / คุยกับคน** และเพิ่ม "ผู้ช่วยตั้งค่า" ที่บอกเจ้าของร้านที่ผูก LINE แล้วว่าร้านตัวเองค้างขั้นไหน (ใช้กฎเดียวกับ checklist บน dashboard) ทุกคำตอบส่งเป็น reply (ฟรี) ไม่มี push

## 2. Goals

- คำถาม 4 หมวดหลักได้คำตอบทันทีตลอด 24 ชม. โดยไม่ต้องมีคนตอบ
- เจ้าของร้านที่ผูก LINE แล้วเห็นสถานะตั้งค่าของร้านตัวเอง (5 ขั้น + ตรวจ LINE ละเอียด) และได้ลิงก์ไปหน้าที่ต้องแก้
- "คุยกับคน" หยุดบอททันที แจ้งทีม และบอกลูกค้าว่าจะได้คำตอบเมื่อไร (ตามเวลาทำการ จ-ศ 09:00–18:00)
- เนื้อหาคำตอบ (ราคา, quota, FAQ) มาจากแหล่งเดียวกับเว็บ ไม่พิมพ์ซ้ำในโค้ดบอท
- เก็บ log ว่าคนถามอะไร / บอทตอบไม่ได้อะไร เพื่อใช้ตัดสินใจ Phase 2
- ไม่กระทบ flow ผูกรหัส `OWNER-` เดิม และไม่แตะ webhook ของร้าน (`/api/line/webhook/[shopKey]`)

## 3. Non-goals (ไม่ทำใน Phase 1)

- LLM / ตอบคำถามปลายเปิด / ค้นจากคู่มือ (Phase 2)
- บอทแก้ค่าตั้งให้ร้าน (กรอก token, ตั้ง webhook, สร้าง LIFF แทนเจ้าของ) — Phase 1 บอทแค่ **วินิจฉัยและพาไปหน้าที่ถูก** การแก้ยังทำใน `/portal/line-settings` (ซึ่งมี webhook-auto / liff-auto อยู่แล้ว)
- หน้า chat inbox สำหรับ OA กลางใน portal — ทีมยังตอบใน LINE OA Manager
- Push / broadcast / ติดตามลูกค้าที่เงียบ (ทุกข้อความ Phase 1 เป็น reply)
- ระบบชำระค่าแพ็กเกจ (โมเดลยัง sales-led)
- ภาษาอังกฤษ
- บอทของ OA ร้าน (ลูกค้าปลายทาง) — ไม่เปลี่ยน

## 4. User Stories

- As a **เจ้าของร้านที่ยังไม่ได้สมัคร**, I want to กดปุ่ม "ราคา" แล้วเห็นแพ็กเกจทั้งหมดในแชท, so that ตัดสินใจได้โดยไม่ต้องรอคนตอบ
- As a **เจ้าของร้านที่สนใจ**, I want to กด "ทดลองใช้" แล้วได้ลิงก์สมัครฟรีกับลิงก์ลองเล่น demo ตามประเภทร้าน, so that เริ่มได้เองทันที
- As a **เจ้าของร้านที่สมัครแล้วแต่เชื่อม LINE ไม่ผ่าน**, I want to กด "วิธีเชื่อม LINE" แล้วบอทบอกว่าร้านฉันค้างขั้นไหน, so that ไม่ต้องไล่อ่านคู่มือทั้งเล่ม
- As a **เจ้าของร้านที่ยังไม่ผูก LINE กับร้าน**, I want to ได้ขั้นตอนเชื่อมแบบย่อ + รูป + PDF และวิธีผูกบัญชีเพื่อให้บอทตรวจให้, so that มีทางไปต่อ
- As a **ลูกค้าที่อยากคุยกับคน**, I want to กด "คุยกับคน" แล้วบอทเงียบและบอกเวลาที่ทีมจะตอบ, so that ไม่ต้องเถียงกับบอท
- As a **ทีมขาย/ซัพพอร์ต (super_admin)**, I want to ได้อีเมลแจ้งเมื่อมีคนขอคุยกับคน และกดปิดเคสเพื่อคืนให้บอท, so that ไม่มีเคสตกหล่น
- As a **Project Owner**, I want to เห็นว่าเดือนนี้คนถามหมวดไหนเท่าไร บอทตอบไม่ได้กี่ครั้ง, so that รู้ว่า Phase 2 ควรทำอะไร

## 5. Technical Design

### 5.1 Architecture

```
LINE Platform (OA QueueBooking)
        │  POST + x-line-signature (env LINE_CHANNEL_SECRET)
        ▼
/api/line/webhook/platform/route.ts        ← ไฟล์เดิม ขยาย
        │ 1. verify signature (เดิม)
        │ 2. dedup ด้วย webhookEventId
        │ 3. ต่อ event:
        │      OWNER-code  → handleLinkEvent (เดิม ไม่แตะ, ทำก่อนทุกอย่าง)
        │      follow      → greeting
        │      unfollow    → stamp
        │      postback / text → handlePlatformBotEvent
        ▼
src/lib/platform-bot/                       ← ใหม่
  intents.ts        (pure)  parsePlatformIntent(text) / parsePlatformPostback(data)
  conversation.ts   (pure)  decideReply(state, intent, now) → { reply, nextState, handoff? }
  answers.ts        (pure)  ข้อความ/ข้อมูลของแต่ละ intent (อ่านจาก plan content กลาง)
  setup-diagnosis.ts(pure)  diagnoseSetup(status, lineChecks) → ขั้นที่ค้าง + คำแนะนำ + ลิงก์
  messages.ts       (pure)  Flex / text / quick reply builders
  bot-server.ts             อ่าน/เขียน DB, เรียก LINE API ตรวจ webhook ของร้าน, ส่งอีเมล handoff
  rich-menu.ts              config + publish rich menu ของ OA กลาง
        │
        ├─ Supabase (service role): platform_line_users, platform_line_events, shops (อ่าน)
        ├─ LINE Reply API (token = env LINE_CHANNEL_ACCESS_TOKEN)
        └─ sendSalesEmail (แจ้ง handoff)
```

หลักออกแบบ

- **กฎทั้งหมดเป็น pure function + vitest** ตาม pattern ของโปรเจกต์ (`src/lib/line/owner-line.ts`, `check-queue-reply.ts`) route เป็นแค่ตัวต่อสาย
- **reply-only**: ใช้ `replyMessage` (≤ 5 message objects ต่อ replyToken) ไม่เรียก `pushMessage` เลยใน Phase 1
- **ตอบ 200 เสมอ** หลังผ่าน signature แม้ handler พัง (log ฝั่ง server) กัน LINE ส่งซ้ำ
- **Kill switch** `PLATFORM_BOT_ENABLED` (default on; `false` = พฤติกรรมเดิมทุกอย่าง คือรับเฉพาะรหัส `OWNER-`)
- **Defensive ต่อ migration**: ตารางใหม่ยังไม่มี = บอทยังตอบได้ (stateless) แค่ไม่มี log / handoff state — เหมือน feature อื่นในโปรเจกต์

### 5.2 Data Model

Migration ใหม่ `supabase/migrations/202612210002_platform_oa_bot.sql` (additive, `IF NOT EXISTS`, ไม่แก้ไฟล์เก่า) — **ต้องแจ้งก่อนรัน**

```typescript
/** 1 แถวต่อ LINE user ของ OA กลาง (user id เป็นของ provider ของ OA กลาง) */
interface PlatformLineUser {
  line_user_id: string;            // PK
  display_name: string | null;     // จาก /v2/bot/profile (best-effort)
  followed_at: string | null;
  unfollowed_at: string | null;
  mode: 'bot' | 'human';           // human = บอทเงียบ
  human_requested_at: string | null;
  human_until: string | null;      // หมดแล้วกลับเป็น bot เอง (ค่าเริ่ม +24 ชม.)
  human_closed_by: string | null;  // super_admin ที่กดปิดเคส
  unknown_streak: number;          // ตอบไม่ได้ติดกันกี่ครั้ง (ใช้เสนอ "คุยกับคน")
  last_intent: string | null;
  last_seen_at: string;
  created_at: string;
}

/** log เหตุการณ์ (append-only) ใช้ทั้ง dedup และสถิติ */
interface PlatformLineEvent {
  id: string;                      // uuid
  webhook_event_id: string | null; // unique (partial) — กัน LINE redelivery
  line_user_id: string;
  event_type: 'follow' | 'unfollow' | 'message' | 'postback';
  intent: PlatformIntent | null;
  matched: boolean;                // false = fallback
  source: 'rich_menu' | 'quick_reply' | 'typed' | 'system';
  text: string | null;             // ข้อความที่ลูกค้าพิมพ์ ตัดที่ 500 ตัวอักษร
  shop_id: string | null;          // ร้านที่ผูกกับ user นี้ ณ ตอนนั้น (ถ้ามี)
  created_at: string;
}

type PlatformIntent =
  | 'pricing' | 'pricing_plan_detail'
  | 'trial' | 'trial_demo'
  | 'line_setup' | 'line_setup_step' | 'line_setup_check'
  | 'human' | 'human_cancel'
  | 'secret_warning'
  | 'menu' | 'unknown';
```

- ทั้งสองตาราง `ENABLE ROW LEVEL SECURITY` **ไม่มี policy** → เขียน/อ่านได้เฉพาะ service role (webhook + route ของ super_admin)
- Index: `platform_line_events (created_at)`, `(intent, created_at)`, unique partial บน `webhook_event_id`
- **ผูกร้าน ↔ LINE แบบหลายต่อหลาย** (เคาะแล้ว 2026-12-21): ตารางใหม่ `shop_platform_line_links` เป็นแหล่งจริง ดูข้อ 5.4.6

```typescript
/** 1 แถว = LINE 1 คนผูกกับร้าน 1 ร้าน บน OA กลาง */
interface ShopPlatformLineLink {
  id: string;                    // uuid — ใช้เป็นค่าใน postback เลือกร้าน
  shop_id: string;
  company_id: string;
  line_user_id: string;          // user id ของ provider ของ OA กลาง
  display_name: string | null;
  linked_at: string;
  created_by: string | null;     // user portal ที่สร้างรหัส (null = super_admin สร้างให้ / ย้ายจากของเดิม)
  blocked_at: string | null;     // stamp เมื่อ unfollow; follow ใหม่ = ล้าง
}
// unique (shop_id, line_user_id); index (line_user_id); จำกัด 5 แถวต่อร้าน (ตรวจใน app + trigger)
```

- RLS: select ผ่าน `can_access_shop(shop_id)`; เขียนผ่าน service role เท่านั้น
- Migration ย้ายร้านที่มี `shops.platform_line_user_id` อยู่แล้วเข้าตารางใหม่ 1 แถวต่อร้าน (`created_by = null`)
- column เดิม `shops.platform_line_user_id / _display_name / _linked_at` **คงไว้ ไม่ลบ** ไม่มีโค้ดใหม่เขียนเพิ่ม ใช้เป็น fallback เมื่อตารางใหม่ยังไม่มี (migration ยังไม่รัน = พฤติกรรมเดิม 1 ร้าน 1 คน)
- รหัสที่รอใช้ยังเก็บที่ `shops.platform_line_link_code_hash` + `_expires_at` เหมือนเดิม (ร้านละ 1 รหัสในเวลาเดียวกัน)
- Retention: event เก่ากว่า 180 วันลบโดย pg_cron รายวัน (อยู่ใน migration เดียวกัน; ดู Open Question 6)
- `LineWebhookEvent` (`src/lib/line/types.ts`) เพิ่ม field optional `webhookEventId?: string`, `deliveryContext?: { isRedelivery?: boolean }` — ไม่กระทบ webhook ร้าน

### 5.3 API Endpoints

```
POST   /api/line/webhook/platform                (เดิม ขยาย)  LINE signature, ไม่มี auth context
GET    /api/admin/platform-oa/handoffs           super_admin  รายการ user ที่ mode=human + ข้อความล่าสุด
PATCH  /api/admin/platform-oa/handoffs           super_admin  { line_user_id, action: 'close' } → กลับเป็น bot, audit-log
GET    /api/admin/platform-oa/stats?days=30      super_admin  จำนวนต่อ intent, matched/unknown, follow/unfollow, handoff
GET    /api/admin/platform-oa/rich-menu          super_admin  สถานะ rich menu ของ OA กลาง (id, published_at)
POST   /api/admin/platform-oa/rich-menu          super_admin  สร้าง + อัปโหลดรูป + set default (ลบอันเก่า best-effort)
DELETE /api/admin/platform-oa/rich-menu          super_admin  ยกเลิกการเผยแพร่
GET    /api/platform-line-links                   shop_owner, branch_manager  รายชื่อ LINE ที่ผูกกับร้านนี้ + สถานะ OA กลาง
POST   /api/platform-line-links                   shop_owner  { action: 'create_code' } → รหัสครั้งเดียว 15 นาที / { action: 'test', link_id } → push ทดสอบ
DELETE /api/platform-line-links                   shop_owner  { link_id } → ยกเลิกการผูกของคนนั้น
```

- route admin ทุกตัว: `requireAuthContext({ roles: ['super_admin'] })` + Zod + audit log ตาม pattern `/api/admin/shop-line`
- `/api/platform-line-links`: `requireAuthContext`, ทุก query กรอง `shop_id = profile.shop_id` (super_admin = ร้านที่ acting อยู่), Zod, rate limit `ownerLine` เดิม, audit log ทุก write (`platform_line_link_code_created`, `platform_line_unlinked`)
  - `create_code`: ใช้ `generateOwnerLinkCode` / `hashOwnerLinkCode` เดิม; ร้านมีครบ 5 คนแล้ว = 409 `link_limit`; คืน `{ code, add_friend_url, prefilled_url }` (`oaMessageUrl` + basic id ของ OA กลาง)
  - `DELETE`: ลบเฉพาะแถวที่ `id = link_id AND shop_id = profile.shop_id`; ลบแล้วคนนั้นไม่ได้แจ้งเตือนและบอทไม่ตรวจร้านนี้ให้อีก
  - `/api/admin/shop-line` (super_admin) เปลี่ยนไปอ่าน/เขียนตารางเดียวกัน: สร้างรหัสให้ร้านได้เหมือนเดิม, DELETE รับ `link_id`
- UI: การ์ดใหม่ `PlatformLineLinksCard` (`src/components/line-settings/`) ที่ `/portal/line-settings#platform-line` — รายชื่อคนที่ผูก (ชื่อ LINE, วันที่ผูก, ป้าย "บล็อก OA อยู่" เมื่อ `blocked_at`), ปุ่ม "เพิ่มคน" (โชว์รหัส + ปุ่มเปิด LINE ที่พิมพ์รหัสรอไว้ + นับถอยหลัง 15 นาที), ปุ่ม "ทดสอบส่ง" และ "ยกเลิกการผูก" รายคน (`useConfirm` tone error, context = ชื่อ LINE). `branch_manager` เห็นรายชื่อ ไม่เห็นปุ่มเขียน. ตารางยังไม่มี = การ์ดขึ้น "ยังไม่พร้อม"; `ShopLinePanel` ของ super_admin แสดงรายชื่อเดียวกัน
- ที่เก็บ rich menu id ของ OA กลาง: ตารางเล็ก `platform_settings (key text pk, value jsonb, updated_at)` ใน migration เดียวกัน (key `platform_oa_rich_menu`) — ไม่ใช้ env เพราะต้องเขียนจาก runtime

### 5.4 Business Logic

#### 5.4.1 ลำดับการประมวลผลต่อ event

1. `OWNER-` code (เดิม) — ทำก่อนเสมอ ไม่ log เป็น intent ไม่ถูก gate ด้วย kill switch หรือ mode
2. Kill switch ปิด → จบ
3. Dedup: insert `platform_line_events` ด้วย `webhook_event_id`; ชน unique (23505) = เคยทำแล้ว ข้าม. Insert error อื่น (เช่น ตารางยังไม่มี) → ทำต่อแบบไม่ dedup
4. Rate limit ต่อ `line_user_id`: limit ใหม่ `platformBot` 20 ข้อความ/นาที แบบ `noDb` (memory/Redis) — เกิน = เงียบ ไม่ตอบ
5. `unfollow` → stamp `unfollowed_at` จบ
6. `follow` → upsert user, ตอบ greeting + quick reply 4 ปุ่ม
7. `mode = 'human'` และยังไม่ถึง `human_until`:
   - postback/ข้อความ `human_cancel` ("กลับไปคุยกับบอท") → กลับเป็น `bot` ตอบเมนู
   - อย่างอื่น → **บอทไม่ตอบ** (ทีมตอบใน OA Manager) แค่ log
8. `mode = 'bot'` → `parsePlatformPostback` หรือ `parsePlatformIntent` → `decideReply` → reply

#### 5.4.2 Intent (rule-based)

| Intent | Rich menu / quick reply (postback `data`) | คำที่พิมพ์แล้วจับได้ (ตัวอย่าง) |
|---|---|---|
| `pricing` | `a=pricing` | ราคา, เท่าไหร่, กี่บาท, แพ็กเกจ, แพคเกจ, ค่าบริการ, price, package |
| `pricing_plan_detail` | `a=plan&code=starter\|professional\|business\|enterprise` | — |
| `trial` | `a=trial` | ทดลอง, ลองใช้, ฟรี, สมัคร, demo, เดโม, เริ่มยังไง |
| `trial_demo` | `a=demo&type=<BusinessType>` | — |
| `line_setup` | `a=line_setup` | เชื่อม line, เชื่อมไลน์, ตั้งค่า line, webhook, liff, token, channel, rich menu ไม่ขึ้น, จองไม่ได้ |
| `line_setup_step` | `a=line_step&n=1..6` | — |
| `line_setup_check` | `a=line_check` หรือ `a=line_check&link=<uuid>` | ตรวจ, เช็คการตั้งค่า |
| `human` | `a=human` | คุยกับคน, แอดมิน, เจ้าหน้าที่, พนักงาน, ติดต่อ, โทร, ขอสาย |
| `human_cancel` | `a=bot` | กลับไปคุยกับบอท, เมนู |
| `menu` | `a=menu` | สวัสดี, hello, hi, เมนู, ช่วย, help |
| `unknown` | — | ทุกอย่างที่เหลือ รวมรูป/สติกเกอร์/ไฟล์ |

**รหัสลับในแชท (`secret_warning`)** — ตรวจก่อน intent อื่นทุกตัว

- ข้อความที่มีลักษณะเป็น credential: สตริง hex 32 ตัว (Channel secret), สตริง base64 ยาว ≥ 100 ตัว (Channel access token), หรือคำว่า `secret` / `access token` ตามด้วยสตริงยาว ≥ 20 ตัว
- บอทตอบ: "อย่าส่ง Channel secret หรือ Access token ในแชท ให้วางในหน้า ตั้งค่า LINE ของ Portal เท่านั้น รหัสที่ส่งมาแล้วควรออกใหม่ใน LINE Developers" + ปุ่มลิงก์ `/portal/line-settings`
- **ไม่เก็บข้อความนั้น**: `platform_line_events.text` = `null`, `intent = 'secret_warning'`; ไม่ใส่ในอีเมล handoff; ไม่ `console.log` เนื้อข้อความ
- บอทไม่รับ credential ทางแชทไม่ว่ากรณีใด และไม่มี flow ไหนขอให้ลูกค้าพิมพ์มา
- กฎนี้ทำงานในโหมด `human` ด้วย (ตอบเตือน 1 ครั้ง แล้วเงียบต่อ)

กฎ parser

- normalize: trim, lower-case, ตัดช่องว่างซ้ำ, แปลง "ไลน์" → "line"
- ลำดับตรวจ: `secret_warning` → `human` → `line_setup` → `pricing` → `trial` → `menu` (คำเฉพาะก่อนคำกว้าง; "ฟรี" อยู่ท้ายเพราะกว้าง)
- postback `data` parse ด้วย `URLSearchParams` แล้ว validate ด้วย Zod allowlist (`a` ต้องอยู่ใน enum, `code` ต้องเป็น plan code จริง, `type` ต้องผ่าน `normalizeBusinessType`, `n` 1–6, `link` ต้องเป็น uuid) — ค่าไม่ผ่าน = `menu`
- ปุ่ม rich menu และ quick reply เป็น **postback + `displayText`** (เห็นเป็นข้อความในแชท แต่ server ไม่ต้องเดาคำ)

#### 5.4.3 คำตอบแต่ละหมวด

ทุกคำตอบปิดท้ายด้วย quick reply (≤ 13 ปุ่ม) ที่มี 4 ปุ่มหลักเสมอ + ปุ่มเฉพาะบริบท

**ราคา (`pricing`)** — 1 Flex carousel (4 bubble: Starter / Professional / Business / Enterprise) + ข้อความ 1 บรรทัดเรื่องค่าส่งข้อความ LINE ไม่รวม

- ข้อมูลจาก `pricingPlans` และ FAQ ราคา — **ต้องย้ายข้อมูลออกจาก `src/components/public/content.ts`** (ไฟล์นั้น import `@mui/icons-material` ไม่ควรถูกดึงเข้า route handler) ไปไว้ที่ `src/lib/subscription/plan-content.ts` (pure) แล้วให้ `content.ts` re-export — เว็บกับบอทจึงใช้ตัวเลขชุดเดียว (vitest ยืนยันว่าเท่ากัน)
- ปุ่มใน bubble: "ดูรายละเอียด" (`a=plan&code=`), "สมัครฟรี" (uri `/register`), Enterprise = "คุยกับฝ่ายขาย" (`a=human`)
- `pricing_plan_detail`: รายการ quota ของแพ็กเกจนั้น + ลิงก์ `/pricing`
- ห้ามคำว่า "มัดจำ" และ "ทดลองใช้ N วัน" (Starter ฟรีตลอด ไม่มีวันหมดอายุ — ตรงกับโมเดลธุรกิจ)
- ดู Open Question 2: ตัวเลขบนเว็บกับใน DB ยังไม่ตรงกันบางจุด (staff 3 / resource 10 ของ Starter, สาขา Business) บอทจะพูดตาม `plan-content.ts` — ต้องเคาะก่อน go-live

**ทดลองใช้ (`trial`)** — 1 Flex bubble

- หัวข้อ "เริ่มใช้ฟรี ไม่มีวันหมดอายุ" + 3 บรรทัด: 50 คิว/เดือน, 1 สาขา, 3 บริการ
- ปุ่ม 1 "สมัครใช้ฟรี" → `${APP_URL}/register?utm_source=line_oa&utm_medium=bot`
- ปุ่ม 2 "ลองเล่นก่อนสมัคร" → ตอบ quick reply ประเภทร้าน (12 ประเภทยอดนิยม + "อื่น ๆ" → `/sandbox-demo`) → `trial_demo` ตอบลิงก์ `/sandbox-demo/<slug>` ของประเภทนั้น (slug จาก `BUSINESS_SCENARIOS`)
- ปุ่ม 3 "ถามทีมงาน" → `a=human`

**วิธีเชื่อม LINE (`line_setup`)** — แยก 2 กรณีตามว่า `line_user_id` ตรงกับ `shops.platform_line_user_id` ของร้านไหนไหม

กรณี A: ยังไม่ผูกกับร้าน (คนส่วนใหญ่ช่วงแรก)

1. ข้อความสั้น: เชื่อม LINE ใช้เวลา 15–30 นาที มี 6 ขั้น
2. รูป `public/docs/line-setup-infographic.png` (image message, https)
3. Flex "6 ขั้นตอน" แต่ละขั้นกดได้ (`a=line_step&n=`) → คำอธิบายขั้นนั้น 3–5 บรรทัด + ลิงก์ที่ต้องเปิด (LINE Developers / OA Manager / `/portal/line-settings`)
4. ปุ่ม "เปิดคู่มือฉบับเต็ม (PDF)" → `public/docs/line-setup-walkthrough-th.pdf`
5. ปุ่ม "ให้บอทตรวจร้านของฉัน" → อธิบายวิธีผูก: เข้า `/portal/line-settings#owner-line` กด "ให้บอท QueueBooking ช่วยตรวจการตั้งค่า" แล้วส่งรหัสมาที่แชทนี้ (ใช้ flow `OWNER-` เดิม)

เนื้อหา 6 ขั้นเก็บที่ `answers.ts` ชุดเดียว โดยอิงขั้นตอนใน `docs/guides/line-setup-walkthrough.mjs` (flow ใหม่ที่ webhook + LIFF สร้างอัตโนมัติ) — ไม่อ้าง PDF เก่า `line-setup-guide.pdf` ที่ยังเป็นแบบ manual

กรณี B: ผูกกับร้านแล้ว → `line_setup_check` อัตโนมัติ

`bot-server.ts` โหลดร้าน (ด้วย `shop_id` ที่ได้จากการ match `platform_line_user_id` — **ไม่รับ shop id จาก client**) แล้วสร้าง input ให้ `diagnoseSetup`:

| ตรวจ | แหล่งข้อมูล | ไม่ผ่าน → บอทบอก |
|---|---|---|
| มีสาขา / บริการ / เวลาทำการ | `buildSetupStatus` (กฎเดียวกับ dashboard, existence query แบบ `loadSetupStatuses`) | ลิงก์ `/portal/branches` / `/portal/services` / `/portal/working-hours` |
| มี Channel access token | `shops.line_channel_access_token` not null | ขั้นที่ 3 + ลิงก์ `/portal/line-settings` |
| มี Channel secret | `shops.line_channel_secret` not null | เหมือนบน |
| Token ใช้ได้ | LINE `GET /v2/bot/info` ด้วย token ร้าน (timeout 3 วิ) | "Token ไม่ถูกต้องหรือถูกออกใหม่ ให้คัดลอกใหม่" |
| Webhook URL ถูก + เปิด Use webhook | LINE `GET /v2/bot/channel/webhook/endpoint` → `endpoint` เทียบ `webhookUrl(appUrl, shopKey)`, `active` | URL ไม่ตรง → กดปุ่ม "ตั้ง Webhook อัตโนมัติ" ใน portal; `active=false` → "เปิดสวิตช์ Use webhook ใน LINE Developers" (ไม่มี API ให้เปิดแทน) |
| มี LIFF ID | `shops.liff_id` | กด "สร้าง LIFF อัตโนมัติ" ใน portal |
| มีคิวแรก | step `first_booking` | ลิงก์ลองจองจาก LIFF ของร้าน (`resolveCustomerLiffUrl` tab booking) |
| Rich menu เผยแพร่แล้ว | `shops.rich_menu_published_at` | แนะนำ (ไม่ใช่ error) → `/portal/rich-menu` |

- ผลลัพธ์: 1 Flex "ร้าน <ชื่อ> ตั้งค่าแล้ว N/5" รายการติ๊กถูก/ค้าง + **ขั้นแรกที่ค้างเท่านั้น** แสดงคำแนะนำเต็ม + ปุ่มลิงก์ไปหน้าที่แก้ (เปิดเบราว์เซอร์ ต้อง login) + ปุ่ม "ตรวจอีกครั้ง" (`a=line_check`)
- ครบทุกข้อ → "ร้านพร้อมรับคิวแล้ว" + ปุ่มลองจอง
- ผล LINE API ของร้าน cache ด้วย `cached('platform-bot:line-check:{shopId}', { ttlSeconds: 30 })`; LINE API ล่ม/timeout → แสดงเฉพาะข้อที่ตรวจจาก DB ได้ + "ตรวจการเชื่อมต่อกับ LINE ไม่ได้ชั่วคราว"
- **ห้ามส่ง token / secret / ส่วนใดของมันกลับในแชท** — บอทพูดแค่ "มี / ไม่มี / ใช้ไม่ได้"
- **เลือกร้าน**: LINE 1 คนผูกได้หลายร้าน — ผูก 1 ร้าน = ตรวจทันที; ผูก ≥ 2 ร้าน = บอทถาม "ตรวจร้านไหน" เป็น quick reply ชื่อร้าน (สูงสุด 12 ร้าน เรียงตาม `linked_at` ล่าสุด + ปุ่ม "เมนู"; label ตัดที่ 20 ตัวอักษร) ปุ่มเป็น postback `a=line_check&link=<link id>`; ปุ่ม "ตรวจอีกครั้ง" ในการ์ดผลตรวจพก `link` เดิมไว้ จึงไม่ถามซ้ำ; หัว Flex บอกชื่อร้านเสมอ

**คุยกับคน (`human`)**

1. set `mode='human'`, `human_requested_at=now`, `human_until=now+24h`
2. ตอบตามเวลา (Asia/Bangkok, ใช้ helper เวลา Bangkok ของโปรเจกต์ ไม่ใช้ clock ของ server ตรง ๆ):
   - ในเวลา จ-ศ 09:00–18:00 → "ส่งเรื่องให้ทีมงานแล้ว พิมพ์คำถามทิ้งไว้ได้เลย ทีมงานจะตอบในแชทนี้"
   - นอกเวลา / เสาร์-อาทิตย์ → "ตอนนี้นอกเวลาทำการ (จ-ศ 09:00–18:00) ทีมงานจะตอบในวันทำการถัดไป ถ้าระบบล่มใช้งานไม่ได้ แจ้งคำว่า 'ระบบล่ม' ได้ตลอด 24 ชม."
   - quick reply เดียว: "กลับไปคุยกับบอท" (`a=bot`)
3. แจ้งทีม: `sendSalesEmail` ถึง `SALES_NOTIFY_EMAIL` หัวข้อ `[LINE OA] ขอคุยกับคน — <display name>` เนื้อหา: ชื่อ LINE, ร้านที่ผูก (ถ้ามี) + แพ็กเกจ, 5 ข้อความล่าสุดจาก `platform_line_events`, ลิงก์เปิด LINE OA Manager — ทุกค่า `escapeHtml`. ส่ง **1 ฉบับต่อ user ต่อ 30 นาที** (dedup จาก `human_requested_at`)
4. ข้อความถัด ๆ ไปของ user ระหว่าง `human` → บอทเงียบ, log ไว้
5. กลับเป็น `bot` เมื่อ: user กด "กลับไปคุยกับบอท" / super_admin กดปิดเคส / เลย `human_until`
6. คำว่า "ระบบล่ม" ระหว่างโหมด human นอกเวลา → อีเมลฉบับที่สองหัวข้อ `[P1]` (ไม่ติด dedup 30 นาที, จำกัด 1 ฉบับ/ชม./user)

**Greeting (`follow`) / `menu`** — ข้อความต้อนรับ 2 บรรทัด + quick reply 4 ปุ่ม + บรรทัดแจ้งว่า "แชทนี้มีระบบตอบอัตโนมัติ และบันทึกข้อความเพื่อปรับปรุงบริการ"

**`unknown`** — "ยังตอบเรื่องนี้ไม่ได้ เลือกหัวข้อด้านล่าง หรือกดคุยกับคน" + quick reply 4 ปุ่ม; `unknown_streak` +1 และเมื่อ ≥ 2 → ปุ่ม "คุยกับคน" ขึ้นเป็นปุ่มแรกพร้อมข้อความชวน; intent ที่ match รีเซ็ต streak. รูป/สติกเกอร์/ไฟล์ = `unknown` แบบไม่นับ streak

#### 5.4.4 Rich menu ของ OA กลาง

- Layout `grid2x2` (2500×1686) จาก `src/lib/line/rich-menu/layouts.ts` — 4 ปุ่ม: ราคา / ทดลองใช้ / วิธีเชื่อม LINE / คุยกับคน, chat bar text "เมนู QueueBooking" (≤ 14 ตัวอักษร)
- ทุกปุ่มเป็น **postback** (`a=pricing|trial|line_setup|human`) + `displayText` — builder เดิม `buildRichMenuRequest` สร้าง action แบบ LIFF/message ของร้าน จึงเพิ่ม builder เฉพาะ `buildPlatformRichMenuRequest` ใน `src/lib/platform-bot/rich-menu.ts` (ใช้ cell จาก `layouts.ts` ชุดเดียวกัน ไม่แตะ schema rich menu ของร้าน)
- รูป: ไฟล์ static `public/images/platform-oa/rich-menu.png` (ทำจาก artifact UI ที่ออกแบบไว้, ≤ 1 MB) — server อ่านไฟล์แล้วตรวจขนาดด้วย `image-size.ts` ก่อนอัปโหลด
- Publish ผ่าน `POST /api/admin/platform-oa/rich-menu`: `createRichMenu` → `uploadRichMenuImage` → `setDefaultRichMenu` ด้วย token ของ OA กลาง; ขั้นไหนพัง ลบ menu ที่เพิ่งสร้าง; สำเร็จแล้วลบอันเก่า best-effort และเก็บ id ใน `platform_settings`
- UI: การ์ดเล็กบน `/portal/shop-subscriptions` (ข้างสถานะ OA กลางที่มีอยู่) แสดง id + วันที่ + ปุ่มเผยแพร่/ยกเลิก (`useConfirm`)

#### 5.4.5 การตั้งค่า LINE OA Manager ที่ต้องทำคู่กัน (manual, อยู่ใน runbook)

- Response settings: **Chat = เปิด, Webhook = เปิด, Auto-response messages = ปิด, Greeting message = ปิด** (บอทส่ง greeting เอง) — ไม่งั้นลูกค้าได้ 2 คำตอบ
- ทีมตอบเคส human ใน OA Manager ตามเดิม; ข้อความที่ทีมพิมพ์ไม่ผ่าน webhook

#### 5.4.6 ผูกหลายคน / หลายร้าน และการแจ้งเตือน

- **ผูก** (`linkPlatformLineFromCode` แก้): หา ร้านจาก hash ของรหัสเหมือนเดิม แล้ว **insert แถวใน `shop_platform_line_links`** แทนการเขียนทับ `shops.platform_line_user_id`; คู่ (ร้าน, LINE) มีอยู่แล้ว = อัปเดต `display_name` / ล้าง `blocked_at` ตอบว่า "ผูกอยู่แล้ว"; ร้านครบ 5 คน = ไม่ผูก ตอบ "ร้านนี้ผูกครบ 5 คนแล้ว ให้เจ้าของร้านลบคนเดิมก่อน"; ล้างรหัสหลังใช้ทุกกรณี. ตารางยังไม่มี = ทางเดิม (เขียน column เดียว)
- **คำตอบหลังผูก** เพิ่มปุ่ม quick reply "ตรวจการเชื่อมต่อร้านนี้" (`a=line_check&link=`)
- **แจ้งเตือน** (`safePushOwnerLine` แก้): ช่อง platform ส่งถึง **ทุกคนที่ผูกกับร้าน** ที่ `blocked_at` ว่าง ด้วย LINE multicast 1 request; สำเร็จ ≥ 1 คน = `sent: true, channel: 'platform'`; ไม่มีใครผูก / ส่งไม่ได้เลย = ตกไปช่อง OA ร้าน (`owner_line_user_id`) ตามเดิม. ผู้เรียกทุกตัว (โควตาการจอง, โควตา LINE หมด, อีเมลสรุป) ไม่ต้องแก้
  - ต้นทุน: multicast นับ 1 ข้อความต่อผู้รับ จากแพ็กเกจข้อความของ OA กลาง — ร้านผูก 3 คน = 3 ข้อความต่อการแจ้ง 1 ครั้ง
  - ปุ่ม "ทดสอบส่ง" ส่งเฉพาะคนที่เลือก (`only` + `link_id`)
- **unfollow / block** → stamp `blocked_at` ทุกแถวของ user นั้น (ไม่ลบ ร้านยังเห็นชื่อพร้อมป้าย); `follow` ใหม่ = ล้าง
- **ร้านถูกลบ / ปิด** (`shops.is_deleted`) → บอทไม่แสดงร้านนั้นในตัวเลือก และไม่ส่งแจ้งเตือน
- Pure rules + vitest: `src/lib/line/platform-links.ts` (`canAddLink`, `pickShopChoices`, `activeRecipients`, `linkOutcomeMessage`)

## 6. Security Considerations

- **Signature**: verify ด้วย `verifyLineSignature` + env `LINE_CHANNEL_SECRET` ก่อน parse body (เดิม) ไม่มีทางข้าม
- **Service role ใน webhook**: route นี้ใช้ `createAdminClient()` อยู่แล้ว (ไม่ใช่ `/api/public/*`); ร้านที่บอทอ่านได้ = ร้านที่มีแถวใน `shop_platform_line_links` ของ `line_user_id` จาก event ที่ผ่าน signature แล้วเท่านั้น. Postback พกได้แค่ `link` (uuid ของแถวผูก) และ server ตรวจ `link.line_user_id = ผู้ส่ง` ทุกครั้ง — ไม่รับ shop id / shop key จากข้อความ → เดา uuid ของคนอื่นก็ดูร้านเขาไม่ได้
- **การผูกบัญชี**: ใช้รหัสครั้งเดียว 15 นาที เก็บแค่ hash (กลไกเดิม); route สร้างรหัสใหม่เขียนได้เฉพาะ `profile.shop_id` ของผู้เรียก (role `shop_owner`) + rate limit
- **ไม่เปิดเผย credential**: คำตอบวินิจฉัยเป็น boolean/ข้อความเท่านั้น ไม่มี token, secret, LIFF id, email เจ้าของ; log ไม่เก็บ response ของ LINE API ที่มี token
- **Postback injection**: `data` validate ด้วย Zod allowlist; ค่าที่นำไปต่อ URL (`type`, `code`) มาจาก enum ไม่ใช่ string ดิบ
- **Abuse / flood**: rate limit ต่อ user 20/นาที; อีเมล handoff dedup 30 นาที; ข้อความเก็บตัดที่ 500 ตัวอักษร
- **Redelivery / replay**: dedup ด้วย `webhookEventId` unique
- **PDPA**: เก็บ LINE user id, display name, ข้อความที่พิมพ์ — แจ้งใน greeting, อัปเดตนโยบายความเป็นส่วนตัวหน้าเว็บ 1 บรรทัด, ลบ event เกิน 180 วัน, `unfollow` ไม่ลบทันทีแต่หยุดเก็บเพิ่ม (ไม่มี event เข้ามาอยู่แล้ว)
- **RLS**: ตารางใหม่เปิด RLS ไม่มี policy; route admin ตรวจ `super_admin` + audit log ทุก write
- **SQL injection / XSS**: ใช้ Supabase query builder (parameterized) ทั้งหมด; ข้อความลูกค้าที่ไปอยู่ในอีเมลผ่าน `escapeHtml`; หน้า admin render เป็น text ไม่ใช่ HTML
- **Kill switch**: `PLATFORM_BOT_ENABLED=false` ปิดบอททันทีโดยไม่ต้อง deploy โค้ดใหม่ (ต้อง redeploy env บน Vercel)

## 7. Performance Considerations

- ปริมาณคาดการณ์ต่ำ (หลักสิบ–ร้อยข้อความ/วัน) ไม่มีโหลดแบบ booking rush; ไม่ต้องใช้ Redis เป็นข้อบังคับ
- ต่อ 1 ข้อความ: 1 insert (dedup+log), 1 upsert user, 1 reply = ~3 round trip; `line_setup_check` เพิ่ม 5 existence query + 2 LINE API call (parallel, timeout 3 วิ, cache 30 วิ)
- LINE ต้องการ 200 เร็ว: งานที่ไม่จำเป็นต่อคำตอบ (อีเมล handoff, ดึง display name) ย้ายไป `after()` ของ Next.js
- Reply token หมดอายุเร็ว → ไม่มี retry reply; ล้มเหลว = log `console.error` แล้วจบ
- โควต้า: Phase 1 ไม่มี push จึงไม่กินแพ็กเกจข้อความของ OA กลาง. **ความเสี่ยง**: ตั้งแต่ 2027-02-01 LINE ไทยจำกัด Reply API ฟรี 25,000 ข้อความ/เดือน และต้องลงทะเบียนผ่าน Agency Partner — OA กลางอยู่ในขอบเขตด้วย ปริมาณ Phase 1 ต่ำกว่าเพดานมาก แต่ต้องตามประกาศเรื่องการลงทะเบียน
- สถิติ admin: aggregate จาก `platform_line_events` ช่วง ≤ 92 วัน มี index `(intent, created_at)`

## 8. Testing Plan

**Unit (vitest, เป้า coverage ≥ 80% ของ `src/lib/platform-bot/`)**

- `intents.test.ts`: ทุก intent จากคำตัวอย่าง, ข้อความที่มี secret/token ตัวอย่าง → `secret_warning` และ text ที่จะ log เป็น null, คำว่า "token" เฉย ๆ ไม่ถูกจับเป็น secret, คำกำกวม ("ฟรีไหม ราคาเท่าไหร่" → `pricing`), ไลน์/LINE/Line, ข้อความว่าง/ยาว 5,000 ตัว, postback ถูก/ผิดรูป/ค่าเกิน enum, `OWNER-` ไม่ถูกจับเป็น intent
- `conversation.test.ts`: bot→human→bot, หมด `human_until`, `unknown_streak` 0→2→รีเซ็ต, human mode เงียบ, เวลาทำการ (ศุกร์ 17:59 / 18:00, เสาร์, จันทร์ 08:59 / 09:00 เวลา Bangkok), dedup อีเมล 30 นาที
- `setup-diagnosis.test.ts`: ทุก combination สำคัญ — ไม่มี token, token เสีย, webhook URL ไม่ตรง, `active=false`, ไม่มี LIFF, ครบ 5/5, LINE API ล่ม (ผลบางส่วน), คืน "ขั้นแรกที่ค้าง" ถูกลำดับ, ไม่มี field ไหนใน output เป็น credential
- `messages.test.ts`: Flex ถูก schema (จำนวน bubble, quick reply ≤ 13, label ≤ 20, message ≤ 5 ต่อ reply), ไม่มีคำว่า "มัดจำ", URL เป็น https ทั้งหมด
- `plan-content.test.ts`: ราคาในบอท = ราคาใน `pricingPlans` ของเว็บ
- `rich-menu.test.ts`: areas 4 ช่องครอบเต็ม 2500×1686 ไม่ซ้อน, action เป็น postback ที่ parser รับได้ (round-trip)
- `platform-links.test.ts`: คนที่ 6 ถูกปฏิเสธ, ผูกซ้ำคู่เดิมไม่เพิ่มแถว, ผูก 1 ร้านไม่ถาม / ≥ 2 ร้านถาม / 13 ร้านตัดเหลือ 12, `blocked_at` ไม่อยู่ในผู้รับ, ร้านถูกลบไม่อยู่ในตัวเลือก, `link` ของคนอื่นใน postback = ปฏิเสธ
- `owner-line-server.test.ts` (เพิ่ม): 3 คนผูก = multicast 1 ครั้ง 3 ผู้รับ, multicast พัง = ตกไป OA ร้าน, ตารางไม่มี = ใช้ column เดิม

**Integration (route, mock LINE + Supabase)**

- signature ผิด → 401; `events: []` (ปุ่ม Verify) → 200
- `OWNER-` code ยังผูกได้เหมือนเดิม ทั้งตอนบอทเปิดและ kill switch ปิด
- event ซ้ำ `webhookEventId` → ตอบครั้งเดียว
- ตารางใหม่ไม่มี (migration ยังไม่รัน) → ยังตอบ `pricing` ได้ ไม่ 500
- handler throw → route ยัง 200
- `/api/admin/platform-oa/*`: role อื่น 403; close handoff เขียน audit log
- `/api/platform-line-links`: staff 403, `branch_manager` GET ได้ / POST-DELETE 403, `link_id` ของร้านอื่น = 404, ครบ 5 = 409, rate limit, audit log

**Manual QA (staging + OA ทดสอบ)**

1. Add friend → ได้ greeting ครั้งเดียว (ไม่มี greeting ของ OA Manager ซ้อน)
2. กด rich menu ครบ 4 ปุ่ม บน iOS + Android — Flex แสดงถูก ปุ่มลิงก์เปิดได้
3. พิมพ์คำถามอิสระ 20 แบบจากแชทจริงย้อนหลัง → บันทึกว่าจับได้กี่ข้อ (เป้า ≥ 70% ของคำถามใน 4 หมวด)
4. ผูกร้านทดสอบ 4 สภาพ (ไม่มี token / webhook ปิด / ไม่มี LIFF / ครบ) → บอทบอกขั้นถูกทุกสภาพ
5. กด "คุยกับคน" ในเวลา/นอกเวลา → ข้อความถูก, อีเมลถึงทีม, บอทเงียบ, ทีมตอบจาก OA Manager ได้, ปิดเคสแล้วบอทกลับมา
6. ส่งรูป / สติกเกอร์ / ข้อความรัว 30 ครั้ง → ไม่พัง ไม่ตอบเกิน limit
7. `PLATFORM_BOT_ENABLED=false` → เหลือแค่ผูกรหัส

## 9. Rollout Plan

- [ ] Review spec (Open Questions 1–4 เคาะแล้ว)
- [ ] แจ้งและรัน migration `202612210002_platform_oa_bot.sql` บน staging
- [ ] ตั้ง OA ทดสอบ + webhook staging; ทำ QA ข้อ 1–7
- [ ] Demo ให้ Project Owner / ทีมขายลองทักจริง 1 สัปดาห์ (UAT) เก็บคำที่บอทจับไม่ได้มาเติม keyword
- [ ] แจ้งและรัน migration บน production (additive, รันก่อน deploy ได้) — มี backfill ย้ายร้านที่ผูก OA กลางอยู่เดิมเข้า `shop_platform_line_links`; ตรวจจำนวนแถว = จำนวนร้านที่ `platform_line_user_id` ไม่ว่าง
- [ ] Deploy production โดย `PLATFORM_BOT_ENABLED=false` → ตรวจว่าผูกรหัสเดิมยังทำงาน
- [ ] ตั้งค่า LINE OA Manager ตามข้อ 5.4.5 → เผยแพร่ rich menu → เปิด `PLATFORM_BOT_ENABLED=true`
- [ ] Monitor 48 ชม.: Vercel log `[platform-webhook]`, อัตรา `unknown`, จำนวน handoff, อีเมลถึงทีม
- [ ] ทบทวนสถิติหลัง 2 และ 4 สัปดาห์ → ตัดสินใจ scope Phase 2
- Rollback: ปิด kill switch (ไม่ต้อง revert โค้ด); rich menu ยกเลิกได้จากปุ่ม admin; ตารางใหม่ปล่อยไว้ได้ ไม่มีโค้ดอื่นอ่าน

**ประมาณงาน (หยาบ ใช้ประกอบการวางแผน ไม่ใช่ใบเสนอราคา — ควร run `/estimate` หลัง spec ผ่าน)**

| งาน | ชม. |
|---|---|
| Migration + types + ย้าย plan content | 5 |
| intents / conversation / answers + tests | 14 |
| setup-diagnosis + bot-server (LINE check, cache) + tests | 14 |
| Flex / quick reply builders + tests | 10 |
| ขยาย webhook route (dedup, rate limit, follow/unfollow, after) + tests | 8 |
| Human handoff (state, email, admin API + การ์ด) | 10 |
| Rich menu OA กลาง (builder, publish API, การ์ด, รูป) | 8 |
| ผูกหลายคน / หลายร้าน: ตาราง + backfill, `/api/platform-line-links`, `PlatformLineLinksCard`, แก้ `linkPlatformLineFromCode` + `safePushOwnerLine` (multicast) + `/api/admin/shop-line`, เลือกร้านในแชท, tests | 19 |
| Stats API + การ์ดสรุปอย่างง่าย | 6 |
| QA + UAT fix + runbook ตั้งค่า OA Manager | 12 |
| **รวม** | **~106 ชม.** (ก่อน buffer) |

## 10. Open Questions

- [x] **1. ขอบเขต Phase 1** — ยืนยันแล้วตามผลวิเคราะห์ 2026-12-21: rule-based ไม่มี LLM, บอทวินิจฉัยแต่ไม่แก้ค่าตั้งแทนร้าน, ทีมยังตอบใน LINE OA Manager, ครอบทั้งเจ้าของร้านเดิมและคนสนใจซื้อ
- [x] **2. ตัวเลขแพ็กเกจ** — เคาะแล้ว 2026-12-21: บอทพูดตามหน้าเว็บ (`pricingPlans`) เท่านั้น ไม่พูดข้อจำกัดที่เว็บไม่ได้เขียน (staff / resource ของ Starter) ความไม่ตรงระหว่างเว็บกับ DB เป็นงานแยก ไม่อยู่ใน Phase 1
- [x] **3. เจ้าของร้านสร้างรหัสผูก OA กลางเอง** — เคาะแล้ว 2026-12-21: เปิด ตามข้อ 5.3 (`create_platform_code`)
- [x] **4. ช่องทางรับเคส "คุยกับคน"** — เคาะแล้ว 2026-12-21: เข้า Sales Inbox **และ** ส่งอีเมลถึง `SALES_NOTIFY_EMAIL` ไม่ push LINE กลุ่ม ก่อนทำต้องตรวจว่าตารางของ Sales Inbox ที่จะใช้ (`upgrade_requests` หรือ `contact_leads`) มีใน production; ไม่มี = อีเมลยังต้องออก
- [x] **11. ผูกหลายคน / หลายร้าน** — เคาะแล้ว 2026-12-21: ทำทั้งคู่ใน Phase 1, ร้านจัดการเองในหน้า Portal, แจ้งเตือนส่งทุกคนที่ผูก (ข้อ 5.4.6)
- [ ] 12. เพดาน 5 คนต่อร้านเหมาะไหม และแจ้งเตือนส่งทุกคน = กินข้อความ OA กลางคูณจำนวนคน — ต้องดูแพ็กเกจข้อความของ OA กลางว่าพอ
- [ ] 5. `human_until` 24 ชม. เหมาะไหม — เคสทักเย็นวันศุกร์จะกลับเป็นบอทก่อนทีมตอบวันจันทร์; ทางเลือกคือ "ถึงสิ้นวันทำการถัดไป"
- [ ] 6. เก็บข้อความแชท 180 วันพอไหม และต้องแก้หน้านโยบายความเป็นส่วนตัวโดยใครอนุมัติ
- [ ] 7. คำว่า "ระบบล่ม" เป็น trigger P1 นอกเวลา — มีเบอร์/ช่องทาง on-call จริงรองรับหรือยัง ถ้ายังไม่มีควรตัดออกจากข้อความบอท
- [ ] 8. รูป rich menu ใช้ดีไซน์จาก artifact ที่ทำไว้เลย หรือให้ designer ทำไฟล์จริง 2500×1686
- [ ] 9. OA กลางต้องลงทะเบียน Reply API ผ่าน Agency Partner ก่อน 2027-02-01 หรือไม่ — รอรายชื่อ agency จาก LINE
- [ ] 10. ยังไม่ได้ทดสอบกับ OA จริง: postback จาก rich menu พร้อม `displayText`, `webhookEventId` ใน payload, และพฤติกรรม Chat + Webhook เปิดพร้อมกันบน OA กลาง — ต้องยืนยันใน QA ข้อ 1–2 ก่อนล็อกดีไซน์


## 11. Implementation Notes (2026-12-21)

สถานะ: เขียนโค้ดครบตาม Phase 1 แล้ว ยังไม่ได้รัน migration `202612210002_platform_oa_bot.sql` ยังไม่ได้ทดสอบกับ LINE OA / DB จริง ยังไม่ได้ commit

ส่วนที่ต่างจาก spec:
- Chat bar text ใช้ "เมนูช่วยเหลือ" เพราะ LINE จำกัด 14 ตัวอักษร ("เมนู QueueBooking" ยาวเกิน)
- `platform_line_users` มี column เพิ่ม `human_notified_at`, `p1_notified_at` ไว้กันส่งอีเมลซ้ำ (30 / 60 นาที)
- คำเตือนเรื่อง secret ตอบทุกครั้งที่เจอ แม้อยู่ในโหมดคุยกับคน (spec เขียนว่าเตือนครั้งเดียว)
- ปุ่มและข้อความที่ลูกค้าเห็นใช้คำว่า "ติดต่อเจ้าหน้าที่" แทน "คุยกับคน" (เปลี่ยน 2026-12-21 ตามที่เจ้าของงานสั่ง) พิมพ์คำเดิมยังเข้า intent เดิม
- ถ้ายังไม่รัน migration บอทตอบได้แต่ไม่เก็บ state (ไม่มีโหมดคุยกับคน ไม่กันซ้ำ ไม่มีสถิติ)

ยังไม่ได้ทำ:
- แผนของร้านที่ผูกไว้ในอีเมล handoff
- `created_by` ของแถว link (ไม่ได้เก็บว่าใครสร้างรหัส)
- บรรทัดเรื่อง log แชตในหน้า privacy policy
- Runbook การตั้งค่า LINE OA Manager (โหมดตอบกลับต้องเปิด webhook)
- Test ระดับ route ของ `/api/platform-line-links` (สิทธิ์ตาม role)
