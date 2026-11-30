// Draws the LINE-side pictures of docs/guides/restaurant-booking-flow.html with
// the app's own code: the Flex cards from the builders in src/lib/line/messages*.ts
// painted by src/lib/line/flex-canvas.ts (the renderer the home page uses), and
// the restaurant rich menu from src/lib/line/rich-menu (the image the builder
// uploads to LINE). Same story as scripts/screenshots/shots-restaurant-flow.mts:
// มะลิ, queue A012, โต๊ะ 3, Friday 4 Dec 2026 at 18:00. Every name is fictional.
//
// Needs the dev server for a page with the app's Kanit font loaded. Nothing is
// sent to LINE and no API is called.
// Run from the repo root:
//   SCREENSHOT_BASE_URL=http://localhost:3000 node docs/guides/restaurant-flow-line.mjs
import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const srcDir = path.join(root, 'src');
const outDir = path.join(root, 'public/images/product/restaurant-flow');
const baseUrl = (process.env.SCREENSHOT_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
/** URL prefix the page imports the app's modules from; answered below, never by the server. */
const MODULE_PREFIX = '/__app-src/';
const WEBP_QUALITY = 90;

/**
 * Find the source file behind an extension-less module path.
 * @param {string} modulePath Path under src/, without extension.
 * @returns {string | null} Absolute file path, or null when nothing matches.
 */
function resolveSource(modulePath) {
  const base = path.join(srcDir, modulePath);
  if (!base.startsWith(srcDir + path.sep)) return null;
  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((file) => existsSync(file) && !file.endsWith(path.sep)) ?? null;
}

/**
 * Compile one TypeScript source to a browser module, pointing `@/` imports at MODULE_PREFIX.
 * @param {string} file Absolute path of the source.
 * @returns {Promise<string>} JavaScript module text.
 */
async function compile(file) {
  const source = await readFile(file, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    fileName: file,
  });
  return outputText.replace(/(from\s+|import\s*\(\s*)(['"])@\//g, `$1$2${MODULE_PREFIX}`);
}

/**
 * Build and paint the pictures inside the page. Runs in the browser.
 * @param {string} prefix MODULE_PREFIX.
 * @returns {Promise<Record<string, string>>} Picture name → PNG data URL.
 */
async function paint(prefix) {
  const load = (modulePath) => import(prefix + modulePath);
  const [messages, automation, flex, templates, renderer, layouts, canvasTools, dates] = await Promise.all([
    load('lib/line/messages'),
    load('lib/line/messages-automation'),
    load('lib/line/flex-canvas'),
    load('lib/line/rich-menu/templates'),
    load('lib/line/rich-menu/render'),
    load('lib/line/rich-menu/layouts'),
    load('lib/line/rich-menu/canvas'),
    load('lib/utils/date-format'),
  ]);

  const fontStack = canvasTools.resolveFontStack();
  await canvasTools.ensureFontsLoaded(fontStack);
  const font = (weight, size) => `${weight} ${size}px ${fontStack}`;

  /** Paint one Flex bubble at three times its LINE size. */
  const bubblePng = (message) => {
    const bubble = message.contents;
    const canvas = document.createElement('canvas');
    const probe = canvas.getContext('2d');
    const native = flex.measureFlexBubble(probe, bubble, font);
    const scale = 3;
    canvas.width = Math.round(native.width * scale);
    canvas.height = Math.round(native.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    flex.drawFlexBubble(ctx, bubble, 0, 0, font);
    return canvas.toDataURL('image/png');
  };

  const shopName = 'ครัวคุณแม่';
  const base = { shopName, queueNumber: 'A012', branch: 'สาขาลาดพร้าว', service: 'จองโต๊ะ 2 ที่นั่ง' };
  const date = dates.formatThaiDateLabel('2026-12-04');
  // Example links: the real cards carry the shop's own LIFF URL.
  const liffUrl = 'https://liff.line.me/example';

  const config = templates.templateForBusiness('restaurant');
  const layout = layouts.LAYOUTS[config.layout];
  const menuScale = 0.5;
  const menu = document.createElement('canvas');
  menu.width = Math.round(layout.width * menuScale);
  menu.height = Math.round(layout.height * menuScale);
  await renderer.renderRichMenu(menu.getContext('2d'), config, { scale: menuScale, fontStack, loadImage: canvasTools.loadSvgImage, shopName });

  return {
    'rf-line-rich-menu': menu.toDataURL('image/png'),
    'rf-line-confirm': bubblePng(
      messages.bookingConfirmFlex({ ...base, date, time: '18:00', assignedTo: 'โต๊ะ 3', assignedLabel: 'โต๊ะ', liffUrl, bookingId: 'example' }),
    ),
    'rf-line-reminder': bubblePng(
      messages.bookingReminderFlex({ ...base, date, time: '18:00', assignedTo: 'โต๊ะ 3', minutesBefore: 60, liffUrl, bookingId: 'example' }),
    ),
    'rf-line-called': bubblePng(messages.bookingCalledFlex({ ...base, assignedTo: 'โต๊ะ 3', assignedLabel: 'โต๊ะ', callCount: 1, liffUrl })),
    'rf-line-thanks': bubblePng(
      automation.followupThanksFlex({ shopName, service: base.service, reviewUrl: 'https://g.page/example', bookUrl: liffUrl }),
    ),
  };
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ colorScheme: 'light', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  await context.route(`${baseUrl}${MODULE_PREFIX}**`, async (route) => {
    const file = resolveSource(new URL(route.request().url()).pathname.slice(MODULE_PREFIX.length));
    if (!file) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: await compile(file) });
  });
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle', timeout: 90_000 });
  const pictures = await page.evaluate(paint, MODULE_PREFIX);

  await mkdir(outDir, { recursive: true });
  for (const [name, dataUrl] of Object.entries(pictures)) {
    const file = path.join(outDir, `${name}.webp`);
    const info = await sharp(Buffer.from(dataUrl.split(',')[1], 'base64')).webp({ quality: WEBP_QUALITY }).toFile(file);
    console.log(`ok   ${path.relative(root, file)} (${info.width}x${info.height}, ${Math.round(info.size / 1024)} KB)`);
  }
} finally {
  await browser.close();
}
