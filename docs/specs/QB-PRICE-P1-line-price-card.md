# Technical Specification: การ์ดราคาใน LINE ของร้าน (ปุ่ม "ราคา" / พิมพ์ "ราคา")

**Ticket:** QB-PRICE-P1
**Author:** GoAlong Dev Team (ร่างโดย Claude)
**Date:** 2026-12-26
**Status:** เขียน code แล้ว (2026-12-26) ยังไม่ commit ยังไม่รัน migration ยังไม่ทดสอบกับ LINE OA จริง

**ที่ทำต่างจากร่างนี้**
- สวิตช์บันทึกผ่าน `PATCH /api/price-card { enabled }` ไม่ใช่ `/api/line-settings` (route นั้นบันทึกทั้งฟอร์มพร้อม token)
- ตัวอย่างการ์ดใน portal วาดเป็น HTML จาก `describePriceItem` (ข้อความชุดเดียวกับการ์ดจริง) ไม่ได้แก้ `flex-canvas.ts` จึงไม่มีปัญหา CORS ของรูป (Open Question 11 ตกไป)
- แบบ list ตัด bubble ตามขนาดจริงให้ไม่เกิน 45 KB (เทสต์พบว่า 30 บริการชื่อยาว + ช่วงเวลาเต็ม เกิน 50 KB ของ LINE)
- Open Questions 1–4 ใช้ค่าที่ร่างนี้เสนอ: ค่าเริ่มต้นเปิด, template ไม่เปลี่ยนชนิดปุ่ม, บริการไม่มีราคาไม่ออกการ์ด, ไม่มีสวิตช์ตอบราคาตอนปิด Auto Reply
- ชื่อสนามใช้กฎเดียวกับ LIFF ("รหัส - ชื่อ") vspin จึงได้ "Court 1 - A", "Court2 - b", "Mini Court (4.4*8) - C"

**ตัดสินแล้ว (PO, 2026-12-26)**
- เป็นฟีเจอร์ของ product ใช้ได้ทุกร้าน ไม่ออก CR ให้ร้านใดร้านหนึ่ง
- รูปแบบหลักของการ์ด = **แบบการ์ดเมสเสจ** (Flex carousel: 1 รายการราคา = 1 การ์ด มีรูป ชื่อ ราคา ปุ่มจอง ปัดซ้ายขวา) แบบรายการในการ์ดเดียวเหลือเป็นทางสำรองเมื่อรายการเกิน 12 (ข้อ 5.4 ข้อ 6)
- ตัวอย่างหน้าจอ: https://claude.ai/artifact/2NS2YpceA8KQCD3FJqmbCm (หน้า "ตัวอย่างร้าน vspin" หน้าจอ 5)

---

## 1. Overview

ลูกค้าของร้านถามราคาในแชท LINE บ่อยที่สุด แต่ตอนนี้บอทของร้าน (`/api/line/webhook/[shopKey]`) ไม่รู้จักคำถามนี้ `parseIntent` ไม่มี intent ราคา ข้อความ "ราคา" จึงตกไปที่ `unknown` และได้ข้อความ fallback หรือไม่ได้คำตอบเลย ที่แย่กว่านั้นคือ rich menu template ของ 9 ประเภทธุรกิจมีปุ่ม "บริการ & ราคา" / "ราคา / รอบ" / "แพ็กเกจ & ราคา" อยู่แล้ว (`src/lib/line/rich-menu/templates.ts` ส่งข้อความ "ขอดูบริการและราคา" ฯลฯ) ร้านที่เผยแพร่ template เหล่านี้จึงมีปุ่มที่กดแล้วไม่ได้ราคา ร้านต้องทำรูปราคาเองแล้วตอบมือ

ฟีเจอร์นี้ให้บอทตอบ **การ์ดราคาแบบการ์ดเมสเสจ** (Flex carousel หน้าตาแบบ "การ์ดเมสเสจ" ของ LINE OA Manager ซึ่งตัวจริงส่งผ่าน API ไม่ได้) ที่สร้างจากข้อมูลราคาในระบบ (ราคาบริการ, ราคาสนาม/ห้อง, ราคาตามช่วงเวลา, ส่วนลดจองต่อเนื่อง) ชุดเดียวกับที่ LIFF ใช้คิดเงิน ร้านแก้ราคาที่เดียว การ์ดเปลี่ยนตาม ส่งเป็น reply จึงไม่กิน push quota ของร้าน ใช้ได้ทุกร้านทุกแพ็กเกจ

## 2. Goals

- ลูกค้าพิมพ์ "ราคา" หรือกดปุ่มราคาใน rich menu แล้วได้การ์ดราคาของร้านภายในการตอบครั้งเดียว พร้อมปุ่ม "จองคิว"
- ราคาบนการ์ดมาจากแหล่งเดียวกับที่ `quoteOrder` ใช้ ไม่มีที่กรอกราคาแยกสำหรับการ์ด
- ปุ่ม template เดิมที่ร้านเผยแพร่ไปแล้ว ("ขอดูบริการและราคา" ฯลฯ) ใช้ได้ทันทีหลัง deploy ไม่ต้องเผยแพร่ rich menu ใหม่
- ทุกคำตอบเป็น reply message (ฟรี) ไม่มี push
- ร้านปิดได้ และดูตัวอย่างการ์ดของตัวเองก่อนได้ที่ `/portal/line-settings`
- ร้านที่ไม่มีราคาในระบบ (ทุกบริการ 0 บาท) ได้พฤติกรรมเดิมทุกอย่าง

## 3. Non-goals (ไม่ทำใน Phase 1)

- ช่องให้ร้านพิมพ์ข้อความ/โปรโมชันเพิ่มบนการ์ด หรืออัปโหลดรูปราคาของร้านเองมาตอบแทน (Phase 2)
- แสดงแพ็กเกจชั่วโมง (`credit_packages`) และเมนู F&B บนการ์ด
- ราคาแยกรายสาขาแบบละเอียด (กฎราคาเฉพาะสาขาไม่แจกแจง การ์ดบอกให้ดูราคาจริงตอนเลือกเวลา ดูข้อ 5.4)
- ปุ่ม "จองคิว" บนการ์ดที่เลือกสนาม/บริการนั้นไว้ให้ใน LIFF (Phase 1 เปิดหน้าจองปกติ)
- ให้ร้านเลือกรูปแบบการ์ดเอง (ระบบเลือกจากข้อมูลของร้าน)
- ถามราคาเจาะจง ("สนาม 3 วันเสาร์ 2 ทุ่มเท่าไหร่") และการคำนวณยอดรวมในแชท
- เพิ่ม "ราคา" ใน quick reply ของข้อความ fallback
- สถิติจำนวนครั้งที่ถามราคา / conversion ไปเป็นการจอง
- บอท OA กลาง QueueBooking (`/api/line/webhook/platform`) ซึ่งมี intent "ราคา" ของตัวเองสำหรับราคาแพ็กเกจระบบ ไม่แตะ
- แอปมือถือ (`mobile/`) ไม่เกี่ยว

## 4. User Stories

- As a **ลูกค้าของร้าน**, I want to กดปุ่ม "ราคา" ใน rich menu หรือพิมพ์ "ราคาเท่าไหร่" แล้วเห็นราคาทุกบริการในแชท, so that ตัดสินใจจองได้โดยไม่ต้องรอแอดมินตอบ
- As a **ลูกค้าสนามกีฬา**, I want to เห็นราคาตามช่วงเวลา (กลางวัน / หัวค่ำ / เสาร์-อาทิตย์) และส่วนลดจองต่อเนื่อง, so that เลือกรอบที่คุ้มได้
- As a **เจ้าของร้าน**, I want to แก้ราคาที่ `/portal/services` หรือ `/portal/resources` ที่เดียวแล้วการ์ดใน LINE เปลี่ยนตาม, so that ไม่ต้องทำรูปราคาใหม่ทุกครั้งที่ปรับราคา
- As a **เจ้าของร้าน**, I want to ดูตัวอย่างการ์ดราคาของร้านและปิดได้, so that มั่นใจว่าลูกค้าเห็นข้อมูลถูกก่อนเปิดใช้
- As a **เจ้าของร้านที่ปิด Auto Reply เพื่อตอบแชทเอง**, I want to ให้ปุ่มราคาใน rich menu ยังตอบการ์ดได้, so that คำถามซ้ำ ๆ ไม่ต้องตอบมือ แต่ข้อความอื่นยังเป็นของแอดมิน
- As a **ลูกค้าที่ใช้ LINE ภาษาอังกฤษ**, I want to ได้การ์ดเป็นภาษาอังกฤษ, so that อ่านเข้าใจ (ชื่อบริการเป็นภาษาที่ร้านกรอก)

## 5. Technical Design

### 5.1 Architecture

```
ลูกค้า
 ├─ พิมพ์ "ราคา…" / กดปุ่ม template เดิม (message "ขอดูบริการและราคา")
 │      └─ webhook → handleTextEvent → parseIntent = ask_price      (ผ่าน gate auto_reply_enabled)
 └─ กดปุ่ม rich menu ชนิดใหม่ price_card (postback action=price_card)
        └─ webhook → handlePostbackEvent                            (ก่อน gate เหมือน postback อื่น)
                         │
                         ▼
        replyPriceCard(admin, shop, { userId, replyToken, lang })   src/lib/line/price-card-server.ts
          1. isPriceCardEnabled(shop)                 ปิด → ตอบแบบเดิม (ดู 5.4)
          2. rate limit ต่อ LINE user (memory)
          3. cached('price-card:{shopId}', 60s) → loadPriceCardData   services + resources + pricing + hints
          4. buildPriceCardModel(data)                pure   src/lib/line/price-card.ts
          5. priceCardFlex(model, { lang, bookingUrl })      src/lib/line/messages-price.ts
          6. replyMessage(token, replyToken, [flex])  reply เท่านั้น
```

ไฟล์ใหม่

| ไฟล์ | หน้าที่ |
|---|---|
| `src/lib/line/price-card.ts` | กฎล้วน (pure + vitest): `buildPriceCardModel`, `isPriceCardEmpty`, `PRICE_CARD_POSTBACK`, `MAX_PRICE_CARDS`, การเลือก layout `cards` / `list` |
| `src/lib/line/price-card-server.ts` | `loadPriceCardData`, `isPriceCardEnabled` (อ่านแบบ defensive), `replyPriceCard` (ไม่ throw) |
| `src/lib/line/messages-price.ts` | `priceCardFlex(model, opts)` ตัวสร้าง Flex รับ `lang` เหมือน builder อื่น |
| `src/app/api/price-card/route.ts` | `GET` ตัวอย่างการ์ดของร้านสำหรับ portal |
| `src/components/line-settings/price-card-settings-card.tsx` | switch + ตัวอย่างการ์ด |
| `supabase/migrations/202612260001_price_card_reply.sql` | column `shops.price_card_enabled` |

ไฟล์ที่แก้: `src/lib/line/flex-canvas.ts` (วาด `hero` + carousel สำหรับ preview), `src/lib/intent/rule-based.ts`, `src/app/api/line/webhook/[shopKey]/route.ts`, `src/lib/line/rich-menu/schema.ts`, `line-request.ts`, `templates.ts` (ไม่บังคับ ดู 5.4 ข้อ 8), `src/components/rich-menu/button-editor.tsx`, `src/app/api/line-settings/route.ts`, `src/lib/i18n/dictionaries/line.ts` + `line-bot.ts` + `portal-settings.ts`, `src/lib/security/rate-limit.ts` (limit ใหม่ `priceCard`)

### 5.2 Data Model

Migration `202612260001_price_card_reply.sql` (additive, ใช้ `IF NOT EXISTS`)

```sql
alter table public.shops
  add column if not exists price_card_enabled boolean not null default true;
```

ไม่มีตารางใหม่ ไม่มี column ราคาใหม่ การ์ดอ่านจากของเดิม: `services` (`service_name`, `duration_minutes`, `price`, `active`, `is_deleted`), `booking_resources` (`unit_price`, `service_ids`, `branch_id`, active), `service_price_rules`, `services.consecutive_discount_*`, flag ร้าน `pricing_enabled`, `show_service_duration`, `liff_show_price_bands`, `liff_show_consecutive_discount`

ยังไม่รัน migration: `isPriceCardEnabled` อ่าน error = **เปิด** (ค่า default ของ column) การ์ดจึงทำงานได้ แต่กด switch ใน portal จะบันทึกไม่ได้ (ตอบ 503 ข้อความไทย) ถ้า PO เลือก default ปิด (Open Question 1) ให้กลับเป็น error = ปิด

```typescript
// src/lib/line/price-card.ts

/** ข้อมูลดิบที่ loader ส่งให้ตัวสร้าง model (ไม่มี id ที่ลูกค้าไม่ต้องเห็น) */
export interface PriceCardInput {
  services: Array<{ id: string; name: string; durationMinutes: number; price: number; imageUrl: string | null }>;
  /** resource ที่ active และมี unit_price > 0 */
  resources: Array<{
    id: string; unitPrice: number; serviceIds: string[] | null;
    name: string;                    // ชื่อที่ LIFF แสดงบนการ์ดสนาม (VERIFY field: resource_name / resource_code)
    zone: string | null;
    description: string | null;
    imageUrl: string | null;         // image_urls[0] ที่ผ่าน isOwnShopAssetUrl + https เท่านั้น
  }>;
  /** ผลของ loadShopPricingForMeta: {} = ร้านไม่ได้ใช้ราคาตามช่วงเวลา */
  pricing: Record<string, { rules: PriceRule[]; discount: ConsecutiveDiscount | null }>;
  showDuration: boolean;
  showPriceBands: boolean;
  showConsecutiveDiscount: boolean;
}

/** ราคาหนึ่งบรรทัดของบริการ */
export interface PriceCardLine {
  /** null = ราคาปกติทั้งวัน */
  weekdays: number[] | null;        // 0 = อาทิตย์ … 6 = เสาร์
  timeFrom: string | null;          // 'HH:MM'
  timeTo: string | null;            // 'HH:MM', '24:00' = สิ้นวัน
  priceMin: number;
  priceMax: number;                 // ต่างจาก priceMin เมื่อสนาม/ห้องราคาไม่เท่ากัน
}

export interface PriceCardService {
  name: string;
  durationMinutes: number | null;   // null เมื่อร้านปิด show_service_duration
  lines: PriceCardLine[];           // ว่าง = บริการนี้ไม่มีราคา แสดงชื่ออย่างเดียว
  discount: ConsecutiveDiscount | null;
  /** มีกฎเฉพาะสนาม/สาขาที่การ์ดไม่ได้แจกแจง */
  hasMoreDetail: boolean;
}

/** หนึ่งการ์ดของแบบการ์ดเมสเสจ: สนาม/ห้องหนึ่งตัว หรือบริการหนึ่งรายการ */
export interface PriceCardItem {
  kind: 'resource' | 'service';
  title: string;                    // ชื่อสนาม หรือชื่อบริการ
  subtitle: string | null;          // resource: zone / description (ตัด 60 ตัวอักษร); service: null
  serviceName: string | null;       // resource: ชื่อบริการที่สนามนี้ให้บริการ เมื่อร้านมีมากกว่า 1 บริการ
  imageUrl: string | null;
  durationMinutes: number | null;
  lines: PriceCardLine[];           // 1 บรรทัด = ราคาเดียว (ตัวเลขใหญ่); หลายบรรทัด = ช่วงเวลา
  discount: ConsecutiveDiscount | null;
  hasMoreDetail: boolean;           // มีกฎเฉพาะสาขาที่การ์ดไม่ได้แจกแจง
}

export interface PriceCardModel {
  /** cards = แบบการ์ดเมสเสจ (ค่าหลัก); list = ทางสำรองเมื่อรายการเกิน MAX_PRICE_CARDS */
  layout: 'cards' | 'list';
  cards: PriceCardItem[];           // ใช้เมื่อ layout = 'cards' (≤ 12)
  services: PriceCardService[];     // ใช้เมื่อ layout = 'list'
  /** รายการที่ตัดออกเพราะเกินขีดจำกัดของแบบ list */
  hiddenCount: number;
}
```

### 5.3 API Endpoints

```
GET  /api/price-card            → { data: { enabled, ready, empty, flex, model } }
PATCH /api/line-settings        → รับ key ใหม่ price_card_enabled (optional, เขียนเฉพาะเมื่อส่งมา)
GET  /api/line-settings         → ส่ง price_card_enabled เพิ่ม
POST /api/line/webhook/[shopKey]  → ไม่เปลี่ยน contract; เพิ่ม intent ask_price + postback action=price_card
PATCH /api/rich-menu, POST /api/rich-menu/publish → ไม่เปลี่ยน; schema รับ action type ใหม่ price_card
```

- `GET /api/price-card`: `requireAuthContext({ roles: ['shop_owner', 'branch_manager', 'staff'] })` อ่านอย่างเดียว tenant scope ด้วย `profile.shop_id` คืน Flex ภาษาไทย (สิ่งที่ลูกค้าไทยเห็น) ให้ portal วาดด้วย `drawFlexBubble` (ทีละ bubble ของ carousel); `ready: false` เมื่อยังไม่รัน migration; `empty: true` เมื่อไม่มีราคาจะแสดง ไม่ใช้ cache (เจ้าของเพิ่งแก้ราคาต้องเห็นทันที)
- `PATCH /api/line-settings { price_card_enabled }`: role เดิมของ route, audit log `price_card_reply_changed`
- ไม่มี public route ใหม่

### 5.4 Business Logic

**1) Intent `ask_price`** (`src/lib/intent/rule-based.ts`)

- เพิ่ม `'ask_price'` ใน `Intent`
- ไทย: `/ราคา|กี่บาท|ค่าบริการ|ค่าสนาม|ค่าเช่า|ค่าใช้จ่าย|เรท/` ไม่ใส่ "เท่าไหร่" เดี่ยว ๆ เพราะ "รอคิวอีกเท่าไหร่" ไม่ได้ถามราคา
- ลำดับ: หลัง `ask_available_slots` และ `cancel_booking`, **ก่อน** `book_queue` ("จองราคาเท่าไหร่" = ถามราคา) ข้อความที่ระบบส่งเอง ("จองคิว {date} {time}", "เช็คคิวของฉัน", "ยกเลิกคิว", echo "ยืนยันคิว…") ไม่มีคำเหล่านี้หรือถูกจับก่อนถึง parser จึงไม่เปลี่ยน
- อังกฤษ (ใน `englishIntent`, whole word, หลัง cancel/reschedule/check ก่อน book): `\bprices?\b|\bpricing\b|\bhow much\b|\brates?\b|\bfees?\b|\bcost\b`; ปุ่มอังกฤษส่ง "Prices"
- ข้อความของปุ่ม template เดิมทุกอัน ("ขอดูบริการและราคา", "ขอดูราคาและรอบ", "ขอดูราคาและโปรโมชัน", "ขอดูแพ็กเกจและราคา", "ขอดูคอร์สและราคา") ต้องได้ `ask_price` (มี vitest ยืนยัน)
- `isCheckQueueText` ไม่กระทบ: ข้อความเช็คคิวไม่มีคำราคา

**2) ทางเข้า 2 ทาง และกฎ Auto Reply**

| ทางเข้า | Auto Reply เปิด | Auto Reply ปิด |
|---|---|---|
| พิมพ์ข้อความ / ปุ่ม `message` | ตอบการ์ด | ไม่ตอบ (ร้านเลือกตอบมือ) — เหมือนเดิม |
| ปุ่ม rich menu ชนิด `price_card` (postback) | ตอบการ์ด | **ตอบการ์ด** — ปุ่มที่ร้านวางเองถือว่าตั้งใจให้ตอบ และ postback อยู่ก่อน gate อยู่แล้ว |

**3) การ์ดปิด / ไม่มีราคา → พฤติกรรมเดิม**

- `price_card_enabled = false` หรือ `isPriceCardEmpty(model)` (ไม่มีบริการ active หรือทุกบริการไม่มีราคา > 0 จากทุกแหล่ง): ทาง text ทำต่อเหมือน intent `unknown` (ตอบ fallback ถ้าร้านเปิด `fallback_reply_enabled` ไม่งั้นเงียบ), ทาง postback ตอบ text `lineBot.price_ask_staff` ("ร้านยังไม่ได้ลงราคาในระบบค่ะ กรุณาสอบถามเจ้าหน้าที่") เพราะกดปุ่มแล้วเงียบดูเหมือนพัง
- loader error: log `[price_card_failed]` แล้วทำเหมือนไม่มีราคา ห้ามทำให้ webhook ตอบไม่ใช่ 200

**4) ราคาของบริการหนึ่ง** (`buildPriceCardModel`, กฎเดียวกับ `quoteOrder` ข้อ 1)

ฐานราคา (`base`) ของบริการ:
- resource ที่ให้บริการนี้ (`resourceServesService`) และ `unit_price > 0` → ช่วง `min–max` ของ `unit_price` เหล่านั้น; ถ้ามี resource ที่ให้บริการนี้แต่ `unit_price` เป็น 0 และ `services.price > 0` ให้รวม `services.price` เข้าในช่วงด้วย
- ไม่มี resource มีราคา → `services.price`
- ได้ 0 ทั้งหมด → บริการนี้ไม่มี base

เมื่อ `pricing[serviceId]` มีกฎ และร้านเปิด `liff_show_price_bands`:
- แสดงเฉพาะกฎระดับร้าน (`resource_id` และ `branch_id` เป็น null) เป็นบรรทัดช่วงเวลา จัดกลุ่มกฎที่เวลา+ราคาเท่ากันข้ามวัน ("จ–ศ 08:00–17:00 400 บาท", "ส–อา 08:00–24:00 500 บาท"); `time_to = 00:00` แสดง "24:00"
- มี base → เพิ่มบรรทัดท้าย "เวลาอื่น {base}" เฉพาะเมื่อกฎไม่ครอบคลุมทั้งวันทำการ (Phase 1 ตรวจแค่ว่ากฎรวมกันครบ 00:00–24:00 ทุกวันหรือไม่ ไม่เทียบ `working_hours`)
- แบบ list: มีกฎเฉพาะ resource / สาขา → `hasMoreDetail = true` การ์ดขึ้น "บางสนาม/สาขาราคาต่างกัน ดูราคาจริงตอนเลือกเวลา"; แบบ cards: กฎเฉพาะ resource แสดงบนการ์ดของสนามนั้นเลย เหลือเฉพาะกฎเฉพาะสาขาที่ตั้ง `hasMoreDetail` (ดูข้อ 6)
- ร้านปิด `liff_show_price_bands` แต่มีกฎ → แสดงเป็นช่วง "เริ่มต้น {min} บาท" (min ของกฎและ base) ไม่แจกแจงช่วงเวลา ห้ามโชว์ base อย่างเดียวเพราะจะไม่ตรงกับยอดที่คิดจริง

ไม่มีกฎ → 1 บรรทัดจาก base ("250 บาท" หรือ "300–500 บาท")

ส่วนลดต่อเนื่อง: แสดง "จองรอบต่อเนื่อง ลด 50 บาท / 10%" เมื่อมี discount และร้านเปิด `liff_show_consecutive_discount`

บริการที่ไม่มีทั้ง base และกฎ: แสดงชื่อ ไม่มีตัวเลข (ไม่เขียนคำว่า "ฟรี" เพราะ 0 บาทในระบบแปลได้ทั้งฟรีและยังไม่ได้ลงราคา — Open Question 3)

หน่วย: บริการ `booking_mode = flexible_duration` หรือมี resource → "บาท / รอบ ({duration} นาที)" เมื่อร้านเปิดแสดงเวลา; อื่น ๆ → "บาท"

**5) คำที่ห้ามใช้** — ตามกฎ copy ของ product: ไม่มีคำว่า "มัดจำ" / "deposit"; ราคาที่แสดงคือค่าบริการที่ชำระตอนจอง ไม่คูณจำนวนคน

**6) รูปแบบ Flex** (`priceCardFlex`) — แบบการ์ดเมสเสจเป็นหลัก

*รายการราคา (1 รายการ = 1 การ์ด)* — `buildPriceCardModel` แตกเป็นรายการตามที่ราคาอยู่:
- บริการที่มี resource ให้บริการและ `unit_price > 0` → **1 การ์ดต่อสนาม/ห้อง** (ราคาจริงของสนามนั้น ไม่รวมเป็นช่วง) resource ที่ให้บริการได้หลายบริการ (`service_ids` null/หลายตัว) ออกการ์ดเดียว ไม่ซ้ำต่อบริการ
- บริการที่ราคาอยู่ที่ `services.price` (ไม่มี resource มีราคา) → **1 การ์ดต่อบริการ**
- บริการที่ไม่มีทั้ง base และกฎ → ไม่ออกการ์ด (ในแบบ list ยังแสดงชื่อ ตาม Open Question 3)
- ลำดับ: ตามลำดับบริการของ LIFF แล้วตามลำดับ resource ที่ LIFF แสดง (VERIFY)
- ตัวอย่างจริง vspin (2026-12-26): บริการ "จองคอร์ท" ราคา 0 + สนาม A 500 / b 500 / C 390 ไม่มีกฎช่วงเวลา → 3 การ์ด

*หนึ่งการ์ด (bubble ขนาด `kilo`)*:
- `hero`: รูปของรายการ (`booking_resources.image_urls[0]` หรือ `services.image_url`) `aspectRatio 3:2`, `aspectMode cover` ใช้เฉพาะ URL https ที่อยู่ใต้ `shop-assets/<shop_id>/` ของร้านเอง (`isOwnShopAssetUrl`) ไม่มีรูป → ไม่มี hero ใช้ header สีแทน การ์ดในชุดเดียวกันสูงไม่เท่ากันได้ (LINE ยืดให้เท่าใบที่สูงสุด)
- `body`: ชื่อ (bold, wrap, ตัด 60 ตัวอักษร) → subtitle (zone / description ของสนาม) → ราคา: รายการที่มีบรรทัดเดียว แสดงตัวเลขใหญ่ + หน่วย ("500" + "บาท / รอบ (60 นาที)"); รายการที่มีกฎช่วงเวลา แสดงบรรทัดช่วงเวลา (ซ้ายช่วงเวลา ขวาราคา สูงสุด 6 บรรทัด) ตามกฎข้อ 4 โดยกฎเฉพาะ resource ใช้กับการ์ดของ resource นั้นได้ตรง ๆ (ไม่ต้อง `hasMoreDetail`); เหลือเฉพาะกฎเฉพาะสาขาที่ยังขึ้น "บางสาขาราคาต่างกัน ดูราคาจริงตอนเลือกเวลา" → บรรทัดส่วนลดต่อเนื่อง (ถ้ามี)
- `footer`: ปุ่ม primary "จองคิว" ปุ่มเดียว (`uri` จาก `resolveCustomerLiffUrl({ tab: 'booking' })` ห้ามใส่ `${APP_URL}/liff/...` ตรง ๆ) ไม่มีปุ่ม "ติดต่อเจ้าหน้าที่" ต่อการ์ด
- `altText` = "ราคา {ชื่อร้าน}" (≤ 400)

*ขีดจำกัดและทางสำรอง*:
- LINE รับ carousel ได้ 12 bubble → `MAX_PRICE_CARDS = 12` รายการ ≤ 12 → `layout: 'cards'`
- รายการ > 12 → `layout: 'list'`: bubble แบบรายการ (header "ราคา · {ชื่อร้าน}", ต่อบริการ = ชื่อ + เวลา + บรรทัดราคา คั่นด้วย separator, สนามราคาไม่เท่ากันแสดงเป็นช่วง `min–max`, footer ปุ่ม "จองคิว" + link "ติดต่อเจ้าหน้าที่") 6 บริการต่อ bubble สูงสุด 5 bubble (30 บริการ) เกิน → "และอีก N รายการ ดูทั้งหมดตอนจองคิว"
- LINE จำกัด bubble 30 KB, carousel 50 KB; มี vitest วัดขนาด JSON ทั้งสองแบบที่เต็มขีด
- ร้านเลือกรูปแบบเองไม่ได้ใน Phase 1 ระบบเลือกจากจำนวนรายการ

*อื่น ๆ*:
- เงินใช้ `formatMoney(amount, lang)`; ข้อความใน namespace `line` (ไทย + อังกฤษ ครบคู่ ไม่งั้นไม่ compile); ชื่อบริการ / ชื่อสนาม / zone ไม่แปล
- Portal preview: `flex-canvas.ts` ยังวาด `hero` / `image` ไม่ได้ ต้องเพิ่ม (โหลดรูปด้วย `crossOrigin`, โหลดไม่ได้เพราะ CORS ของ storage → วาดแถบสีพร้อมคำว่า "รูป" แทน ไม่ทำให้ preview พัง) และวาด carousel เป็นการ์ดเรียงแนวนอนเลื่อนได้

**7) ภาษา** — ทาง text ใช้ `eventLang` ที่มีอยู่ (`replyLangFor`); ทาง postback ใช้ภาษาที่เก็บของ LINE user (`getLineUserLanguage`, ไม่มี = ไทย) อ่านครั้งเดียวและเฉพาะเมื่อจะตอบ

**8) Rich menu action ใหม่ `price_card`**

- `RichMenuActionSchema` เพิ่ม `z.object({ type: z.literal('price_card') })` (config v1 เดิมยัง parse ได้ ไม่ต้อง bump version)
- `toLineAction` → `{ type: 'postback', label, data: 'action=price_card', displayText: 'ราคา' }` (แก้ comment "platform OA menu only" ใน `line-request.ts`)
- `button-editor.tsx`: ตัวเลือก "การ์ดราคา (บอทตอบ)" ใช้ได้ทุกแพ็กเกจ, helper text "ราคามาจากหน้าบริการและสนาม/ห้อง"
- Template: ปุ่ม "…& ราคา" ของ 9 ประเภทเปลี่ยนจาก `msg(...)` เป็น `price_card` ได้ มีผลกับร้านที่เลือก template ใหม่เท่านั้น ร้านที่บันทึก config ไว้แล้วไม่ถูกแก้ และปุ่ม message เดิมยังใช้ได้ผ่าน intent (Open Question 2)
- ร้านต้องกดเผยแพร่ rich menu ใหม่เมื่อเปลี่ยนชนิดปุ่ม (รูปไม่เปลี่ยนถ้า label เดิม)

**9) Webhook**

- `handleTextEvent`: branch `parsed.intent === 'ask_price'` เรียก `replyPriceCard`; ได้ `false` (ปิด/ว่าง) → ไหลต่อไปที่ fallback เดิม ข้อความเข้าถูก log ใน `line_messages` อยู่แล้ว
- `handlePostbackEvent`: `action === 'price_card'` → `replyPriceCard`; log แถว `line_messages` ชนิด `postback` แบบเดียวกับ cancel postback
- ไม่มีการเขียน DB อื่น ไม่มี notification ถึง staff

**10) Portal** — การ์ด `PriceCardSettingsCard` บน `/portal/line-settings#price-card`: switch "ตอบการ์ดราคาอัตโนมัติ", ตัวอย่างการ์ดจริงของร้าน (canvas), คำอธิบายว่าราคามาจากไหน + ลิงก์ไป `/portal/services` และ `/portal/resources`, เตือนเมื่อ `empty` ("ยังไม่มีราคาในระบบ บอทจะยังไม่ตอบการ์ด") และเตือนเมื่อร้านไม่มีปุ่มราคาใน rich menu พร้อมลิงก์ไป `/portal/rich-menu`. ข้อความผ่าน `useTranslation('portalSettings')`

## 6. Security Considerations

- **Tenant**: ทุก query ใน `loadPriceCardData` มี `.eq('shop_id', shop.id)`; shop มาจาก `shopKey` ที่ผ่านการตรวจ signature ด้วย secret ของร้านนั้นแล้วเท่านั้น postback ไม่รับ id ใด ๆ จาก client (`data` เป็นค่าคงที่ `action=price_card`)
- **รูปบนการ์ด**: ส่งให้ LINE เฉพาะ URL https ใต้ `shop-assets/<shop_id>/` ของร้านเอง (`isOwnShopAssetUrl`) URL อื่นทิ้ง ไม่ส่งต่อ bucket เป็น public อยู่แล้วและรูปชุดนี้ LIFF แสดงให้ลูกค้าอยู่แล้ว
- **ข้อมูลที่เปิดเผย**: เฉพาะสิ่งที่ `/meta` ส่งให้ LIFF อยู่แล้ว (ชื่อบริการ, ชื่อสนาม/zone/คำอธิบาย/รูป, เวลา, ราคา, กฎราคา) ไม่มีข้อมูลลูกค้า ไม่มี `memo_name` ไม่มี id ของ resource/rule ใน Flex
- **Spam**: limit ใหม่ `priceCard` 5 ครั้ง / นาที ต่อ `shop + LINE user` แบบ `noDb` (memory / Redis) เกิน = เงียบ ไม่ตอบข้อความเตือน (กัน loop และไม่เปลือง reply)
- **Flex injection**: ชื่อบริการเป็นข้อความที่ร้านกรอก ใส่ใน field `text` ของ Flex เท่านั้น ไม่ต่อเป็น URL / action; ปุ่ม uri สร้างจาก `resolveCustomerLiffUrl` อย่างเดียว
- **Portal API**: `requireAuthContext`, Zod สำหรับ key ใหม่ใน PATCH, error ไม่ส่ง `e.message` ดิบ
- **Service role**: webhook ใช้ admin client อยู่แล้ว (ไม่ใช่ public route ใหม่); `GET /api/price-card` ใช้ session client ผ่าน RLS
- ไม่มี secret ใหม่ ไม่มี env ใหม่

## 7. Performance Considerations

- เส้นทางถามราคา = ~4 query (services, resources, pricing rules + discount, flag ร้าน) + subscription state ครอบด้วย `cached('price-card:{shopId}', { ttlSeconds: 60 })` เก็บ **model** (ไม่ผูกภาษา) แล้วสร้าง Flex ต่อคำขอ ร้านดังช่วงเปิดจองจึงอ่าน DB ไม่เกิน 1 ครั้ง/นาที/instance
- Invalidate พร้อม prefix `meta:` ในจุดที่มีอยู่แล้ว (`/api/services/[id]/price-rules`, `/api/shop-display-settings`, `/api/branches`) + `/api/line-settings` เมื่อสลับ switch; การแก้ `services` / `resources` ยังไม่ invalidate `meta:` (ข้อจำกัดเดิม) → ราคาใหม่ขึ้นการ์ดภายใน ≤ 60 วินาที ระบุใน UI
- loader ต้อง throw เมื่อ query error (ห้าม cache การ์ดว่างจาก error) ตามกฎของ `kv.ts`
- ร้านที่ไม่มีใครถามราคา = ไม่มี query เพิ่ม; ข้อความ intent อื่นไม่อ่านอะไรเพิ่ม (flag `price_card_enabled` อ่านเฉพาะเมื่อ intent เป็นราคา)
- ไม่มี push, ไม่มี cron, ไม่มี LLM
- LINE reply API: ตั้งแต่ 2027-02-01 มีเพดาน reply ฟรี 25,000 ครั้ง/เดือนต่อ OA — การ์ดราคานับรวม ต้องดูร่วมกับงาน AGP (ดู memory `line-reply-api-agp-2027`)

## 8. Testing Plan

**Unit (vitest)**
- `rule-based.test.ts`: คำราคาไทย/อังกฤษ → `ask_price`; ข้อความปุ่ม template ทั้ง 5 แบบ → `ask_price`; regression: "จองคิว 2026-12-27 10:00", "เช็คคิวของฉัน", "ยกเลิกคิว", "คิวว่างวันนี้", "รอคิวอีกเท่าไหร่", "Check my queue", "Book a queue", "facebook" ได้ intent เดิม; "ยกเลิกแล้วได้ราคาคืนไหม" ยังเป็น `cancel_booking`
- `price-card.test.ts`: ราคาบริการอย่างเดียว; ราคาจาก resource (เท่ากัน / ไม่เท่ากัน / บางตัว 0); กรณี vspin จริง (service price 0 + 3 สนาม `unit_price` 500/500/390 ไม่มีกฎ → `layout: 'cards'` 3 การ์ด ราคาตรงรายสนาม); สนาม + กฎช่วงเวลา + กฎเฉพาะ resource → บรรทัดช่วงเวลาบนการ์ดของสนามนั้น; รายการ 12 → cards, 13 → list; resource ที่ให้บริการหลายบริการออกการ์ดเดียว; รูปนอก `shop-assets` ของร้านถูกทิ้ง; กฎข้ามวันถูกรวมกลุ่ม; `00:00` → "24:00"; กฎไม่ครบวัน → "เวลาอื่น"; แบบ list: กฎเฉพาะ resource → `hasMoreDetail`; แบบ cards: เฉพาะกฎสาขา → `hasMoreDetail`; ปิด `price_bands` → "เริ่มต้น"; ส่วนลด amount / percent และ switch ปิด; ปิด `show_service_duration`; ทุกบริการ 0 → `isPriceCardEmpty`; เกิน 30 บริการ → `hiddenCount`; pricing `{}` (ต่ำกว่า Professional) = ราคาเดิม
- `messages-price.test.ts`: ไทยไม่ส่ง `lang` = ไทย; อังกฤษไม่มีอักษรไทยนอกชื่อบริการ, ไม่มี "deposit"; ขนาด JSON เต็มขีด < 30 KB ต่อ bubble และ < 50 KB ต่อ carousel ทั้งแบบ cards 12 ใบและแบบ list; ปุ่มจองเป็น `liff.line.me`; การ์ดที่ไม่มีรูปไม่มี `hero`; component อยู่ใน subset ของ `flex-canvas` (รวม `hero` ที่เพิ่มใหม่)
- `schema.test.ts` / line-request: action `price_card` parse ได้, สร้าง postback `action=price_card`; config เดิมยัง parse ได้
- key parity ของ dictionary (มีอยู่แล้ว)

**Integration (mock Supabase + `replyMessage`)**
- text "ราคา" + auto reply เปิด → reply 1 ครั้งเป็น Flex
- text "ราคา" + auto reply ปิด → ไม่ reply
- postback `price_card` + auto reply ปิด → reply Flex
- `price_card_enabled = false` → text ได้ fallback เดิม, postback ได้ข้อความสอบถามเจ้าหน้าที่
- column ยังไม่มี (query error) → ยังตอบการ์ด
- loader throw → webhook ยัง 200
- เกิน rate limit → ไม่ reply
- `GET /api/price-card` ข้าม tenant ไม่ได้ (shop ของ profile เท่านั้น)

**Manual QA (staging + LINE OA ทดสอบ)**
1. ร้านตัดผม ราคาบริการล้วน: กดปุ่ม template เดิม "บริการ & ราคา" โดยไม่เผยแพร่เมนูใหม่ → ได้การ์ด
2. vspin (ราคาที่สนาม 3 สนาม): ได้ 3 การ์ดปัดได้ มีรูปสนาม ราคาตรงกับยอดในขั้นสรุปของ LIFF; ร้านสนามที่มีช่วงเวลา + ส่วนลดต่อเนื่อง: ตัวเลขตรงทุกช่วง
3. แก้ราคาใน portal → การ์ดเปลี่ยนภายใน 1 นาที; preview ใน portal เปลี่ยนทันที
4. เปลี่ยนปุ่มเป็นชนิด "การ์ดราคา" → เผยแพร่ → ปิด Auto Reply → ปุ่มยังตอบ, พิมพ์ "ราคา" ไม่ตอบ
5. ร้านใหม่ที่มีแต่ "บริการทั่วไป" 0 บาท → พฤติกรรมเดิม
6. LINE ภาษาอังกฤษ → การ์ดอังกฤษ
7. ร้านที่มีรายการเกิน 12 → ได้แบบ list; ร้าน 30+ บริการ → carousel เลื่อนได้ ไม่ถูก LINE ปฏิเสธ (400)
10. สนามที่ไม่มีรูป / รูปโหลดช้า → การ์ดยังแสดง ไม่ถูก LINE ปฏิเสธ
8. ปุ่ม "จองคิว" เปิด LIFF ใน LINE ได้ ไม่ขึ้น "กรุณาเปิดหน้านี้ผ่าน LINE LIFF"
9. ดู preview บน iOS และ Android (ข้อความยาว wrap ไม่ล้น)

## 9. Rollout Plan

- [ ] PO เคาะ Open Questions 1–4
- [ ] พัฒนา + vitest + `npm run typecheck` + `npm run lint` (ประมาณ 4–5 วันทำงาน: parser + model + Flex สองแบบ 2 วัน, webhook + rich menu 1 วัน, portal card + preview รวม `hero` ใน `flex-canvas` 1.5 วัน, QA 0.5 วัน)
- [ ] Deploy staging, ทดสอบกับ LINE OA ทดสอบตาม Manual QA
- [ ] **แจ้งก่อนรัน** migration `202612260001_price_card_reply.sql` บน production (additive; โค้ดทำงานได้ทั้งก่อนและหลังรัน)
- [ ] Deploy production (ต้องได้รับ approval)
- [ ] ตรวจร้านจริง 3 แบบ: vspin (สนาม + ช่วงเวลา), ร้านราคาบริการล้วน, ร้านที่ไม่มีราคา
- [ ] แจ้งร้านทาง OA กลาง / อีเมล: มีการ์ดราคาแล้ว, ปิดได้ที่ LINE Settings, วิธีเปลี่ยนปุ่มใน rich menu
- [ ] Monitor 48 ชม.: log `[price_card_failed]`, error 400 จาก LINE reply (Flex เกินขนาด), เสียงจากร้าน
- [ ] อัปเดต `CLAUDE.md` (หัวข้อใหม่ + ตาราง API) และ `MEMORY.md`

ทางถอย: ตั้ง `price_card_enabled = false` รายร้านได้ทันที; ถอยทั้งระบบ = revert โค้ด (column ที่เพิ่มปล่อยไว้ได้ ไม่มีผล)

## 10. Open Questions

- [ ] **1. ค่าเริ่มต้นเปิดหรือปิด?** ร่างนี้เสนอ **เปิด** ทุกร้าน เหตุผล: ราคาชุดนี้ลูกค้าเห็นใน LIFF อยู่แล้ว, ร้านที่ไม่มีราคาได้พฤติกรรมเดิม, และปุ่ม template ที่เผยแพร่ไปแล้วจะใช้ได้ทันที ข้อเสีย: ร้านที่ลงราคาในระบบไม่ครบ/ไม่อัปเดตจะถูกบอทตอบราคานั้นโดยไม่ได้ตั้งใจ (ขัดกับธรรมเนียม "switch ใหม่ default ปิด" ของโปรเจกต์) ถ้าเลือกปิด ต้องมีแผนชวนร้านเปิด
- [ ] **2. เปลี่ยนปุ่ม "…& ราคา" ใน template เป็นชนิด `price_card` เลยไหม?** มีผลกับร้านใหม่: ปุ่มจะตอบแม้ปิด Auto Reply; ปุ่ม "บริการ" เฉย ๆ (ไม่มีคำว่าราคา) ควรตอบการ์ดเดียวกันด้วยหรือไม่
- [ ] **3. บริการราคา 0 บาท แสดงอย่างไร?** ร่างนี้แสดงชื่ออย่างเดียว ทางเลือก: ซ่อนทั้งแถว หรือเขียน "สอบถามร้าน"
- [ ] **4. Auto Reply ปิด + พิมพ์ "ราคา"**: ร่างนี้ไม่ตอบ ต้องการ switch แยกแบบ `check_queue_reply_enabled` ("ตอบราคาแม้ปิด Auto Reply") ไหม
- [ ] 5. ราคาแยกรายสาขา: ร้านหลายสาขาที่ราคาต่างกันต้องการการ์ดแยกสาขา (ถามสาขาก่อนด้วย quick reply) ใน Phase 1 หรือรอ Phase 2
- [ ] 6. ต้องการบรรทัด "ราคา ณ วันที่ …" หรือข้อความกำกับ (เช่น "ราคารวม VAT") บนการ์ดไหม — ถ้าต้องการต้องเพิ่ม field ข้อความของร้าน (อยู่ใน Non-goals ตอนนี้)
- [ ] 7. ลำดับบริการและ scope ต่อสาขาของ `services` ต้องยืนยันกับ query ของ `/meta` ตอนเริ่มทำ (จุด VERIFY ในข้อ 5.4)
- [ ] 8. Flex ยังไม่เคยทดสอบกับ LINE OA จริง; ขนาด bubble `kilo`, ขีด 6 บรรทัดช่วงเวลาต่อการ์ด และ 6 บริการ/bubble ของแบบ list เป็นค่าประมาณ ต้องปรับจากการดูบนมือถือจริง
- [ ] 9. ชื่อสนามบนการ์ดใช้ field ไหน: vspin กรอก `resource_name` เป็น "A" / "b" / "C" และ `resource_code` เป็น "Court 1" / "Court2" / "Mini Court (4.4*8)" ต้องใช้ field เดียวกับที่ LIFF แสดง และแนะนำร้านแก้ชื่อก่อนเปิดใช้
- [ ] 10. ปุ่ม "จองคิว" บนการ์ดสนามควรเลือกสนามนั้นไว้ให้ใน LIFF ไหม (ต้องเพิ่ม query param ใน LIFF booking; อยู่ใน Non-goals ตอนนี้)
- [ ] 11. CORS ของ bucket `shop-assets` สำหรับ preview ใน portal: ถ้ายังไม่เปิด preview จะเห็นแถบสีแทนรูป (การ์ดจริงใน LINE ไม่กระทบ)
