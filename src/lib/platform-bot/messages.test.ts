import { describe, expect, it } from 'vitest';
import { BUSINESS_TYPES } from '@/lib/line/rich-menu/business-types';
import { buildSetupStatus } from '@/lib/onboarding/status';
import { pricingPlans } from '@/lib/subscription/plan-content';
import { pricingPlans as websitePlans } from '@/components/public/content';
import { DEMO_QUICK_TYPES, LINE_SETUP_STEPS, botLinks, demoUrl, planPriceLabel } from './answers';
import { LINE_SETUP_STEP_COUNT, parsePlatformPostback } from './intents';
import {
  REPLY_MESSAGE_MAX,
  checkFailedMessages,
  demoLinkMessages,
  demoPickerMessages,
  diagnosisMessages,
  greetingMessages,
  humanMessages,
  lineSetupMessages,
  lineStepMessages,
  linkHelpMessages,
  linkResultMessages,
  menuMessages,
  outageMessages,
  planDetailMessages,
  pricingMessages,
  secretWarningMessages,
  shopPickerMessages,
  trialMessages,
  unknownMessages,
  type LineMessage,
} from './messages';
import { diagnoseSetup } from './setup-diagnosis';

const links = botLinks('https://queuebooking.example/');
const linkId = '3f1c8a52-6c0e-4d0b-9a0e-1b2c3d4e5f60';
const diagnosis = diagnoseSetup({
  shopName: 'ร้านทดสอบ',
  setup: buildSetupStatus({ branches: 1, services: 1, workingHours: 1, lineConnected: true, bookings: 0 }),
  line: { hasToken: true, hasSecret: true, hasLiff: true, tokenValid: true, webhookMatches: true, webhookActive: false },
  richMenuPublished: false,
  links,
});

const ALL: Record<string, LineMessage[]> = {
  greeting: greetingMessages(),
  menu: menuMessages(),
  pricing: pricingMessages(links),
  planDetail: planDetailMessages(pricingPlans[1], links),
  trial: trialMessages(links),
  demoPicker: demoPickerMessages(),
  demoLink: demoLinkMessages(links, 'spa', 'สปา / ร้านนวด'),
  demoOther: demoLinkMessages(links, null),
  lineSetup: lineSetupMessages(links),
  lineStep: lineStepMessages(3, links),
  linkHelp: linkHelpMessages(links),
  shopPicker: shopPickerMessages(
    Array.from({ length: 12 }, (_, i) => ({ linkId, shopId: `s${i}`, shopName: `ร้าน ${i}`, label: `ร้าน ${i}` })),
  ),
  diagnosis: diagnosisMessages(diagnosis, linkId),
  checkFailed: checkFailedMessages(),
  humanIn: humanMessages(true),
  humanOff: humanMessages(false),
  outage: outageMessages(),
  secret: secretWarningMessages(links),
  unknown: unknownMessages(false),
  unknownHuman: unknownMessages(true),
  linkResult: linkResultMessages('เชื่อมแล้ว', linkId),
};

/** Every object nested in a message tree. */
function walk(node: unknown, visit: (o: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) return node.forEach((n) => walk(n, visit));
  if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>);
    Object.values(node).forEach((v) => walk(v, visit));
  }
}

function actions(messages: LineMessage[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  walk(messages, (o) => {
    if (o.action && typeof o.action === 'object') out.push(o.action as Record<string, unknown>);
  });
  return out;
}

describe('LINE limits', () => {
  it.each(Object.entries(ALL))('%s fits one reply', (_name, messages) => {
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.length).toBeLessThanOrEqual(REPLY_MESSAGE_MAX);
  });

  it.each(Object.entries(ALL))('%s keeps quick replies within 13 buttons and 20 characters', (_name, messages) => {
    for (const message of messages) {
      const quick = (message.quickReply as { items?: Array<{ action: { label: string } }> } | undefined)?.items ?? [];
      expect(quick.length).toBeLessThanOrEqual(13);
      for (const item of quick) {
        expect(item.action.label.length).toBeGreaterThan(0);
        expect(item.action.label.length).toBeLessThanOrEqual(20);
        expect(item.action.label).not.toContain('…');
      }
    }
  });

  it.each(Object.entries(ALL))('%s uses https links only', (_name, messages) => {
    for (const action of actions(messages)) {
      if (action.type === 'uri') expect(String(action.uri)).toMatch(/^https:\/\//);
    }
    walk(messages, (o) => {
      if (o.type === 'image') {
        expect(String(o.originalContentUrl)).toMatch(/^https:\/\//);
        expect(String(o.previewImageUrl)).toMatch(/^https:\/\//);
      }
    });
  });

  it.each(Object.entries(ALL))('%s sends postbacks the parser accepts', (_name, messages) => {
    for (const action of actions(messages)) {
      if (action.type !== 'postback') continue;
      const data = String(action.data);
      expect(data.length).toBeLessThanOrEqual(300);
      // A rejected postback falls back to `menu`; only the menu button may do that.
      if (data !== 'a=menu') expect(parsePlatformPostback(data).intent).not.toBe('menu');
      expect(String(action.displayText ?? '').length).toBeGreaterThan(0);
    }
  });

  it('keeps text messages under the LINE cap', () => {
    walk(Object.values(ALL), (o) => {
      if (o.type === 'text' && typeof o.text === 'string') expect(o.text.length).toBeLessThanOrEqual(5000);
    });
  });
});

describe('copy rules', () => {
  const everything = JSON.stringify(ALL);

  it('never says deposit or a trial of N days', () => {
    expect(everything).not.toContain('มัดจำ');
    expect(everything).not.toMatch(/ทดลองใช้\s*\d+\s*วัน/);
  });

  it('never asks for a credential in the chat', () => {
    expect(JSON.stringify(ALL.linkHelp)).toContain('ไม่ใช่ Channel secret');
    expect(JSON.stringify(ALL.secret)).toContain('อย่าส่ง');
  });

  it('states the support hours of the website', () => {
    expect(JSON.stringify(ALL.humanOff)).toContain('จ-ศ 09:00–18:00');
  });
});

describe('pricing', () => {
  it('reads the same plan list as the website', () => {
    expect(pricingPlans).toBe(websitePlans);
  });

  it('shows one card per plan with the website price', () => {
    const [flex] = pricingMessages(links);
    const bubbles = (flex.contents as { contents: unknown[] }).contents;
    expect(bubbles).toHaveLength(pricingPlans.length);
    const text = JSON.stringify(flex);
    for (const plan of pricingPlans) {
      expect(text).toContain(plan.name);
      expect(text).toContain(planPriceLabel(plan));
      for (const item of plan.items) expect(text).toContain(item);
    }
    expect(text).toContain('990 บาท/เดือน');
  });

  it('routes Enterprise to a person', () => {
    const [flex] = pricingMessages(links);
    const enterprise = (flex.contents as { contents: LineMessage[] }).contents[3];
    expect(actions([enterprise]).map((a) => a.data)).toEqual(['a=human']);
  });
});

describe('LINE setup', () => {
  it('has six steps, each tappable', () => {
    expect(LINE_SETUP_STEPS).toHaveLength(LINE_SETUP_STEP_COUNT);
    const data = actions(lineSetupMessages(links)).map((a) => a.data);
    for (let n = 1; n <= LINE_SETUP_STEP_COUNT; n += 1) expect(data).toContain(`a=line_step&n=${n}`);
  });

  it('leaves the image out when the app URL is not https', () => {
    const local = lineSetupMessages(botLinks('http://localhost:3000'));
    expect(local.some((m) => m.type === 'image')).toBe(false);
    expect(lineSetupMessages(links).some((m) => m.type === 'image')).toBe(true);
  });

  it('offers the next step until the last one', () => {
    expect(JSON.stringify(lineStepMessages(1, links))).toContain('a=line_step&n=2');
    expect(JSON.stringify(lineStepMessages(6, links))).not.toContain('a=line_step&n=7');
  });
});

describe('diagnosis card', () => {
  it('names the shop and shows only the first issue', () => {
    const text = JSON.stringify(diagnosisMessages(diagnosis, linkId));
    expect(text).toContain('ร้านทดสอบ');
    expect(text).toContain('ตั้งค่าแล้ว 4/5');
    expect(text).toContain('ยังไม่ได้เปิด Use webhook');
    expect(text).not.toContain('ยังไม่มีคิวแรก');
  });

  it('carries the shop link in "check again"', () => {
    expect(JSON.stringify(diagnosisMessages(diagnosis, linkId))).toContain(`a=line_check&link=${linkId}`);
    expect(JSON.stringify(diagnosisMessages(diagnosis, null))).toContain('"data":"a=line_check"');
  });
});

describe('demo links', () => {
  it('offers twelve types plus other', () => {
    expect(DEMO_QUICK_TYPES).toHaveLength(12);
    const [picker] = demoPickerMessages();
    expect((picker.quickReply as { items: unknown[] }).items).toHaveLength(13);
  });

  it('builds a sandbox link for every business type', () => {
    for (const type of BUSINESS_TYPES) expect(demoUrl(links, type)).toMatch(/^https:\/\/queuebooking\.example\/sandbox-demo\/[a-z-]+$/);
  });
});
