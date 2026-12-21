/**
 * What a person on the platform OA (QueueBooking) is asking for. Rule-based:
 * buttons send a postback with an allowlisted `data`, typed text is matched by
 * keyword. No LLM.
 *
 * Pure: no I/O, so every rule is covered by vitest.
 */
import { z } from 'zod';
import { BUSINESS_TYPES, type BusinessType } from '@/lib/line/rich-menu/business-types';
import { looksLikeOwnerLinkMessage } from '@/lib/line/owner-line';

export const PLATFORM_INTENTS = [
  'pricing',
  'pricing_plan_detail',
  'trial',
  'trial_demo',
  'line_setup',
  'line_setup_step',
  'line_setup_check',
  'human',
  'human_cancel',
  'secret_warning',
  'menu',
  'unknown',
] as const;
export type PlatformIntent = (typeof PLATFORM_INTENTS)[number];

export const PLAN_CODES = ['starter', 'professional', 'business', 'enterprise'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** Steps of the LINE setup guide. */
export const LINE_SETUP_STEP_COUNT = 6;

/** Where a postback came from, for the statistics. */
export type IntentSource = 'rich_menu' | 'quick_reply' | 'typed' | 'system';

export type ParsedIntent = {
  intent: PlatformIntent;
  /** `pricing_plan_detail` */
  planCode?: PlanCode;
  /** `trial_demo`: chosen business type; absent = show the picker. */
  businessType?: BusinessType;
  /** `trial_demo`: the "other" button, which links to the full demo list. */
  demoOther?: boolean;
  /** `line_setup_step` */
  step?: number;
  /** `line_setup_check`: id of the shop link row the person picked. */
  linkId?: string;
  /** The person reports the whole system is down (typed "ระบบล่ม"). */
  outage?: boolean;
  source: IntentSource;
};

const MAX_TEXT_LENGTH = 500;

/**
 * Lower-case, collapse spaces and fold "ไลน์" into "line" so one keyword list
 * covers both spellings.
 *
 * @param text - Raw message text.
 */
export function normalizeText(text: string | null | undefined): string {
  return (text ?? '')
    .slice(0, 2000)
    .toLowerCase()
    .replace(/ไลน์/g, 'line')
    .replace(/\s+/g, ' ')
    .trim();
}

const HEX_SECRET_RE = /(^|[^0-9a-f])[0-9a-f]{32}([^0-9a-f]|$)/i;
const LONG_TOKEN_RE = /[A-Za-z0-9+/=]{100,}/;
const LABELLED_SECRET_RE = /(secret|access\s*token)[\s:=>"'`-]{0,12}[A-Za-z0-9+/=_-]{20,}/i;

/**
 * True when the text looks like it carries a LINE credential: a Channel secret
 * (32 hex characters), a Channel access token (a long base64 run), or the word
 * "secret" / "access token" followed by a long string.
 *
 * Such a message is answered with a warning and its text is never stored.
 *
 * @param text - Raw message text.
 */
export function looksLikeSecret(text: string | null | undefined): boolean {
  if (!text) return false;
  return HEX_SECRET_RE.test(text) || LONG_TOKEN_RE.test(text) || LABELLED_SECRET_RE.test(text);
}

type KeywordRule = { intent: PlatformIntent; words: Array<string | RegExp> };

/** Checked in order: narrow words first, wide words ("ฟรี") last. */
const KEYWORD_RULES: KeywordRule[] = [
  { intent: 'human_cancel', words: ['กลับไปคุยกับบอท', 'คุยกับบอท'] },
  {
    intent: 'human',
    words: ['ติดต่อเจ้าหน้าที่', 'คุยกับคน', 'แอดมิน', 'admin', 'เจ้าหน้าที่', 'พนักงาน', 'ติดต่อ', 'โทร', 'ขอสาย', 'ระบบล่ม'],
  },
  { intent: 'line_setup_check', words: ['เช็คการตั้งค่า', 'เช็กการตั้งค่า', 'ตรวจการตั้งค่า', 'ตรวจการเชื่อม', 'ตรวจร้าน'] },
  {
    intent: 'line_setup',
    words: [
      'เชื่อม line',
      'เชื่อมต่อ',
      'ตั้งค่า line',
      'line oa',
      'webhook',
      'เว็บฮุค',
      'liff',
      'token',
      'channel',
      'messaging api',
      'rich menu',
      'ริชเมนู',
      'จองไม่ได้',
    ],
  },
  {
    intent: 'pricing',
    words: ['ราคา', 'เท่าไหร่', 'เท่าไร', 'กี่บาท', 'แพ็กเกจ', 'แพคเกจ', 'แพ็คเกจ', 'ค่าบริการ', 'ค่าใช้จ่าย', 'price', 'package', 'pricing'],
  },
  { intent: 'trial', words: ['ทดลอง', 'ลองใช้', 'ลองเล่น', 'ฟรี', 'สมัคร', 'demo', 'เดโม', 'เริ่มยังไง', 'เริ่มใช้'] },
  { intent: 'menu', words: ['สวัสดี', 'หวัดดี', 'hello', /(^|[^a-z])hi([^a-z]|$)/, 'ช่วย', 'help'] },
];

/** Thai is written without spaces, so string keywords are compared with spaces removed on both sides. */
function matches(text: string, squashed: string, word: string | RegExp): boolean {
  return typeof word === 'string' ? squashed.includes(word.replace(/ /g, '')) : word.test(text);
}

/**
 * Intent of a typed message.
 *
 * Order: a credential in the text wins over everything; then "talk to a
 * person"; then LINE setup, price, trial and the menu. A link code
 * (`OWNER-…`) is never an intent: the webhook handles it before the bot.
 *
 * @param text - Raw message text; null for a sticker, image or file.
 */
export function parsePlatformIntent(text: string | null | undefined): ParsedIntent {
  const source: IntentSource = 'typed';
  if (looksLikeSecret(text)) return { intent: 'secret_warning', source };
  const normalized = normalizeText(text);
  if (!normalized || looksLikeOwnerLinkMessage(text)) return { intent: 'unknown', source };

  if (normalized === 'เมนู' || normalized === 'menu') return { intent: 'human_cancel', source };
  const squashed = normalized.replace(/ /g, '');
  for (const rule of KEYWORD_RULES) {
    if (rule.words.some((w) => matches(normalized, squashed, w))) {
      return rule.intent === 'human' && squashed.includes('ระบบล่ม')
        ? { intent: 'human', outage: true, source }
        : { intent: rule.intent, source };
    }
  }
  return { intent: 'unknown', source };
}

const PostbackSchema = z.object({
  a: z.enum(['pricing', 'plan', 'trial', 'demo', 'line_setup', 'line_step', 'line_check', 'human', 'bot', 'menu']),
  code: z.enum(PLAN_CODES).optional(),
  type: z.enum([...BUSINESS_TYPES, 'other']).optional(),
  n: z.coerce.number().int().min(1).max(LINE_SETUP_STEP_COUNT).optional(),
  link: z.string().uuid().optional(),
  s: z.enum(['rm', 'qr']).optional(),
});

/**
 * Intent of a button press. `data` is parsed as a query string and checked
 * against an allowlist; anything unexpected falls back to the menu, so a
 * hand-made postback can never reach a handler with a raw value.
 *
 * @param data - `event.postback.data`.
 */
export function parsePlatformPostback(data: string | null | undefined): ParsedIntent {
  const fallback: ParsedIntent = { intent: 'menu', source: 'quick_reply' };
  if (!data || data.length > 200) return fallback;
  const parsed = PostbackSchema.safeParse(Object.fromEntries(new URLSearchParams(data)));
  if (!parsed.success) return fallback;
  const p = parsed.data;
  const source: IntentSource = p.s === 'rm' ? 'rich_menu' : 'quick_reply';

  switch (p.a) {
    case 'pricing':
      return { intent: 'pricing', source };
    case 'plan':
      return p.code ? { intent: 'pricing_plan_detail', planCode: p.code, source } : { intent: 'pricing', source };
    case 'trial':
      return { intent: 'trial', source };
    case 'demo':
      if (p.type === 'other') return { intent: 'trial_demo', demoOther: true, source };
      return p.type ? { intent: 'trial_demo', businessType: p.type, source } : { intent: 'trial_demo', source };
    case 'line_setup':
      return { intent: 'line_setup', source };
    case 'line_step':
      return p.n ? { intent: 'line_setup_step', step: p.n, source } : { intent: 'line_setup', source };
    case 'line_check':
      return { intent: 'line_setup_check', linkId: p.link, source };
    case 'human':
      return { intent: 'human', source };
    case 'bot':
      return { intent: 'human_cancel', source };
    default:
      return { intent: 'menu', source };
  }
}

/** Postback `data` strings, built in one place so buttons and the parser cannot drift apart. */
export const postback = {
  pricing: (fromRichMenu = false) => `a=pricing${fromRichMenu ? '&s=rm' : ''}`,
  plan: (code: PlanCode) => `a=plan&code=${code}`,
  trial: (fromRichMenu = false) => `a=trial${fromRichMenu ? '&s=rm' : ''}`,
  demoPicker: () => 'a=demo',
  demo: (type: BusinessType | 'other') => `a=demo&type=${type}`,
  lineSetup: (fromRichMenu = false) => `a=line_setup${fromRichMenu ? '&s=rm' : ''}`,
  lineStep: (n: number) => `a=line_step&n=${n}`,
  lineCheck: (linkId?: string | null) => (linkId ? `a=line_check&link=${linkId}` : 'a=line_check'),
  human: (fromRichMenu = false) => `a=human${fromRichMenu ? '&s=rm' : ''}`,
  bot: () => 'a=bot',
  menu: () => 'a=menu',
};

/**
 * Text that may be written to the event log: nothing for a message that looked
 * like a credential, otherwise the message cut at 500 characters.
 *
 * @param text - Raw message text.
 * @param intent - Intent the parser returned for it.
 */
export function loggableText(text: string | null | undefined, intent: PlatformIntent): string | null {
  if (intent === 'secret_warning' || !text || looksLikeSecret(text)) return null;
  return text.slice(0, MAX_TEXT_LENGTH);
}
