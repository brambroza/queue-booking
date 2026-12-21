// Renders the platform OA rich menu (2500x1686, four equal tap areas) from HTML
// with the Kanit font. Run: node scripts/build-platform-rich-menu.mjs "$PWD"
//
// Look: four pastel cards on a warm white canvas, white icon tiles, and one
// large QueueBooking mark (four linked rings), whole and centred across the four cards,
// as a soft white background. Each card sits inside its own quadrant, so the
// picture matches the grid2x2 tap areas in src/lib/platform-bot/rich-menu.ts.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = process.argv[2];
const out = path.join(root, 'public/images/platform-oa/rich-menu.png');
const font = (f) => readFileSync(path.join(root, 'public/fonts', f)).toString('base64');
const MAX_BYTES = 1024 * 1024; // LINE limit for a rich menu image

const icon = {
  price: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
  trial: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  human: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
};

// Order = tap areas of grid2x2: top-left, top-right, bottom-left, bottom-right.
const cells = [
  { key: 'price', no: '01', title: 'ราคา', hint: 'ดูแพ็กเกจทั้งหมด' },
  { key: 'trial', no: '02', title: 'ทดลองใช้', hint: 'เริ่มฟรี ไม่มีวันหมดอายุ' },
  { key: 'link', no: '03', title: 'วิธีเชื่อม LINE', hint: '6 ขั้นตอน + ตรวจร้านให้' },
  { key: 'human', no: '04', title: 'ติดต่อเจ้าหน้าที่', hint: 'จ-ศ 09:00–18:00' },
];

// The QueueBooking mark (four linked rings), redrawn as vector so it stays sharp at any size.
const LOGO_SIZE = 1400;
const logoMark = `<svg width="${LOGO_SIZE}" height="${LOGO_SIZE}" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-width="15.2"><circle cx="32" cy="32" r="17.6"/><circle cx="68" cy="32" r="17.6"/><circle cx="32" cy="68" r="17.6"/><circle cx="68" cy="68" r="17.6"/></svg>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Kanit;font-weight:400;src:url(data:font/ttf;base64,${font('Kanit-Regular.ttf')})}
@font-face{font-family:Kanit;font-weight:700;src:url(data:font/ttf;base64,${font('Kanit-Bold.ttf')})}
*{box-sizing:border-box;margin:0}
body{width:2500px;height:1686px;font-family:Kanit;position:relative;overflow:hidden;background:#fbfaf6}
.wrap{position:absolute;inset:0;display:grid;grid-template-columns:1250px 1250px;grid-template-rows:843px 843px}
.q:nth-child(1){padding:48px 24px 24px 48px}.q:nth-child(2){padding:48px 48px 24px 24px}
.q:nth-child(3){padding:24px 24px 48px 48px}.q:nth-child(4){padding:24px 48px 48px 24px}
.c{position:relative;height:100%;border-radius:96px;padding:72px 78px;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;color:var(--fg);box-shadow:inset 0 4px 0 rgba(255,255,255,.7)}
.price .c{background:#dcf5e8;--fg:#0b3a26;--sub:#3f6b57;--ic:#12a862}
.trial .c{background:#fff0c9;--fg:#4d3300;--sub:#7a5a14;--ic:#e08a00}
.link .c{background:#d6f1f4;--fg:#083f47;--sub:#33686f;--ic:#0d8f9c}
.human .c{background:#e5e3ff;--fg:#26216b;--sub:#514c94;--ic:#5148e0}
/* The logo lies over the card colours and under the icons and words. */
.logo{position:absolute;inset:0;z-index:2;overflow:hidden;display:flex;align-items:center;justify-content:center;opacity:.62}
.top,.txt{position:relative;z-index:3}
.top{display:flex;align-items:flex-start;justify-content:space-between}
.ic{width:230px;height:230px;border-radius:76px;display:flex;align-items:center;justify-content:center;flex:none;background:#fff;box-shadow:0 20px 40px rgba(0,0,0,.08),inset -6px -8px 16px rgba(0,0,0,.05)}
.ic svg{width:122px;height:122px;fill:none;stroke:var(--ic);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.no{font-size:50px;font-weight:700;letter-spacing:.14em;color:rgba(0,0,0,.22)}
h1{font-size:150px;font-weight:700;line-height:1.1;letter-spacing:-.01em;white-space:nowrap}
p{font-size:70px;font-weight:400;color:var(--sub);margin-top:8px;white-space:nowrap}
</style></head><body><div class="wrap">${cells
  .map(
    (c) => `<div class="q ${c.key}"><div class="c">
      <div class="top"><div class="ic"><svg viewBox="0 0 24 24">${icon[c.key]}</svg></div><span class="no">${c.no}</span></div>
      <div class="txt"><h1>${c.title}</h1><p>${c.hint}</p></div>
    </div></div>`,
  )
  .join('')}</div><div class="logo">${logoMark}</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2500, height: 1686 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
const raw = await page.screenshot({ type: 'png' });
await browser.close();

// Full colour first; fall back to a dithered palette if the file ever passes LINE's limit.
let buffer = await sharp(raw).png({ compressionLevel: 9, effort: 10 }).toBuffer();
let mode = 'truecolour';
if (buffer.length > MAX_BYTES) {
  buffer = await sharp(raw).png({ palette: true, colours: 256, dither: 1, compressionLevel: 9, effort: 10 }).toBuffer();
  mode = 'palette 256';
}
if (buffer.length > MAX_BYTES) throw new Error(`rich menu image is ${buffer.length} bytes, over LINE's 1 MB limit`);
writeFileSync(out, buffer);
const meta = await sharp(out).metadata();
console.log(out, meta.width, meta.height, statSync(out).size, mode);
