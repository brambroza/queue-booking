/**
 * Words and links the platform OA bot answers with. One place, so the text of
 * the guide, the support hours and the links are never typed twice.
 *
 * Prices are NOT here: they come from `plan-content.ts`, the same list the
 * website shows.
 */
import { BUSINESS_SCENARIOS } from '@/lib/demo/scenarios';
import type { BusinessType } from '@/lib/line/rich-menu/business-types';
import { pricingPlans, type PricingPlan } from '@/lib/subscription/plan-content';
import type { PlanCode } from './intents';

/** Shown wherever the bot states when the team answers. Must agree with the website FAQ. */
export const SUPPORT_HOURS_TEXT = 'จ-ศ 09:00–18:00';

/** PDPA notice in the greeting: the chat is automated and messages are kept. */
export const BOT_NOTICE_TEXT = 'แชทนี้มีระบบตอบอัตโนมัติ และบันทึกข้อความเพื่อปรับปรุงบริการ';

export const SECRET_WARNING_TEXT =
  'อย่าส่ง Channel secret หรือ Access token ในแชท ให้วางในหน้า ตั้งค่า LINE ของ Portal เท่านั้น\nรหัสที่ส่งมาแล้วควรออกใหม่ใน LINE Developers';

/** Links of the web app the bot points to. All https in production. */
export type BotLinks = {
  register: string;
  pricing: string;
  sandbox: string;
  lineSettings: string;
  platformLine: string;
  branches: string;
  services: string;
  workingHours: string;
  richMenu: string;
  bookings: string;
  setupImage: string;
  setupImagePreview: string;
  setupPdf: string;
};

/**
 * Build the bot's links from the public app origin.
 *
 * @param appUrl - `NEXT_PUBLIC_APP_URL`; a trailing slash is dropped.
 */
export function botLinks(appUrl: string): BotLinks {
  const base = appUrl.trim().replace(/\/+$/, '');
  return {
    register: `${base}/register?utm_source=line_oa&utm_medium=bot`,
    pricing: `${base}/pricing?utm_source=line_oa&utm_medium=bot`,
    sandbox: `${base}/sandbox-demo`,
    lineSettings: `${base}/portal/line-settings`,
    platformLine: `${base}/portal/line-settings#platform-line`,
    branches: `${base}/portal/branches`,
    services: `${base}/portal/services`,
    workingHours: `${base}/portal/working-hours`,
    richMenu: `${base}/portal/rich-menu`,
    bookings: `${base}/portal/bookings`,
    setupImage: `${base}/docs/line-setup-infographic.png`,
    setupImagePreview: `${base}/images/platform-oa/line-setup-preview.jpg`,
    setupPdf: `${base}/docs/line-setup-walkthrough-th.pdf`,
  };
}

/** Whether a link may be used in a LINE uri action / image message (https only). */
export function isHttpsUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url);
}

/**
 * Sandbox demo page of a business type.
 *
 * @param links - Bot links.
 * @param type - Business type from the allowlist.
 */
export function demoUrl(links: BotLinks, type: BusinessType): string {
  return `${links.sandbox}/${BUSINESS_SCENARIOS[type].slug}`;
}

/** The business types offered as quick replies ("other" links to the full list of 21). */
export const DEMO_QUICK_TYPES: ReadonlyArray<{ type: BusinessType; label: string }> = [
  { type: 'salon', label: 'ร้านตัดผม / เสริมสวย' },
  { type: 'nail', label: 'ร้านทำเล็บ' },
  { type: 'spa', label: 'สปา / ร้านนวด' },
  { type: 'clinic', label: 'คลินิก' },
  { type: 'beauty_clinic', label: 'คลินิกความงาม' },
  { type: 'restaurant', label: 'ร้านอาหาร' },
  { type: 'sports_court', label: 'สนามกีฬา' },
  { type: 'fitness', label: 'ฟิตเนส / คลาส' },
  { type: 'pet', label: 'สัตว์เลี้ยง' },
  { type: 'car_care', label: 'คาร์แคร์ / ล้างรถ' },
  { type: 'auto_repair', label: 'ศูนย์บริการรถยนต์' },
  { type: 'tutoring', label: 'คลาสเรียน / ติวเตอร์' },
];

/**
 * Plan from the website list.
 *
 * @param code - Plan code from the postback allowlist.
 */
export function planByCode(code: PlanCode): PricingPlan | null {
  return pricingPlans.find((p) => p.code === code) ?? null;
}

/** "990 บาท/เดือน", "ฟรี", "ติดต่อฝ่ายขาย" — exactly as the website prints it. */
export function planPriceLabel(plan: PricingPlan): string {
  return `${plan.price}${plan.period}`;
}

/** Said once under the price cards. Same fact as the website FAQ. */
export const LINE_FEE_NOTE = 'ราคานี้เป็นค่าระบบจองคิว ยังไม่รวมค่าส่งข้อความของ LINE ซึ่งร้านชำระกับ LINE โดยตรง';

export type SetupStepLink = 'oa_manager' | 'line_developers' | 'line_settings' | 'rich_menu';

export type LineSetupStep = {
  n: number;
  title: string;
  /** Where the step is done. */
  place: string;
  lines: string[];
  link: SetupStepLink;
};

/**
 * The six steps of connecting a shop's LINE OA, following the current guide
 * (`docs/guides/line-setup-infographic.html`): the webhook URL and the LIFF
 * apps are created by the system, the owner only copies four values.
 */
export const LINE_SETUP_STEPS: LineSetupStep[] = [
  {
    n: 1,
    title: 'สร้าง LINE Official Account',
    place: 'LINE OA Manager',
    lines: [
      'เปิด manager.line.biz แล้วกด สร้างบัญชี LINE Official Account',
      'กรอกชื่อร้าน ประเภทธุรกิจ อีเมล',
      'ร้านมี LINE OA อยู่แล้ว ข้ามไปขั้นที่ 2 ได้เลย',
    ],
    link: 'oa_manager',
  },
  {
    n: 2,
    title: 'เปิด Messaging API',
    place: 'LINE OA Manager',
    lines: [
      'ไปที่ ตั้งค่า แล้วเลือก Messaging API กด เปิดใช้งาน',
      'ตั้งชื่อ Provider เป็นชื่อร้าน จำชื่อนี้ไว้ใช้ในขั้นที่ 5',
      'ตั้งค่าการตอบกลับ: แชท เปิด, Webhook เปิด, ข้อความตอบกลับอัตโนมัติ ปิด',
    ],
    link: 'oa_manager',
  },
  {
    n: 3,
    title: 'คัดลอก 2 ค่าจาก LINE Developers',
    place: 'LINE Developers',
    lines: [
      'เปิด developers.line.biz เลือก Provider ของร้าน แล้วเลือก channel ของ OA',
      'แท็บ Basic settings: คัดลอก Channel secret',
      'แท็บ Messaging API: กด Issue แล้วคัดลอก Channel access token',
      'สองค่านี้เป็นความลับของร้าน อย่าส่งให้ใครทางแชท',
    ],
    link: 'line_developers',
  },
  {
    n: 4,
    title: 'วางค่าใน Portal แล้วกดบันทึก',
    place: 'Portal',
    lines: [
      'เปิด Portal หน้า ตั้งค่า LINE',
      'วาง Channel Access Token และ Channel Secret แล้วกด บันทึก',
      'ระบบตั้ง Webhook URL ให้เอง รอดูเครื่องหมายถูก 3 บรรทัด',
      'ขึ้นว่ายังไม่ได้เปิด Use webhook ให้กลับไปเปิดสวิตช์ Webhook ในขั้นที่ 2',
    ],
    link: 'line_settings',
  },
  {
    n: 5,
    title: 'สร้าง LINE Login channel ให้ระบบสร้าง LIFF',
    place: 'LINE Developers + Portal',
    lines: [
      'ใน Provider เดิม กด Create a new channel เลือก LINE Login แบบ Web app',
      'คัดลอก Channel ID และ Channel secret ของ channel นี้',
      'ใน Portal การ์ด สร้าง LIFF อัตโนมัติ วางสองค่าแล้วกดสร้าง',
      'LINE Login ต้องอยู่ Provider เดียวกับ LINE OA เท่านั้น',
    ],
    link: 'line_settings',
  },
  {
    n: 6,
    title: 'เผยแพร่ Rich Menu แล้วลองจองเอง',
    place: 'Portal + มือถือ',
    lines: [
      'เปิด Portal หน้า Rich Menu เลือกแบบเมนูแล้วกด เผยแพร่',
      'ในมือถือ แอดเพื่อน LINE OA ของร้าน กดเมนู จองคิว แล้วจองจนเสร็จ',
      'กลับมาดูหน้า การจอง ใน Portal ต้องเห็นคิวที่เพิ่งจอง',
    ],
    link: 'rich_menu',
  },
];

/**
 * External or portal page of a setup step.
 *
 * @param link - Link key of the step.
 * @param links - Bot links.
 */
export function setupStepUrl(link: SetupStepLink, links: BotLinks): string {
  if (link === 'oa_manager') return 'https://manager.line.biz/';
  if (link === 'line_developers') return 'https://developers.line.biz/console/';
  if (link === 'rich_menu') return links.richMenu;
  return links.lineSettings;
}

/** Label of the button that opens the page of a setup step. */
export function setupStepLinkLabel(link: SetupStepLink): string {
  if (link === 'oa_manager') return 'เปิด LINE OA Manager';
  if (link === 'line_developers') return 'เปิด LINE Developers';
  if (link === 'rich_menu') return 'เปิดหน้า Rich Menu';
  return 'เปิดหน้า ตั้งค่า LINE';
}
