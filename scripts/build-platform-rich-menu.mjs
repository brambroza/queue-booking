// Renders the platform OA rich menu (2500x1686) from HTML with the Kanit font.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = process.argv[2];
const out = path.join(root, 'public/images/platform-oa/rich-menu.png');
const font = (f) => readFileSync(path.join(root, 'public/fonts', f)).toString('base64');
const icon = {
  price: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
  trial: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  human: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
};
const cells = [
  ['price', 'ราคา', 'ดูแพ็กเกจทั้งหมด', '#12a862', '#ffffff'],
  ['trial', 'ทดลองใช้', 'เริ่มฟรี ไม่มีวันหมดอายุ', '#0e8f53', '#ffffff'],
  ['link', 'วิธีเชื่อม LINE', '6 ขั้นตอน + ตรวจร้านให้', '#0e8f53', '#ffffff'],
  ['human', 'คุยกับคน', 'จ-ศ 09:00–18:00', '#0f172a', '#ffffff'],
];
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Kanit;font-weight:400;src:url(data:font/ttf;base64,${font('Kanit-Regular.ttf')})}
@font-face{font-family:Kanit;font-weight:700;src:url(data:font/ttf;base64,${font('Kanit-Bold.ttf')})}
*{box-sizing:border-box;margin:0}
body{width:2500px;height:1686px;font-family:Kanit;display:grid;grid-template-columns:1250px 1250px;grid-template-rows:843px 843px;background:#fff}
.c{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;border:6px solid #ffffff}
.i{width:250px;height:250px;border-radius:60px;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center}
svg{width:140px;height:140px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
h1{font-size:150px;font-weight:700;line-height:1.15;margin-top:20px}
p{font-size:66px;font-weight:400;opacity:.9}
</style></head><body>${cells.map(([k, t, s, bg, fg]) => `<div class="c" style="background:${bg};color:${fg}"><div class="i"><svg viewBox="0 0 24 24">${icon[k]}</svg></div><h1>${t}</h1><p>${s}</p></div>`).join('')}</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2500, height: 1686 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
const raw = await page.screenshot({ type: 'png' });
await browser.close();
writeFileSync(out, await sharp(raw).png({ palette: true, colours: 128, compressionLevel: 9 }).toBuffer());
const meta = await sharp(out).metadata();
console.log(out, meta.width, meta.height, statSync(out).size);
