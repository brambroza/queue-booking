/**
 * Builds the pictures of three blog posts (no browser login, no server):
 * `order-food-via-line-emenu`, `football-field-booking-via-line`
 * and `how-to-check-fake-transfer-slip`.
 * Diagrams are HTML; screens are crops of sample-data captures already in the
 * repo (public/images/product/{fnb-options,fnb-order-guide,payment-guide,football}).
 * The football captures come from `npm run screenshots -- fb-liff-services
 * fb-liff-price-bands fb-liff-two-rounds`; run that first when the LIFF changes.
 * Output: public/images/product/{food-order,football,fake-slip}/.
 *
 * Usage: node docs/guides/build-blog-images-dec25.mjs
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const OUT = 'public/images/product';
const font = (w, f) => `@font-face{font-family:K;font-weight:${w};src:url(data:font/ttf;base64,${readFileSync(`public/fonts/${f}`).toString('base64')})}`;
const CSS = `${font(400, 'Kanit-Regular.ttf')}${font(700, 'Kanit-Bold.ttf')}
*{box-sizing:border-box;margin:0}body{width:1600px;height:900px;background:#eaf5ee;font-family:K;color:#14211a;padding:56px 64px;display:flex;flex-direction:column;gap:30px;overflow:hidden;font-size:34px;line-height:1.4}
h1{font-size:58px;line-height:1.22}h2{font-size:40px;line-height:1.3}.row{display:flex;gap:32px;flex:1;min-height:0}.row>*{flex:1;min-width:0}
.box{background:#fff;border-radius:26px;padding:30px 36px;border:5px solid #fff}.ok{border-color:#0e9f5a}.warn{border-color:#e8590c}
.chip{background:#e2f4ea;color:#0a5c34;border-radius:16px;padding:12px 22px;margin-top:14px;font-weight:700}.chip.o{background:#fdebdf;color:#8a3200}.chip small{display:block;font-weight:400;font-size:27px}
.cover{background:#0a6b3d}.cover h1{color:#fff;font-size:80px;line-height:1.18}.cover h1 b{color:#ffd35c}.cover .row{flex:none;margin:auto 0}.cover .row .box{min-height:400px}.cover h2{font-size:46px}.cover p,.cover .chip{font-size:38px}.cover .chip small{font-size:30px;line-height:1.35}
table{border-collapse:separate;border-spacing:0;width:100%;background:#fff;border-radius:26px;overflow:hidden;font-size:34px}th{background:#0a6b3d;color:#fff;text-align:left;padding:18px 28px}td{padding:18px 28px;border-top:2px solid #dbe8e0}td:first-child{font-weight:700}
.note{font-size:28px;color:#33463b}.big{font-size:92px;font-weight:700;line-height:1.1;color:#0a6b3d}.shot{border-radius:22px;overflow:hidden;box-shadow:0 12px 40px rgba(10,60,35,.18);background:#f5f7fa;display:block}.center{display:flex;flex-direction:column;justify-content:center;gap:22px}
.phones{display:flex;gap:40px;justify-content:center;align-items:flex-start}.phones figure{display:flex;flex-direction:column;align-items:center;gap:14px}.phones figcaption{font-size:30px;font-weight:700;color:#0a5c34}
.num{display:inline-block;width:56px;height:56px;border-radius:50%;background:#0a6b3d;color:#fff;text-align:center;line-height:56px;font-weight:700;margin-right:16px;font-size:34px}.step{background:#fff;border-radius:22px;padding:16px 26px;display:flex;align-items:center}.step small{color:#33463b;font-size:27px;margin-left:14px}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

/**
 * Renders one 1600x900 picture and warns when something runs out of the frame.
 * @param {string} file Output path under public/images/product.
 * @param {string} body Page body.
 * @param {string} [cls] Body class.
 */
async function render(file, body, cls = '') {
  await page.setContent(`<!doctype html><html lang="th"><meta charset="utf-8"><style>${CSS}</style><body class="${cls}">${body}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 1580 || r.bottom > 880 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display === 'block'; }).map((e) => e.tagName + ' ' + e.textContent.slice(0, 40)));
  if (over.length) console.warn(`overflow in ${file}:`, over);
  const out = join(OUT, file);
  mkdirSync(dirname(out), { recursive: true });
  await sharp(await page.screenshot()).webp({ quality: 86 }).toFile(out);
  console.log('ok', file);
}

/**
 * Crops a capture and returns it as an <img>.
 * @param {string} src File under public/images/product.
 * @param {[number, number, number, number]} area left, top, width, height in source pixels.
 * @param {number} drawWidth Width in the picture.
 */
async function crop(src, [left, top, width, height], drawWidth) {
  const png = await sharp(join(OUT, src)).extract({ left, top, width, height }).png().toBuffer();
  return `<img class="shot" style="width:${drawWidth}px" src="data:image/png;base64,${png.toString('base64')}">`;
}

/**
 * A row of phone screens with a label under each.
 * @param {Array<[string, [number, number, number, number], string]>} items file, crop area, label.
 * @param {number} drawWidth Width of each screen.
 */
async function phones(items, drawWidth) {
  const figures = [];
  for (const [src, area, label] of items) figures.push(`<figure>${await crop(src, area, drawWidth)}<figcaption>${label}</figcaption></figure>`);
  return `<div class="phones">${figures.join('')}</div>`;
}
const chips = (items, cls = '') => items.map(([a, b]) => `<div class="chip ${cls}">${a}${b ? `<small>${b}</small>` : ''}</div>`).join('');
const table = (head, rows) => `<table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const steps = (items) => items.map(([a, b], i) => `<div class="step"><span class="num">${i + 1}</span><b>${a}</b>${b ? `<small>${b}</small>` : ''}</div>`).join('');

// ── Food ordering ────────────────────────────────────────────────────────────
await render('food-order/cover-order-food-via-line.webp', `<h1>สั่งอาหารผ่าน LINE<br><b>ไม่ต้องโหลดแอป ไม่ต้องรอพนักงาน</b></h1><div class="row"><div class="box"><h2>ดูเมนู</h2>${chips([['เมนูพร้อมรูปและราคา', 'เปิดจาก LINE OA ของร้าน']])}</div><div class="box"><h2>สั่งเอง</h2>${chips([['สั่งล่วงหน้า หรือสั่งที่โต๊ะ', 'ออเดอร์ผูกกับคิวที่จอง']])}</div><div class="box"><h2>จบที่โต๊ะ</h2>${chips([['เรียกพนักงาน เช็คบิล', 'ร้านเห็นบนกระดานออเดอร์']])}</div></div>`, 'cover');
await render('food-order/emenu-photo-menu-in-line.webp', `<h1>เมนูอาหารในหน้าจอ LINE ของลูกค้า</h1>${await phones([['fnb-options/fo-on-liff-photo-menu.webp', [0, 0, 780, 1420], 'เมนูแบบรูปภาพ'], ['fnb-options/fo-on-liff-photo-detail.webp', [0, 0, 780, 1420], 'แตะดูรายละเอียด'], ['fnb-options/fo-on-liff-pickup.webp', [0, 0, 780, 1420], 'เมนูแบบรายการ']], 348)}`);
await render('food-order/preorder-and-pay-food-bill.webp', `<div class="row" style="align-items:center"><div style="flex:none">${await crop('fnb-options/fo-on-liff-pay-qr.webp', [0, 0, 780, 1480], 400)}</div><div class="center"><h1>สั่งล่วงหน้า แล้วจ่ายค่าอาหารใน LINE</h1><div class="chip">ลูกค้าสั่งหลังจองโต๊ะได้เลย<small>ร้านเริ่มทำก่อนเวลานัดตามนาทีที่ตั้ง</small></div><div class="chip">สแกน QR PromptPay ของร้าน แล้วส่งสลิป<small>พนักงานตรวจและกดยืนยันบนกระดานออเดอร์</small></div><div class="chip o">ทุกตัวเลือกปิดไว้เป็นค่าเริ่มต้น<small>ร้านเปิดเฉพาะที่ต้องการ</small></div></div></div>`);
await render('food-order/staff-order-board.webp', `<h1>กระดานออเดอร์ฝั่งร้าน</h1><div>${await crop('fnb-order-guide/fnbo-portal-orders.webp', [0, 0, 2320, 1000], 1472)}</div><p class="note">หน้าจอจริงพร้อมข้อมูลตัวอย่าง ชื่อจุดบริการขึ้นตามที่ร้านตั้ง เช่น โต๊ะ ห้อง หรือเบย์</p>`);

// ── Football field ───────────────────────────────────────────────────────────
await render('football/cover-football-field-booking.webp', `<h1>ระบบจองสนามฟุตบอลผ่าน LINE<br><b>ราคาตามช่วงเวลา จ่ายก่อนได้คิว</b></h1><div class="row"><div class="box"><h2>เห็นสนามว่าง</h2>${chips([['เลือกสนามและรอบเอง', 'ไม่ต้องทักถามแอดมิน']])}</div><div class="box"><h2>ราคาแยกช่วง</h2>${chips([['กลางวัน 800 เย็น 1,200', 'ตัวอย่างที่ร้านตั้งเอง']])}</div><div class="box"><h2>กันจองทิ้ง</h2>${chips([['ไม่จ่ายตามเวลา คิวหลุด', 'รอบว่างกลับมาให้ทีมอื่น']])}</div></div>`, 'cover');
await render('football/pick-field-in-line.webp', `<div class="row" style="align-items:center"><div style="flex:none">${await crop('football/fb-liff-services.webp', [0, 740, 780, 1090], 520)}</div><div class="center"><h1>ลูกค้าเลือกสนามเองใน LINE</h1><div class="chip">แยกสนาม 7 คน และฟุตซอล 5 คน<small>ใส่โซนและรูปสนามได้</small></div><div class="chip">สนามที่เคยจองขึ้นก่อน<small>หัวหน้าทีมจองซ้ำได้ในไม่กี่แตะ</small></div><div class="chip">ตั้งให้ต้องเลือกสนามก่อนจองได้<small>กันคิวที่ไม่มีสนามและไม่มีราคา</small></div></div></div>`);
await render('football/price-by-time-and-consecutive-discount.webp', `<div class="row" style="align-items:center"><div style="flex:none">${await crop('football/fb-liff-two-rounds.webp', [0, 1570, 780, 700], 600)}</div><div class="center"><h1>ราคาตามช่วงเวลา และส่วนลดชั่วโมงต่อเนื่อง</h1>${table(['รอบ', 'ราคา'], [['17:00', '1,200 บาท'], ['18:00 (ต่อเนื่อง)', '1,200 − 100 = 1,100 บาท'], ['รวม 2 ชั่วโมง', '2,300 บาท']])}<p class="note">ระบบคิดให้ตอนลูกค้าเลือกรอบ ตัวเลขเป็นตัวอย่าง</p></div></div>`);
await render('football/peak-offpeak-price-example.webp', `<h1>ตัวอย่างตั้งราคาสนามตามช่วงเวลา</h1>${table(['ช่วงเวลา', 'วัน', 'ราคาต่อชั่วโมง', 'เหตุผล'], [['09:00 ถึง 17:00', 'จันทร์ถึงศุกร์', '800 บาท', 'สนามว่างมาก ดึงทีมกลางวัน'], ['17:00 ถึง 00:00', 'จันทร์ถึงศุกร์', '1,200 บาท', 'ช่วงหลังเลิกงาน คนแย่งกันจอง'], ['09:00 ถึง 00:00', 'เสาร์และอาทิตย์', '1,200 บาท', 'เต็มเกือบทั้งวัน'], ['ชั่วโมงที่ 2 เป็นต้นไป', 'ทุกวัน', 'ลด 100 บาท', 'ชวนให้จองยาวขึ้น']])}<p class="note">ตัวเลขเป็นตัวอย่างสำหรับอธิบายวิธีตั้ง ร้านกำหนดเองได้ทั้งช่วงเวลา วัน และราคา</p>`);

// ── Fake slip ────────────────────────────────────────────────────────────────
await render('fake-slip/cover-how-to-check-fake-slip.webp', `<h1>วิธีเช็คสลิปปลอม<br><b>5 ขั้นที่ร้านค้าทำได้ทันที</b></h1><div style="display:flex;flex-direction:column;gap:16px;margin:auto 0;font-size:38px">${steps([['เช็คยอดเข้าในแอปธนาคารของร้าน', 'ชัวร์ที่สุด'], ['สแกน QR บนสลิปด้วยแอปธนาคาร', ''], ['เทียบชื่อผู้รับ ยอด วันและเวลา', ''], ['ดูว่าสลิปนี้เคยถูกใช้แล้วหรือยัง', ''], ['ให้ระบบตรวจกับธนาคารอัตโนมัติ', 'เมื่อสลิปเยอะ']])}</div>`, 'cover');
await render('fake-slip/fake-slip-warning-signs.webp', `<h1>สัญญาณที่ควรสงสัยว่าเป็นสลิปปลอม</h1>${table(['จุดที่ดู', 'สลิปจริง', 'ควรสงสัย'], [['QR บนสลิป', 'สแกนแล้วขึ้นรายการเดียวกัน', 'สแกนไม่ติด หรือข้อมูลไม่ตรง'], ['ชื่อผู้รับ', 'ตรงกับบัญชีร้าน', 'สะกดต่าง หรือเป็นบัญชีอื่น'], ['ยอดเงิน', 'ตรงกับยอดที่ต้องจ่าย', 'ขาด เกิน หรือฟอนต์ตัวเลขต่างจากส่วนอื่น'], ['วันและเวลา', 'หลังเวลาที่สั่งหรือจอง', 'ก่อนเวลาจอง หรือเก่าหลายวัน'], ['เงินในบัญชี', 'มียอดเข้าจริง', 'ไม่มีรายการเข้า']])}<p class="note">สลิปที่ผ่านทุกข้อบนภาพยังปลอมได้ ยอดเข้าในบัญชีคือหลักฐานสุดท้ายเสมอ</p>`);
await render('fake-slip/slip-auto-check-result.webp', `<div class="row" style="align-items:center"><div style="flex:none">${await crop('payment-guide/pay-portal-slip-review.webp', [0, 0, 1024, 1010], 720)}</div><div class="center"><h1>ผลตรวจสลิปอัตโนมัติ 4 แบบ</h1><div class="chip">ธนาคารยืนยันแล้ว<small>รายการจริง ยอดตรง เข้าบัญชีร้าน</small></div><div class="chip">QR ถูกต้อง · ยังไม่ยืนยันยอด<small>ต้องเช็คยอดเข้าก่อนอนุมัติ</small></div><div class="chip o">น่าสงสัย<small>QR ผิดรูปแบบ สลิปซ้ำ หรือธนาคารไม่ตรง</small></div><div class="chip o">อ่าน QR ไม่ได้<small>รูปไม่ชัด หรือไม่มี QR</small></div></div></div>`);
await render('fake-slip/slip-inbox-for-staff.webp', `<h1>สลิปทุกใบรวมอยู่หน้าเดียว พร้อมผลตรวจ</h1><div>${await crop('payment-guide/pay-portal-slip-inbox.webp', [0, 0, 2320, 570], 1472)}</div><div class="row" style="flex:none"><div class="chip" style="margin:0">สลิปซ้ำกับที่เคยอนุมัติ ระบบกันไว้</div><div class="chip" style="margin:0">ไม่มีการปฏิเสธอัตโนมัติ คนตัดสินใจเสมอ</div></div>`);
await browser.close();
