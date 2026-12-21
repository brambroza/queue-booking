/**
 * LINE message objects of the platform OA bot: text, Flex cards and quick
 * replies. Pure builders; every reply stays within LINE's limits (5 messages
 * per reply, 13 quick reply buttons, 20-character labels) and every link is
 * https.
 */
import type { ShopChoice } from '@/lib/line/platform-links';
import { pricingPlans, type PricingPlan } from '@/lib/subscription/plan-content';
import {
  BOT_NOTICE_TEXT,
  DEMO_QUICK_TYPES,
  LINE_FEE_NOTE,
  LINE_SETUP_STEPS,
  SECRET_WARNING_TEXT,
  SUPPORT_HOURS_TEXT,
  demoUrl,
  isHttpsUrl,
  planPriceLabel,
  setupStepLinkLabel,
  setupStepUrl,
  type BotLinks,
} from './answers';
import { postback, type PlanCode } from './intents';
import type { Diagnosis } from './setup-diagnosis';
import type { BusinessType } from '@/lib/line/rich-menu/business-types';

export type LineMessage = Record<string, unknown>;
type QuickItem = { type: 'action'; action: Record<string, unknown> };

const BRAND = '#12a862';
const INK = '#0f172a';
const MUTED = '#64748b';
const QUICK_REPLY_MAX = 13;
const LABEL_MAX = 20;
export const REPLY_MESSAGE_MAX = 5;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Quick reply button that sends a postback and shows `label` in the chat. */
function quickPostback(label: string, data: string): QuickItem {
  const text = clip(label, LABEL_MAX);
  return { type: 'action', action: { type: 'postback', label: text, data, displayText: text } };
}

/**
 * The four main buttons, optionally led by context buttons. "Talk to a person"
 * moves to the front when the bot failed to answer twice in a row.
 *
 * @param extra - Context buttons placed first.
 * @param opts.humanFirst - Put "ติดต่อเจ้าหน้าที่" before the other main buttons.
 */
export function mainQuickReply(extra: QuickItem[] = [], opts: { humanFirst?: boolean } = {}): { items: QuickItem[] } {
  const human = quickPostback('ติดต่อเจ้าหน้าที่', postback.human());
  const main = [
    quickPostback('ราคา', postback.pricing()),
    quickPostback('ทดลองใช้', postback.trial()),
    quickPostback('วิธีเชื่อม LINE', postback.lineSetup()),
  ];
  const ordered = opts.humanFirst ? [human, ...extra, ...main] : [...extra, ...main, human];
  return { items: ordered.slice(0, QUICK_REPLY_MAX) };
}

function text(body: string, quickReply?: { items: QuickItem[] }): LineMessage {
  return { type: 'text', text: body.slice(0, 5000), ...(quickReply ? { quickReply } : {}) };
}

function uriButton(label: string, uri: string, primary = false): LineMessage | null {
  if (!isHttpsUrl(uri)) return null;
  return {
    type: 'button',
    style: primary ? 'primary' : 'secondary',
    ...(primary ? { color: BRAND } : {}),
    height: 'sm',
    action: { type: 'uri', label: clip(label, 40), uri },
  };
}

function postbackButton(label: string, data: string, primary = false): LineMessage {
  return {
    type: 'button',
    style: primary ? 'primary' : 'secondary',
    ...(primary ? { color: BRAND } : {}),
    height: 'sm',
    action: { type: 'postback', label: clip(label, 40), data, displayText: clip(label, 40) },
  };
}

function compact<T>(items: Array<T | null | undefined>): T[] {
  return items.filter((i): i is T => i != null);
}

function bubbleHeader(eyebrow: string, title: string): LineMessage {
  return {
    type: 'box',
    layout: 'vertical',
    backgroundColor: BRAND,
    paddingAll: '16px',
    contents: [
      { type: 'text', text: eyebrow, color: '#ffffffcc', size: 'xs' },
      { type: 'text', text: title, color: '#ffffff', weight: 'bold', size: 'lg', margin: 'sm', wrap: true },
    ],
  };
}

function bulletRows(lines: string[]): LineMessage[] {
  return lines.map((line) => ({
    type: 'box',
    layout: 'baseline',
    spacing: 'sm',
    contents: [
      { type: 'text', text: '•', flex: 0, color: BRAND, size: 'sm' },
      { type: 'text', text: line, wrap: true, color: INK, size: 'sm', flex: 1 },
    ],
  }));
}

/** Greeting to a new friend. */
export function greetingMessages(): LineMessage[] {
  return [
    text(
      `สวัสดีค่ะ ที่นี่คือ QueueBooking ระบบจองคิวผ่าน LINE OA\nเลือกหัวข้อด้านล่างได้เลย หรือพิมพ์คำถามมาก็ได้\n\n${BOT_NOTICE_TEXT}`,
      mainQuickReply(),
    ),
  ];
}

/** The menu, e.g. after "สวัสดี" or coming back from a person. */
export function menuMessages(): LineMessage[] {
  return [text('เลือกหัวข้อที่ต้องการได้เลยค่ะ', mainQuickReply())];
}

function planBubble(plan: PricingPlan, links: BotLinks): LineMessage {
  const footer = plan.contactSales
    ? [postbackButton('คุยกับฝ่ายขาย', postback.human(), true)]
    : compact([uriButton('สมัครฟรี', links.register, true), postbackButton('ดูรายละเอียด', postback.plan(plan.code as PlanCode))]);
  return {
    type: 'bubble',
    size: 'kilo',
    header: bubbleHeader(plan.desc, plan.name),
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: planPriceLabel(plan), weight: 'bold', size: 'xl', color: INK, wrap: true },
        { type: 'separator', margin: 'md' },
        { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', contents: bulletRows(plan.items) },
      ],
    },
    footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footer },
  };
}

/**
 * Price answer: one carousel with every plan of the website list, then one
 * line about LINE's own message fee.
 *
 * @param links - Bot links.
 * @param plans - Plan list; defaults to the website's.
 */
export function pricingMessages(links: BotLinks, plans: PricingPlan[] = pricingPlans): LineMessage[] {
  return [
    {
      type: 'flex',
      altText: `แพ็กเกจ QueueBooking: ${plans.map((p) => `${p.name} ${planPriceLabel(p)}`).join(', ')}`.slice(0, 400),
      contents: { type: 'carousel', contents: plans.map((p) => planBubble(p, links)) },
    },
    text(LINE_FEE_NOTE, mainQuickReply([quickPostback('สมัครใช้ฟรี', postback.trial())])),
  ];
}

/** Detail of one plan: what it includes, as the website lists it. */
export function planDetailMessages(plan: PricingPlan, links: BotLinks): LineMessage[] {
  const lines = [`${plan.name}: ${planPriceLabel(plan)}`, plan.desc, '', ...plan.items.map((i) => `• ${i}`), '', `เปรียบเทียบทุกแพ็กเกจ: ${links.pricing}`];
  return [text(lines.join('\n'), mainQuickReply([quickPostback('ดูทุกแพ็กเกจ', postback.pricing())]))];
}

/** "Start free": sign up, try the demo first, or ask the team. */
export function trialMessages(links: BotLinks): LineMessage[] {
  const starter = pricingPlans.find((p) => p.code === 'starter');
  return [
    {
      type: 'flex',
      altText: 'เริ่มใช้ QueueBooking ฟรี ไม่มีวันหมดอายุ',
      contents: {
        type: 'bubble',
        size: 'kilo',
        header: bubbleHeader('แพ็กเกจ Starter', 'เริ่มใช้ฟรี ไม่มีวันหมดอายุ'),
        body: {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          paddingAll: '16px',
          contents: bulletRows(starter?.items ?? []),
        },
        footer: {
          type: 'box',
          layout: 'vertical',
          spacing: 'sm',
          contents: compact([
            uriButton('สมัครใช้ฟรี', links.register, true),
            postbackButton('ลองเล่นก่อนสมัคร', postback.demoPicker()),
            postbackButton('ถามทีมงาน', postback.human()),
          ]),
        },
      },
      quickReply: mainQuickReply(),
    },
  ];
}

/** "Which kind of shop": twelve common types and "other". */
export function demoPickerMessages(): LineMessage[] {
  const items = [
    ...DEMO_QUICK_TYPES.map((t) => quickPostback(t.label, postback.demo(t.type))),
    quickPostback('อื่น ๆ', postback.demo('other')),
  ].slice(0, QUICK_REPLY_MAX);
  return [text('ร้านของคุณเป็นประเภทไหนคะ เลือกแล้วจะได้ลิงก์ลองเล่นระบบของร้านประเภทนั้น', { items })];
}

/**
 * Link to the sandbox demo of one business type, or to the full list.
 *
 * @param type - Chosen type; null = "other".
 * @param label - Thai name of the type, for the text.
 */
export function demoLinkMessages(links: BotLinks, type: BusinessType | null, label?: string | null): LineMessage[] {
  const url = type ? demoUrl(links, type) : links.sandbox;
  const lead = type ? `ลองเล่นระบบจองคิวสำหรับ${label ?? 'ร้านของคุณ'}ได้ที่นี่` : 'ดูตัวอย่างระบบของร้านทุกประเภทได้ที่นี่';
  return [
    text(`${lead}\n${url}\n\nไม่ต้องสมัคร ไม่ต้องกรอกข้อมูล`, mainQuickReply([quickPostback('สมัครใช้ฟรี', postback.trial())])),
  ];
}

function setupStepsBubble(links: BotLinks): LineMessage {
  return {
    type: 'bubble',
    size: 'mega',
    header: bubbleHeader('ใช้เวลา 15–30 นาที', 'เชื่อม LINE OA 6 ขั้นตอน'),
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '12px',
      contents: LINE_SETUP_STEPS.map((step) => ({
        type: 'box',
        layout: 'horizontal',
        spacing: 'md',
        paddingAll: '8px',
        cornerRadius: '8px',
        backgroundColor: '#f1f5f9',
        action: { type: 'postback', label: clip(`ขั้นที่ ${step.n}`, LABEL_MAX), data: postback.lineStep(step.n), displayText: `ขั้นที่ ${step.n}` },
        contents: [
          { type: 'text', text: String(step.n), flex: 0, weight: 'bold', color: BRAND, size: 'md' },
          { type: 'text', text: step.title, wrap: true, color: INK, size: 'sm', flex: 1 },
          { type: 'text', text: '›', flex: 0, color: MUTED, size: 'md' },
        ],
      })),
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: compact([
        uriButton('เปิดคู่มือฉบับเต็ม (PDF)', links.setupPdf),
        postbackButton('ให้บอทตรวจร้านของฉัน', postback.lineCheck(), true),
      ]),
    },
  };
}

/**
 * LINE setup guide for someone the bot cannot tie to a shop: a short lead, the
 * infographic (when its links are https) and the six tappable steps.
 */
export function lineSetupMessages(links: BotLinks): LineMessage[] {
  const out: LineMessage[] = [text('เชื่อม LINE OA กับระบบใช้เวลา 15–30 นาที มี 6 ขั้น แตะแต่ละขั้นเพื่อดูวิธีทำ')];
  if (isHttpsUrl(links.setupImage) && isHttpsUrl(links.setupImagePreview)) {
    out.push({ type: 'image', originalContentUrl: links.setupImage, previewImageUrl: links.setupImagePreview });
  }
  out.push({
    type: 'flex',
    altText: 'วิธีเชื่อม LINE OA กับ QueueBooking 6 ขั้นตอน',
    contents: setupStepsBubble(links),
    quickReply: mainQuickReply([quickPostback('ตรวจร้านของฉัน', postback.lineCheck())]),
  });
  return out;
}

/** One step of the guide, with the page to open and the next step. */
export function lineStepMessages(n: number, links: BotLinks): LineMessage[] {
  const step = LINE_SETUP_STEPS.find((s) => s.n === n);
  if (!step) return lineSetupMessages(links);
  const body = [`ขั้นที่ ${step.n}/${LINE_SETUP_STEPS.length}: ${step.title}`, `ทำที่: ${step.place}`, '', ...step.lines.map((l) => `• ${l}`), '', `${setupStepLinkLabel(step.link)}: ${setupStepUrl(step.link, links)}`];
  const extra: QuickItem[] = [];
  if (n < LINE_SETUP_STEPS.length) extra.push(quickPostback(`ขั้นที่ ${n + 1}`, postback.lineStep(n + 1)));
  extra.push(quickPostback('ดูทั้ง 6 ขั้น', postback.lineSetup()));
  extra.push(quickPostback('ตรวจร้านของฉัน', postback.lineCheck()));
  return [text(body.join('\n'), mainQuickReply(extra))];
}

/** How to link this LINE account to a shop, so the bot can check that shop. */
export function linkHelpMessages(links: BotLinks): LineMessage[] {
  return [
    text(
      [
        'บอทยังไม่รู้ว่า LINE นี้เป็นของร้านไหน ผูกบัญชีก่อน แล้วบอทจะตรวจการตั้งค่าของร้านให้',
        '',
        '1. เข้า Portal หน้า ตั้งค่า LINE',
        '2. ที่การ์ด LINE ของทีมร้านบน QueueBooking กด เพิ่มคน',
        '3. ส่งรหัส OWNER-XXXXXXXX ที่ได้มาในแชทนี้ ภายใน 15 นาที',
        '',
        links.platformLine,
        '',
        'รหัสนี้ใช้ผูกบัญชีเท่านั้น ไม่ใช่ Channel secret หรือ Access token',
      ].join('\n'),
      mainQuickReply([quickPostback('ดูทั้ง 6 ขั้น', postback.lineSetup())]),
    ),
  ];
}

/** "Which shop": one button per linked shop. */
export function shopPickerMessages(choices: ShopChoice[]): LineMessage[] {
  const items = [
    ...choices.map((c) => quickPostback(c.label, postback.lineCheck(c.linkId))),
    quickPostback('เมนู', postback.menu()),
  ].slice(0, QUICK_REPLY_MAX);
  return [text('LINE นี้ผูกไว้หลายร้าน ตรวจร้านไหนคะ', { items })];
}

const STATE_MARK: Record<'ok' | 'todo' | 'unknown', { mark: string; color: string }> = {
  ok: { mark: '✓', color: BRAND },
  todo: { mark: '○', color: '#dc2626' },
  unknown: { mark: '?', color: MUTED },
};

/**
 * Result of the setup check of one shop. Shows every item, the full advice
 * only for the first unfinished one, and carries the shop link in "check
 * again" so the person is not asked which shop twice.
 *
 * @param d - Diagnosis (booleans and text only, never a credential).
 * @param linkId - Link row the check ran for, when the person has several shops.
 */
export function diagnosisMessages(d: Diagnosis, linkId?: string | null): LineMessage[] {
  const rows: LineMessage[] = d.items.map((item) => ({
    type: 'box',
    layout: 'baseline',
    spacing: 'sm',
    contents: [
      { type: 'text', text: STATE_MARK[item.state].mark, flex: 0, color: STATE_MARK[item.state].color, weight: 'bold', size: 'sm' },
      { type: 'text', text: item.label, wrap: true, size: 'sm', flex: 1, color: item.state === 'ok' ? MUTED : INK },
    ],
  }));

  const body: LineMessage[] = [{ type: 'box', layout: 'vertical', spacing: 'xs', contents: rows }];
  if (d.lineUnreachable) {
    body.push({ type: 'text', text: 'ตรวจการเชื่อมต่อกับ LINE ไม่ได้ชั่วคราว ข้อที่มีเครื่องหมาย ? ให้กดตรวจอีกครั้งภายหลัง', wrap: true, size: 'xs', color: MUTED, margin: 'md' });
  }
  if (d.firstIssue) {
    body.push({ type: 'separator', margin: 'md' });
    body.push({ type: 'text', text: `ทำต่อ: ${d.firstIssue.title}`, weight: 'bold', wrap: true, size: 'sm', color: INK, margin: 'md' });
    body.push({ type: 'text', text: d.firstIssue.advice, wrap: true, size: 'sm', color: INK });
  } else if (d.ready) {
    body.push({ type: 'separator', margin: 'md' });
    body.push({ type: 'text', text: 'ร้านพร้อมรับคิวแล้ว', weight: 'bold', wrap: true, size: 'sm', color: BRAND, margin: 'md' });
    if (d.suggestRichMenu) {
      body.push({ type: 'text', text: 'แนะนำ: เผยแพร่ Rich Menu เพื่อให้ลูกค้ากดจองจากเมนูได้ทันที', wrap: true, size: 'xs', color: MUTED });
    }
  }

  const footer = compact([
    d.firstIssue ? uriButton(d.firstIssue.linkLabel, d.firstIssue.linkUrl, true) : null,
    !d.firstIssue && d.ready && d.bookingUrl ? uriButton('ลองจองคิว', d.bookingUrl, true) : null,
    postbackButton('ตรวจอีกครั้ง', postback.lineCheck(linkId)),
  ]);

  return [
    {
      type: 'flex',
      altText: `ร้าน ${d.shopName} ตั้งค่าแล้ว ${d.completed}/${d.total}`.slice(0, 400),
      contents: {
        type: 'bubble',
        size: 'mega',
        header: bubbleHeader(`ตั้งค่าแล้ว ${d.completed}/${d.total}`, `ร้าน ${clip(d.shopName, 60)}`),
        body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '16px', contents: body },
        footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: footer },
      },
      quickReply: mainQuickReply([quickPostback('ดูทั้ง 6 ขั้น', postback.lineSetup())]),
    },
  ];
}

/** The check could not run (shop not found, database error). */
export function checkFailedMessages(): LineMessage[] {
  return [text('ตรวจการตั้งค่าไม่ได้ในตอนนี้ ลองใหม่อีกครั้ง หรือกดติดต่อเจ้าหน้าที่', mainQuickReply([], { humanFirst: true }))];
}

const BACK_TO_BOT = { items: [quickPostback('กลับไปคุยกับบอท', postback.bot())] };

/**
 * Hand-off to the team.
 *
 * @param inHours - Whether the team is at work now.
 */
export function humanMessages(inHours: boolean): LineMessage[] {
  const body = inHours
    ? 'ส่งเรื่องให้ทีมงานแล้ว พิมพ์คำถามทิ้งไว้ได้เลย ทีมงานจะตอบในแชทนี้'
    : `ตอนนี้นอกเวลาทำการ (${SUPPORT_HOURS_TEXT}) ทีมงานจะตอบในวันทำการถัดไป พิมพ์คำถามทิ้งไว้ได้เลย\nถ้าระบบล่มใช้งานไม่ได้ แจ้งคำว่า "ระบบล่ม" ได้ตลอด 24 ชม.`;
  return [text(body, BACK_TO_BOT)];
}

/** The person reported the system is down outside support hours. */
export function outageMessages(): LineMessage[] {
  return [text('รับเรื่องระบบล่มแล้ว แจ้งทีมงานเป็นเรื่องด่วนแล้ว\nพิมพ์อาการที่พบและชื่อร้านทิ้งไว้ได้เลย', BACK_TO_BOT)];
}

/** A credential was sent in the chat. */
export function secretWarningMessages(links: BotLinks): LineMessage[] {
  return [text(`${SECRET_WARNING_TEXT}\n\nหน้า ตั้งค่า LINE: ${links.lineSettings}`, mainQuickReply())];
}

/**
 * The bot could not answer.
 *
 * @param offerHuman - Second miss in a row: lead with "talk to a person".
 */
export function unknownMessages(offerHuman: boolean): LineMessage[] {
  return offerHuman
    ? [text('ขออภัยค่ะ ยังตอบเรื่องนี้ไม่ได้ กดติดต่อเจ้าหน้าที่เพื่อส่งเรื่องให้ทีมงานได้เลย', mainQuickReply([], { humanFirst: true }))]
    : [text('ยังตอบเรื่องนี้ไม่ได้ เลือกหัวข้อด้านล่าง หรือกดติดต่อเจ้าหน้าที่', mainQuickReply())];
}

/**
 * Answer to a link code.
 *
 * @param body - Text from `linkOutcomeMessage`.
 * @param linkId - New or existing link, adds "check this shop".
 */
export function linkResultMessages(body: string, linkId?: string | null): LineMessage[] {
  return [text(body, linkId ? mainQuickReply([quickPostback('ตรวจร้านนี้', postback.lineCheck(linkId))]) : undefined)];
}
