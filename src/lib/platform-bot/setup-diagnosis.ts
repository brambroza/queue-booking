/**
 * "Where is my shop's LINE setup stuck": turns what the server read (row
 * counts, whether each credential exists, what LINE reports about the webhook)
 * into a checklist and the first thing to fix.
 *
 * Pure. Takes booleans only — no token, secret or LIFF id ever enters this
 * module, so none can leak into a chat message built from its output.
 */
import type { SetupStatus } from '@/lib/onboarding/status';
import type { BotLinks } from './answers';

export type LineChecks = {
  hasToken: boolean;
  hasSecret: boolean;
  hasLiff: boolean;
  /** LINE accepted the shop's token (`/v2/bot/info`). null = not checked / LINE not reachable. */
  tokenValid: boolean | null;
  /** The channel's webhook URL equals this shop's webhook URL. null = unknown. */
  webhookMatches: boolean | null;
  /** LINE's "Use webhook" switch. null = unknown. */
  webhookActive: boolean | null;
};

export type DiagnosisInput = {
  shopName: string;
  setup: SetupStatus;
  line: LineChecks;
  richMenuPublished: boolean;
  links: BotLinks;
  /** LIFF booking link of the shop, for "try a booking". */
  bookingUrl?: string | null;
};

export type DiagnosisKey =
  | 'branch'
  | 'service'
  | 'working_hours'
  | 'token'
  | 'secret'
  | 'token_valid'
  | 'webhook_url'
  | 'webhook_active'
  | 'liff'
  | 'first_booking';

export type DiagnosisItem = {
  key: DiagnosisKey;
  label: string;
  /** unknown = LINE could not be asked right now. */
  state: 'ok' | 'todo' | 'unknown';
};

export type DiagnosisIssue = {
  key: DiagnosisKey;
  title: string;
  advice: string;
  linkLabel: string;
  linkUrl: string;
};

export type Diagnosis = {
  shopName: string;
  /** Steps done out of `total`, the same five the dashboard checklist counts. */
  completed: number;
  total: number;
  items: DiagnosisItem[];
  /** The first unfinished item, with what to do. null = nothing left. */
  firstIssue: DiagnosisIssue | null;
  /** LINE did not answer, so the webhook / token checks are missing. */
  lineUnreachable: boolean;
  /** Every item is ok. */
  ready: boolean;
  /** Not an error: the shop has no published rich menu yet. */
  suggestRichMenu: boolean;
  bookingUrl: string | null;
};

const LABELS: Record<DiagnosisKey, string> = {
  branch: 'มีสาขา',
  service: 'มีบริการ',
  working_hours: 'ตั้งเวลาทำการ',
  token: 'ใส่ Channel access token',
  secret: 'ใส่ Channel secret',
  token_valid: 'Token ใช้งานได้',
  webhook_url: 'Webhook URL ถูกต้อง',
  webhook_active: 'เปิด Use webhook',
  liff: 'มี LIFF สำหรับจองคิว',
  first_booking: 'มีคิวแรกแล้ว',
};

function issueFor(key: DiagnosisKey, input: DiagnosisInput): DiagnosisIssue {
  const { links } = input;
  const lineSettings = { linkLabel: 'เปิดหน้า ตั้งค่า LINE', linkUrl: links.lineSettings };
  switch (key) {
    case 'branch':
      return { key, title: 'ยังไม่มีสาขา', advice: 'เพิ่มสาขาอย่างน้อย 1 สาขา ลูกค้าจึงจะเลือกจองได้', linkLabel: 'เปิดหน้า สาขา', linkUrl: links.branches };
    case 'service':
      return { key, title: 'ยังไม่มีบริการ', advice: 'เพิ่มบริการอย่างน้อย 1 รายการ พร้อมระยะเวลาและราคา', linkLabel: 'เปิดหน้า บริการ', linkUrl: links.services };
    case 'working_hours':
      return { key, title: 'ยังไม่ได้ตั้งเวลาทำการ', advice: 'ตั้งวันและเวลาเปิดร้าน ระบบจะสร้างรอบจองจากเวลานี้', linkLabel: 'เปิดหน้า เวลาทำการ', linkUrl: links.workingHours };
    case 'token':
      return {
        key,
        title: 'ยังไม่ได้ใส่ Channel access token',
        advice: 'ทำขั้นที่ 3 ของคู่มือ: คัดลอก Channel access token จาก LINE Developers มาวางในหน้า ตั้งค่า LINE แล้วกดบันทึก อย่าส่ง token มาในแชทนี้',
        ...lineSettings,
      };
    case 'secret':
      return {
        key,
        title: 'ยังไม่ได้ใส่ Channel secret',
        advice: 'ทำขั้นที่ 3 ของคู่มือ: คัดลอก Channel secret จากแท็บ Basic settings มาวางในหน้า ตั้งค่า LINE แล้วกดบันทึก อย่าส่ง secret มาในแชทนี้',
        ...lineSettings,
      };
    case 'token_valid':
      return {
        key,
        title: 'Token ใช้ไม่ได้',
        advice: 'Token ไม่ถูกต้องหรือถูกออกใหม่ ให้กด Issue ใน LINE Developers แล้วคัดลอกมาวางใหม่ในหน้า ตั้งค่า LINE',
        ...lineSettings,
      };
    case 'webhook_url':
      return {
        key,
        title: 'Webhook URL ยังไม่ชี้มาที่ระบบ',
        advice: 'เปิดหน้า ตั้งค่า LINE แล้วกดปุ่ม ตั้งค่า Webhook ให้อัตโนมัติ ระบบจะตั้ง URL ให้เอง',
        ...lineSettings,
      };
    case 'webhook_active':
      return {
        key,
        title: 'ยังไม่ได้เปิด Use webhook',
        advice: 'เปิดสวิตช์ Use webhook ใน LINE Developers แท็บ Messaging API ของ channel ร้าน ขั้นนี้ระบบเปิดแทนไม่ได้ เปิดแล้วกดตรวจอีกครั้ง',
        linkLabel: 'เปิด LINE Developers',
        linkUrl: 'https://developers.line.biz/console/',
      };
    case 'liff':
      return {
        key,
        title: 'ยังไม่มี LIFF สำหรับจองคิว',
        advice: 'ทำขั้นที่ 5 ของคู่มือ: สร้าง LINE Login channel แล้วกด สร้าง LIFF ให้อัตโนมัติ ในหน้า ตั้งค่า LINE',
        ...lineSettings,
      };
    default:
      return {
        key: 'first_booking',
        title: 'ยังไม่มีคิวแรก',
        advice: 'ลองจองเองจาก LINE OA ของร้าน 1 คิว เพื่อยืนยันว่าลูกค้าจองได้จริง',
        linkLabel: input.bookingUrl ? 'ลองจองคิว' : 'เปิดหน้า การจอง',
        linkUrl: input.bookingUrl || links.bookings,
      };
  }
}

/**
 * Build the checklist and pick the first thing to fix.
 *
 * Order = the order a shop is set up in: branch, service, working hours, the
 * two credentials, token accepted by LINE, webhook URL, "Use webhook" switch,
 * LIFF, first booking. Checks that depend on an earlier missing value are not
 * reported as broken (no token = the webhook checks are simply "todo").
 *
 * @param input - Facts read by the server.
 */
export function diagnoseSetup(input: DiagnosisInput): Diagnosis {
  const done = (key: 'branch' | 'service' | 'working_hours' | 'first_booking') =>
    input.setup.steps.find((s) => s.key === key)?.done ?? false;
  const { line } = input;

  const fromLine = (value: boolean | null): DiagnosisItem['state'] => {
    if (!line.hasToken) return 'todo';
    if (value === null) return 'unknown';
    return value ? 'ok' : 'todo';
  };
  // A webhook can only be judged once LINE accepted the token.
  const webhookState = (value: boolean | null): DiagnosisItem['state'] =>
    line.hasToken && line.tokenValid === false ? 'todo' : fromLine(value);

  const states: Record<DiagnosisKey, DiagnosisItem['state']> = {
    branch: done('branch') ? 'ok' : 'todo',
    service: done('service') ? 'ok' : 'todo',
    working_hours: done('working_hours') ? 'ok' : 'todo',
    token: line.hasToken ? 'ok' : 'todo',
    secret: line.hasSecret ? 'ok' : 'todo',
    token_valid: fromLine(line.tokenValid),
    webhook_url: webhookState(line.webhookMatches),
    webhook_active: webhookState(line.webhookActive),
    liff: line.hasLiff ? 'ok' : 'todo',
    first_booking: done('first_booking') ? 'ok' : 'todo',
  };

  const order: DiagnosisKey[] = [
    'branch',
    'service',
    'working_hours',
    'token',
    'secret',
    'token_valid',
    'webhook_url',
    'webhook_active',
    'liff',
    'first_booking',
  ];
  const items: DiagnosisItem[] = order.map((key) => ({ key, label: LABELS[key], state: states[key] }));
  const firstTodo = items.find((i) => i.state === 'todo');
  const lineUnreachable = line.hasToken && items.some((i) => i.state === 'unknown');

  return {
    shopName: input.shopName,
    completed: input.setup.completed,
    total: input.setup.total,
    items,
    firstIssue: firstTodo ? issueFor(firstTodo.key, input) : null,
    lineUnreachable,
    ready: items.every((i) => i.state === 'ok'),
    suggestRichMenu: !input.richMenuPublished,
    bookingUrl: input.bookingUrl ?? null,
  };
}
