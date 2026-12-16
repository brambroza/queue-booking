/**
 * Builds the pictures of the blog post `line-oa-auto-setup-webhook-liff`:
 * 1. captures the real portal LINE settings page from /dev-preview/line-settings
 *    (dev server only, no login; every /api call is answered here from sample data),
 * 2. puts those captures and the redacted LINE screenshots into one 1600x900
 *    frame each, with numbered rings on the controls the owner must press,
 * 3. writes WebP files to public/images/product/line-setup-auto/.
 *
 * All identifiers are made up. Never type a real token or secret here.
 * Usage: node docs/guides/build-line-setup-blog-images.mjs [baseUrl]
 */
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/+$/, '');
const OUT = 'public/images/product/line-setup-auto';
const TMP = mkdtempSync(join(tmpdir(), 'line-setup-'));
mkdirSync(OUT, { recursive: true });

const SHOP_KEY = 'SHOP-XXXXXX';
const ENDPOINT = `https://queuebooking.com/api/line/webhook/${SHOP_KEY}`;
const SAMPLE = { token: 'EXAMPLE-ACCESS-TOKEN-xxxxxxxxxxxxxxxxxxxx', secret: 'example-secret-xxxxxxxxxxxxxxxxx', loginId: '2000000000' };
const LIFF = { booking: '2000000000-AbCdEfGh', member: '2000000000-JkLmNpQr' };

/** Webhook answers: everything fine, and "Use webhook" still off. */
const WEBHOOK = {
  ok: { endpoint: ENDPOINT, previousEndpoint: '', skipped: false, active: true, test: { success: true, statusCode: 200, message: 'LINE ส่งข้อความทดสอบถึงระบบสำเร็จ' } },
  off: { endpoint: ENDPOINT, previousEndpoint: '', skipped: false, active: false, test: { success: true, statusCode: 200, message: 'LINE ส่งข้อความทดสอบถึงระบบสำเร็จ' } },
};

const browser = await chromium.launch();

/**
 * Opens the preview page with sample API answers.
 * @param {'ok'|'off'} webhook Which webhook answer to give.
 */
async function openSettings(webhook) {
  const context = await browser.newContext({ viewport: { width: 760, height: 5000 }, deviceScaleFactor: 3, colorScheme: 'light', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  await context.addInitScript(() => {
    localStorage.setItem('qb-color-mode', 'light');
    localStorage.setItem('qb-cookie-consent', JSON.stringify({ necessary: true, analytics: false, marketing: false, version: 1, updatedAt: new Date().toISOString() }));
  });
  const answers = {
    'GET /api/line-settings': { shop_key: SHOP_KEY, auto_reply_enabled: true },
    'PATCH /api/line-settings': {},
    'POST /api/line-settings/webhook-auto': WEBHOOK[webhook],
    'POST /api/line-settings/liff-auto': { liffId: LIFF.booking, liffIdLoginShop: LIFF.member, created: ['booking', 'member'], updated: [] },
    'POST /api/line-settings/test': { checks: [], ok: true },
  };
  await context.route(`${BASE}/api/**`, (route) => {
    const data = answers[`${route.request().method()} ${new URL(route.request().url()).pathname}`];
    return data ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) }) : route.abort();
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/dev-preview/line-settings`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByText(SHOP_KEY).first().waitFor({ timeout: 60000 });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/**
 * Screenshots a part of the page and returns the file and the rings' boxes in that part.
 * @param page Playwright page.
 * @param name File name.
 * @param part Locator of the card.
 * @param targets Locators to ring.
 * @param upTo Optional locator: cut the card below it.
 */
async function capture(page, name, part, targets, upTo) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const card = await part.boundingBox();
  const end = upTo ? await upTo.boundingBox() : null;
  const clip = { x: card.x, y: card.y, width: card.width, height: end ? end.y + end.height + 14 - card.y : card.height };
  const boxes = [];
  for (const t of targets) {
    const b = await t.boundingBox();
    boxes.push([b.x - clip.x, b.y - clip.y, b.width, b.height]);
  }
  const path = join(TMP, `${name}.png`);
  await page.screenshot({ path, clip, fullPage: true });
  return { src: path, size: [clip.width, clip.height], boxes };
}

const shots = {};
{
  const page = await openSettings('ok');
  const form = page.locator('form', { hasText: 'ข้อมูลเชื่อมต่อ LINE OA' });
  const token = page.getByPlaceholder('ใส่ Channel Access Token (Long-lived)');
  const secret = page.getByPlaceholder('ใส่ Channel Secret', { exact: true });
  await token.fill(SAMPLE.token);
  await secret.fill(SAMPLE.secret);
  await secret.blur();
  shots.paste = await capture(page, 'paste', form, [token, secret], secret);

  const save = form.getByRole('button', { name: 'บันทึก', exact: true });
  await save.click();
  const links = page.locator('section', { hasText: 'ลิงก์สำหรับตั้งค่าใน LINE Developer' }).last();
  const list = links.locator('ul');
  await list.waitFor();
  shots.webhookOk = await capture(page, 'webhook-ok', links, [list], list);

  const liff = page.locator('form', { hasText: 'สร้าง LIFF อัตโนมัติ' });
  const id = liff.getByPlaceholder('เช่น 2001234567');
  const sec = liff.getByPlaceholder('32 ตัวอักษร');
  const go = liff.getByRole('button');
  await id.fill(SAMPLE.loginId);
  await sec.fill(SAMPLE.secret);
  await sec.blur();
  shots.liffFill = await capture(page, 'liff-fill', liff, [id, sec, go]);
  await go.click();
  const done = liff.locator('p', { hasText: 'จองคิว: ' });
  await done.waitFor();
  shots.liffDone = await capture(page, 'liff-done', liff, [done]);
  await page.context().close();
}
{
  const page = await openSettings('off');
  const links = page.locator('section', { hasText: 'ลิงก์สำหรับตั้งค่าใน LINE Developer' }).last();
  const again = links.getByRole('button');
  await again.click();
  const list = links.locator('ul');
  await list.waitFor();
  shots.webhookOff = await capture(page, 'webhook-off', links, [list.locator('li').nth(1), again], list);
  await page.context().close();
}

/** File as a data URI, so the frame page needs no file access. */
const uri = (file, type) => `data:${type};base64,${readFileSync(resolve(file)).toString('base64')}`;
const FONT = (w, f) => `@font-face{font-family:K;font-weight:${w};src:url(${uri(`public/fonts/${f}`, 'font/ttf')})}`;
const CSS = `${FONT(400, 'Kanit-Regular.ttf')}${FONT(700, 'Kanit-Bold.ttf')}
*{box-sizing:border-box;margin:0}body{width:1600px;height:900px;background:#eaf5ee;font-family:K;color:#14211a;position:relative;overflow:hidden}
.head{position:absolute;left:56px;right:56px;top:34px;display:flex;align-items:center;gap:24px}
.n{background:#0a6b3d;color:#fff;font-weight:700;font-size:34px;border-radius:999px;padding:8px 28px;white-space:nowrap}
.head h1{font-size:46px;line-height:1.2;font-weight:700;flex:1}.where{font-size:28px;color:#33463b;background:#fff;border-radius:14px;padding:8px 20px;white-space:nowrap}
.shot{position:absolute;background:#fff;border-radius:20px;box-shadow:0 14px 44px rgba(10,60,35,.18);overflow:hidden}
.shot img{position:absolute;display:block;max-width:none}
.mask{position:absolute;background:#e3e9e5;color:#4c5b52;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:24px}
.ring{position:absolute;border:6px solid #e8590c;border-radius:16px}
.dot{position:absolute;width:56px;height:56px;border-radius:50%;background:#e8590c;color:#fff;font-weight:700;font-size:34px;display:grid;place-items:center;line-height:1;border:4px solid #fff}
.tag{position:absolute;background:#7a2e00;color:#fff;font-size:30px;line-height:1.3;border-radius:14px;padding:8px 20px;white-space:nowrap}`;

const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

/** Renders one 1600x900 body to WebP. */
async function render(file, body, extra = '') {
  await page.setContent(`<!doctype html><html lang="th"><meta charset="utf-8"><style>${CSS}${extra}</style><body>${body}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => [...document.querySelectorAll('.tag,.head,.fit')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 1590 || r.bottom > 892 || r.left < 8; }).map((e) => e.textContent.slice(0, 40)));
  if (over.length) console.warn(`overflow in ${file}:`, over);
  const png = await page.screenshot();
  const info = await sharp(png).webp({ quality: 86 }).toFile(join(OUT, file));
  console.log(`ok ${file} ${Math.round(info.size / 1024)} KB`);
}

/**
 * A framed screenshot with rings.
 * @param file Output name.
 * @param head [badge, title, where]
 * @param shot { src, size: coordinate space of the numbers below, crop?, masks?, rings: [{ box, tag, at: [dx, dy] from the ring's bottom-left in frame px, dot: 'left' = number beside the ring instead of on its corner }] }
 */
async function framed(file, [badge, title, where], shot) {
  const [cx, cy, cw, ch] = shot.crop ?? [0, 0, ...shot.size];
  const k = Math.min(1488 / cw, 712 / ch);
  const w = cw * k;
  const h = ch * k;
  const left = (1600 - w) / 2;
  const top = 140 + (728 - h) / 2;
  const at = ([x, y, bw, bh]) => [(x - cx) * k, (y - cy) * k, bw * k, bh * k];
  const masks = (shot.masks ?? []).map((m) => { const [x, y, bw, bh] = at(m); return `<div class="mask" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px">ค่าของร้านคุณ</div>`; }).join('');
  const rings = shot.rings.map((r, i) => {
    const [x, y, bw, bh] = at(r.box);
    const p = 9;
    const [dx, dy] = r.at ?? [60, 18];
    const [ox, oy] = r.dot === 'left' ? [-46, bh / 2 - 28] : [-40, -40];
    return `<div class="ring" style="left:${left + x - p}px;top:${top + y - p}px;width:${bw + p * 2}px;height:${bh + p * 2}px"></div>`
      + (shot.rings.length < 2 ? '' : `<div class="dot" style="left:${left + x + ox}px;top:${top + y + oy}px">${i + 1}</div>`)
      + (r.tag ? `<div class="tag" style="left:${left + x + dx}px;top:${top + y + bh + dy}px">${r.tag}</div>` : '');
  }).join('');
  await render(file, `<div class="head"><span class="n">${badge}</span><h1>${title}</h1><span class="where">${where}</span></div>
    <div class="shot" style="left:${left}px;top:${top}px;width:${w}px;height:${h}px"><img src="${uri(shot.src, 'image/png')}" style="left:${-cx * k}px;top:${-cy * k}px;width:${shot.size[0] * k}px">${masks}</div>${rings}`);
}

const line = (n) => `docs/guides/images/line/line-${n}.png`;
const s02 = 1500 / 2950;
await framed('step-1-messaging-api.webp', ['ขั้นที่ 1', 'เปิด Messaging API', 'LINE OA Manager'], {
  src: line('02-messaging-api'), size: [1500, 1398 * s02], crop: [0, 0, 1500, 580],
  masks: [[645, 299, 273, 35], [645, 345, 273, 35], [544, 409, 500, 34]],
  rings: [{ box: [1386, 4, 108, 56], tag: 'กดตั้งค่า', at: [-60, 22] }, { box: [44, 219, 144, 30], tag: 'เลือก Messaging API', at: [-30, 18] }, { box: [524, 240, 92, 30], tag: 'สถานะต้องขึ้น กำลังใช้งาน', at: [110, -44] }],
});
await framed('step-2-channel-secret.webp', ['ขั้นที่ 2', 'คัดลอก Channel secret', 'LINE Developers'], {
  src: line('04-channel-secret'), size: [1500, 1398 * 1500 / 2352], crop: [292, 34, 900, 440], masks: [[539, 408, 394, 42]],
  rings: [{ box: [676, 56, 140, 30], tag: 'แท็บ Basic settings', at: [262, -56] }, { box: [934, 412, 30, 34], tag: 'กดไอคอนคัดลอก', at: [72, -56] }],
});
await framed('step-2-access-token.webp', ['ขั้นที่ 2', 'ออกและคัดลอก Access token', 'LINE Developers'], {
  src: line('05-access-token'), size: [1500, 1398 * 1500 / 2602], crop: [262, 32, 1238, 640], masks: [[315, 569, 1091, 64]],
  rings: [{ box: [608, 50, 136, 30], tag: 'แท็บ Messaging API', at: [180, -46] }, { box: [1428, 588, 30, 32], tag: 'กด Issue ครั้งแรก แล้วคัดลอก', at: [-460, -150] }],
});
await framed('step-3-response-settings.webp', ['ขั้นที่ 3', 'เปิด Webhook ปิดตอบอัตโนมัติ', 'LINE OA Manager'], {
  src: line('07-response-settings'), size: [1500, 1222 * 1500 / 2916], crop: [0, 0, 1500, 590],
  rings: [{ box: [38, 120, 122, 26], tag: 'ตั้งค่าการตอบกลับ', at: [-30, 18] }, { box: [698, 36, 50, 30], tag: 'Webhook ต้องเป็นสีเขียว', at: [76, -44] }, { box: [698, 354, 146, 26], tag: 'เลือก แชทแบบแมนนวล', at: [176, -42] }],
});
const ringed = (shot, tags, crop) => ({ ...shot, crop, rings: shot.boxes.map((box, i) => ({ box, dot: 'left', ...tags[i] })) });
await framed('step-4-paste-token-secret.webp', ['ขั้นที่ 4', 'วาง 2 ค่าแล้วกดบันทึก', 'QueueBooking'], ringed(shots.paste, [{ tag: 'วาง Channel access token', at: [760, -64] }, { tag: 'วาง Channel secret', at: [760, -64] }]));
await framed('step-4-webhook-auto-ok.webp', ['ผลที่ถูกต้อง', 'ระบบตั้ง Webhook ให้ ขึ้น ✓ ครบ', 'QueueBooking'], ringed(shots.webhookOk, [{}]));
await framed('webhook-use-webhook-off.webp', ['ถ้าขึ้น ✕', 'ยังไม่ได้เปิด Use webhook', 'QueueBooking'], ringed(shots.webhookOff, [{}, { tag: 'เปิดสวิตช์แล้วกดปุ่มนี้อีกครั้ง', at: [450, -66] }]));
await framed('step-6-liff-auto-fill.webp', ['ขั้นที่ 6', 'ให้ระบบสร้าง LIFF 2 ตัว', 'QueueBooking'], ringed(shots.liffFill, [{ tag: 'Channel ID ของ LINE Login', at: [620, -60] }, { tag: 'Secret ของ LINE Login', at: [620, -60] }, { tag: 'กดปุ่มนี้', at: [364, -66] }]));
await framed('step-6-liff-auto-done.webp', ['ผลที่ถูกต้อง', 'ได้ LIFF ครบ 2 ตัว', 'QueueBooking'], ringed(shots.liffDone, [{}]));
await framed('step-7-rich-menu.webp', ['ขั้นที่ 7', 'เลือกแบบ Rich Menu แล้วเผยแพร่', 'QueueBooking'], {
  src: await sharp('public/images/product/portal-rich-menu.webp').png().toFile(join(TMP, 'rm.png')).then(() => join(TMP, 'rm.png')), size: [2400, 1500], crop: [440, 110, 1960, 1040],
  rings: [{ box: [505, 345, 1180, 595], tag: 'เลือกประเภทธุรกิจ', at: [40, -34] }, { box: [1765, 915, 590, 245], tag: 'ตัวอย่างเมนูที่ลูกค้าเห็น', at: [-30, -262] }],
});

const D = `.t{position:absolute;left:64px;right:64px;top:44px;font-size:58px;font-weight:700;line-height:1.2}.s{position:absolute;left:64px;right:64px;top:126px;font-size:32px;color:#33463b}
.box{position:absolute;background:#fff;border-radius:26px;padding:28px 34px}.box h2{font-size:38px;line-height:1.25}.box p,.box li{font-size:31px;line-height:1.45;list-style:none}
ul{padding:0}.num{counter-reset:n}.num li{counter-increment:n;margin-bottom:17px}.num li::before{content:counter(n) '. ';font-weight:700}.ok{border:5px solid #0e9f5a}.bad{border:5px solid #c92a2a}.chip{display:block;background:#e6effa;color:#154a8a;font-weight:700;font-size:33px;border-radius:16px;padding:13px 24px;margin-top:16px;line-height:1.25}.chip small{display:block;font-weight:400;font-size:25px}
.g{background:#e2f4ea;color:#0a5c34}svg{position:absolute}.mid{position:absolute;display:grid;place-items:center;text-align:center;background:#0a6b3d;color:#fff;border-radius:30px;font-weight:700}`;
const arrow = (x1, y1, x2, y2) => `<svg style="left:0;top:0" width="1600" height="900"><defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10z" fill="#0a6b3d"/></marker></defs><path d="M${x1} ${y1}L${x2} ${y2}" stroke="#0a6b3d" stroke-width="8" marker-end="url(#a)"/></svg>`;

await render('cover-line-oa-auto-setup.webp', `<div style="position:absolute;inset:0;background:#0a6b3d"></div>
  <div class="fit" style="position:absolute;left:72px;top:64px;right:72px;color:#fff;font-size:86px;font-weight:700;line-height:1.15">เชื่อม LINE OA แบบใหม่<br><span style="color:#ffd35c">คัดลอก 4 ค่า ที่เหลือระบบทำให้</span></div>
  <div class="box fit" style="left:72px;top:326px;width:640px;height:500px"><h2>คุณคัดลอกจาก LINE</h2><span class="chip">Channel access token</span><span class="chip">Channel secret</span><span class="chip">LINE Login Channel ID</span><span class="chip">LINE Login Channel secret</span></div>
  <div class="box fit" style="left:888px;top:326px;width:640px;height:500px"><h2>QueueBooking ตั้งให้เอง</h2><span class="chip g">✓ Webhook URL</span><span class="chip g">✓ ทดสอบ Webhook กับ LINE</span><span class="chip g">✓ LIFF หน้าจองคิว</span><span class="chip g">✓ LIFF หน้าสมาชิก</span></div>
  ${arrow(728, 576, 868, 576).replaceAll('#0a6b3d', '#ffd35c')}`, D);

await render('old-vs-new-line-setup.webp', `<div class="t">งานที่หายไปเมื่อเชื่อมแบบใหม่</div>
  <div class="box fit" style="left:64px;top:160px;width:716px;height:690px"><h2>แบบเดิม ทำเองทั้งหมด</h2><ul class="num" style="margin-top:22px"><li>คัดลอก token และ secret</li><li>วาง Webhook URL ใน LINE</li><li>กด Verify เอง</li><li>สร้าง LIFF หน้าจองคิว</li><li>สร้าง LIFF หน้าสมาชิก</li><li>กรอก Endpoint URL 2 ลิงก์</li><li>เลือก Scope ให้ครบทั้ง 2 ตัว</li><li>คัดลอก LIFF ID 2 ตัวกลับมาใส่</li></ul></div>
  <div class="box ok fit" style="left:820px;top:160px;width:716px;height:690px"><h2 style="color:#0a6b3d">แบบใหม่</h2><ul style="margin-top:18px"><li>คัดลอก token และ secret</li><li>คัดลอก ID และ secret ของ LINE Login</li></ul><span class="chip g">✓ ระบบตั้ง Webhook URL<small>และให้ LINE ยิงทดสอบทันที</small></span><span class="chip g">✓ ระบบสร้าง LIFF 2 ตัว<small>Endpoint และ Scope ครบ บันทึก LIFF ID ให้</small></span><p style="margin-top:20px">ยังต้องเปิดเอง: สวิตช์ <b>Use webhook</b><br>เพราะ LINE ไม่ให้เปิดผ่าน API</p></div>`, D);

await render('step-5-same-provider.webp', `<div class="t">ขั้นที่ 5: LINE Login ต้องอยู่ Provider เดียวกับ OA</div>
  <div class="box ok fit" style="left:64px;top:170px;width:716px;height:680px"><h2 style="color:#0a6b3d">✓ ถูก: Provider เดียวกัน</h2><div style="border:4px dashed #0e9f5a;border-radius:22px;padding:20px 24px;margin-top:20px"><p><b>Provider: ร้านของคุณ</b></p><span class="chip g">Messaging API<small>channel ของ LINE OA ร้าน</small></span><span class="chip g">LINE Login<small>channel ที่สร้างใหม่</small></span></div><p style="margin-top:22px">รหัสลูกค้าตรงกัน<br>การ์ดยืนยันคิวส่งถึงลูกค้า</p></div>
  <div class="box bad fit" style="left:820px;top:170px;width:716px;height:680px"><h2 style="color:#a61e1e">✕ ผิด: คนละ Provider</h2><div style="border:4px dashed #999;border-radius:22px;padding:14px 24px;margin-top:20px"><p><b>Provider A</b></p><span class="chip" style="margin-top:8px">Messaging API</span></div><div style="border:4px dashed #999;border-radius:22px;padding:14px 24px;margin-top:18px"><p><b>Provider B</b></p><span class="chip" style="margin-top:8px">LINE Login</span></div><p style="margin-top:22px">LINE ให้รหัสลูกค้าคนละชุด<br>ระบบส่งข้อความหาลูกค้าไม่ถึง</p></div>`, D);

const phone = (f, x, label) => `<div style="position:absolute;left:${x}px;top:150px;width:350px;height:690px;border:12px solid #14211a;border-radius:44px;overflow:hidden;background:#fff"><img src="${uri(`public/images/product/${f}.webp`, 'image/webp')}" style="width:100%;display:block"></div><div class="fit" style="position:absolute;left:${x + 380}px;top:330px;width:330px">${label}</div>`;
await render('step-8-test-booking.webp', `<div class="t">ขั้นที่ 8: ลองจองเอง 1 คิวจากมือถือ</div>
  ${phone('liff-services', 64, '<p style="font-size:40px;font-weight:700;line-height:1.25">กดเมนูจองคิว</p><p style="font-size:31px;line-height:1.45;margin-top:10px">หน้าจองเปิดในแอป LINE เลือกบริการ วัน เวลา</p>')}
  ${phone('liff-my-queue', 820, '<p style="font-size:40px;font-weight:700;line-height:1.25">เปิดหน้าสมาชิก</p><p style="font-size:31px;line-height:1.45;margin-top:10px">ต้องเห็นคิวที่เพิ่งจอง พร้อมเลขคิวและปุ่มยกเลิก</p>')}`, D);

await browser.close();
