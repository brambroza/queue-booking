/**
 * Builds the pictures of three blog posts (no browser login, no server):
 * `line-oa-message-quota-reply-api-2027`, `course-hour-package-deduct-via-line`
 * and `booking-cancellation-policy-template`.
 * Diagrams are HTML; screens are crops of the sample-data captures kept in
 * docs/guides/images/. Output: public/images/product/{line-quota,hour-package,cancel-policy}/.
 *
 * LINE prices were read from lineforbusiness.com on 2026-12-16. Update the
 * numbers here and in blog-content.ts together when LINE changes them.
 * Usage: node docs/guides/build-blog-guide-images.mjs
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
.cover{background:#0a6b3d}.cover h1{color:#fff;font-size:80px;line-height:1.18}.cover h1 b{color:#ffd35c}.cover .row{flex:none;margin:auto 0}.cover .row .box{min-height:460px}.cover h2{font-size:48px}.cover p,.cover .chip{font-size:42px}.cover .chip small{font-size:32px;line-height:1.35}
table{border-collapse:separate;border-spacing:0;width:100%;background:#fff;border-radius:26px;overflow:hidden;font-size:36px}th{background:#0a6b3d;color:#fff;text-align:left;padding:20px 30px}td{padding:20px 30px;border-top:2px solid #dbe8e0}td:first-child{font-weight:700}
.note{font-size:28px;color:#33463b}.big{font-size:92px;font-weight:700;line-height:1.1;color:#0a6b3d}.shot{border-radius:22px;overflow:hidden;box-shadow:0 12px 40px rgba(10,60,35,.18);background:#f5f7fa;display:block}.center{display:flex;flex-direction:column;justify-content:center;gap:22px}`;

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
  const over = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 1580 || r.bottom > 880 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display === 'block'; }).map((e) => e.textContent.slice(0, 40)));
  if (over.length) console.warn(`overflow in ${file}:`, over);
  const out = join(OUT, file);
  mkdirSync(dirname(out), { recursive: true });
  await sharp(await page.screenshot()).webp({ quality: 86 }).toFile(out);
  console.log('ok', file);
}

/**
 * Crops a capture and returns it as an <img>.
 * @param {string} src File under docs/guides/images.
 * @param {[number, number, number, number]} area left, top, width, height in source pixels.
 * @param {number} width Width in the picture.
 */
async function crop(src, [left, top, width, height], drawWidth) {
  const png = await sharp(`docs/guides/images/${src}`).extract({ left, top, width, height }).png().toBuffer();
  return `<img class="shot" style="width:${drawWidth}px" src="data:image/png;base64,${png.toString('base64')}">`;
}
const chips = (items, cls = '') => items.map(([a, b]) => `<div class="chip ${cls}">${a}${b ? `<small>${b}</small>` : ''}</div>`).join('');
const table = (head, rows) => `<table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;

await render('line-quota/cover-line-oa-message-quota.webp', `<h1>ข้อความ LINE OA<br><b>แบบไหนนับโควตา แบบไหนไม่นับ</b></h1><div class="row"><div class="box"><h2>นับโควตา</h2>${chips([['บรอดแคสต์'], ['เตือนก่อนถึงคิว'], ['เรียกคิว และใบเสร็จ']], 'o')}</div><div class="box"><h2>ไม่นับโควตาแพ็กเกจ</h2>${chips([['แชทที่ร้านพิมพ์ตอบเอง'], ['ข้อความทักทายเพื่อนใหม่'], ['Reply API', 'ฟรี 25,000 ข้อความ/เดือน ตั้งแต่ 1 ก.พ. 2570']])}</div></div>`, 'cover');
await render('line-quota/line-oa-price-table.webp', `<h1>ราคาแพ็กเกจ LINE OA ในไทย</h1>${table(['', 'ฟรี', 'เบสิก', 'โปร'], [['ราคาต่อเดือน', '0 บาท', '1,280 บาท', '1,780 บาท'], ['รวม VAT 7%', '0 บาท', '1,369.60 บาท', '1,904.60 บาท'], ['ข้อความต่อเดือน', '300', '15,000', '35,000'], ['ข้อความส่วนเกิน', 'ซื้อเพิ่มไม่ได้', '0.10 บาท', '0.06 บาท']])}<p>เบสิกที่ส่งเกิน <b>20,000 ข้อความ/เดือน</b> จ่ายแพงกว่าโปร</p><p class="note">ราคาจาก LINE for Business ประเทศไทย ตรวจเมื่อ 16 ธันวาคม 2569</p>`);
await render('line-quota/reply-api-change-february-2570.webp', `<h1>Reply API เปลี่ยนวันที่ 1 กุมภาพันธ์ 2570</h1><div class="row"><div class="box"><h2>ถึง 31 มกราคม 2570</h2><div class="big" style="margin-top:30px">ฟรี</div><p style="margin-top:20px">ระบบที่เชื่อม Messaging API ตอบกลับลูกค้าได้โดยไม่มีค่าใช้จ่าย</p></div><div class="box warn"><h2>ตั้งแต่ 1 กุมภาพันธ์ 2570</h2>${chips([['ฟรี 25,000 ข้อความ/เดือน', 'ไม่สะสม ไม่ยกไปเดือนหน้า'], ['เกินนั้น 5,000 บาท/เดือน', 'แพ็กเกจ Unlimited'], ['ต้องลงทะเบียนผ่าน Agency Partner', 'ย้ายเข้าระบบ AGP ไม่มีค่าย้าย รอ LINE ประกาศรายชื่อ']], 'o')}</div></div><p class="note">ที่มา: ประกาศ LINE for Business ประเทศไทย 30 ตุลาคม 2569</p>`);
await render('line-quota/messages-per-booking.webp', `<h1>หนึ่งคิวใช้โควตากี่ข้อความ</h1>${table(['ข้อความถึงลูกค้า', 'วิธีส่ง', 'ใช้โควตา'], [['การ์ดยืนยันคิว', 'ตอบกลับ', '0'], ['รับสลิปแล้ว', 'ตอบกลับ', '0'], ['เตือนก่อนถึงคิว', 'ส่งเอง', '1'], ['เรียกคิว', 'ส่งเอง', '1'], ['ใบเสร็จหลังตรวจสลิป', 'ส่งเอง', '1']])}<p>เปิดเตือนคิวและเรียกคิว = 2 ข้อความต่อคิว โควตาฟรี 300 ข้อความรับได้ <b>150 คิวต่อเดือน</b></p><p class="note">ตัวอย่างจาก QueueBooking เมื่อลูกค้าจองจากในแอป LINE</p>`);

await render('hour-package/cover-course-hour-package.webp', `<h1>ขายคอร์สเป็นชั่วโมง<br><b>ลูกค้าจองใน LINE ระบบตัดให้เอง</b></h1><div class="row"><div class="box"><h2>ขายครั้งเดียว</h2>${chips([['แพ็กเกจ 10 ชั่วโมง', '4,500 บาท ใช้ได้ 90 วัน']])}</div><div class="box"><h2>จองแต่ละครั้ง</h2>${chips([['ตัดตามเวลาที่จอง', 'จอง 1 ชั่วโมง ตัด 1 ชั่วโมง']])}</div><div class="box"><h2>ลูกค้าเช็คเอง</h2>${chips([['เหลือกี่ชั่วโมง', 'พร้อมวันหมดอายุ ใน LINE']])}</div></div>`, 'cover');
await render('hour-package/convert-sessions-to-hours.webp', `<h1>แปลงคอร์สรายครั้งเป็นชั่วโมง</h1>${table(['คอร์สเดิม', 'เวลาต่อครั้ง', 'ตั้งแพ็กเกจเป็น'], [['พิลาทิส 10 ครั้ง', '60 นาที', '10 ชั่วโมง'], ['นวดไทย 5 ครั้ง', '90 นาที', '7.5 ชั่วโมง'], ['เรียนตัวต่อตัว 8 ครั้ง', '2 ชั่วโมง', '16 ชั่วโมง'], ['เช่าสนาม 20 ครั้ง', '60 นาที', '20 ชั่วโมง']])}<p>สูตร: จำนวนครั้ง × นาทีต่อครั้ง ÷ 60</p>`);
await render('hour-package/pay-booking-with-hours.webp', `<div class="row" style="align-items:center"><div>${await crop('package-booking-guide/pkg-liff-pay.webp', [0, 1845, 780, 970], 630)}</div><div class="center"><h1>จองด้วยแพ็กเกจ</h1><div class="chip">เลือกได้หลายรอบในครั้งเดียว</div><div class="chip">เห็นก่อนกดว่าใช้กี่ชั่วโมง เหลือกี่ชั่วโมง</div><div class="chip">ไม่ต้องโอน ไม่ต้องส่งสลิป</div></div></div>`);
await render('hour-package/remaining-hours-before-after.webp', `<h1>ลูกค้าเห็นชั่วโมงคงเหลือใน LINE</h1><div class="row"><div><h2 style="margin-bottom:18px">ก่อนจอง</h2>${await crop('package-booking-guide/pkg-liff-before.webp', [0, 520, 780, 360], 720)}</div><div><h2 style="margin-bottom:18px">หลังจอง 2 ชั่วโมง</h2>${await crop('package-booking-guide/pkg-liff-after.webp', [0, 0, 780, 360], 720)}</div></div><p>ยอดลดทันทีที่ยืนยันจอง ลูกค้าไม่ต้องทักถามร้าน</p>`);

await render('cancel-policy/cover-cancellation-policy.webp', `<h1>นโยบายยกเลิกคิว<br><b>ตัวอย่างข้อความพร้อมใช้</b></h1><div class="row"><div class="box"><h2>1. ยกเลิกได้ถึงเมื่อไร</h2><p style="margin-top:16px">บอกเป็นชั่วโมงก่อนเวลานัด</p></div><div class="box"><h2>2. ยกเลิกทันได้อะไร</h2><p style="margin-top:16px">เครดิต เลื่อนนัด หรือเงินคืน</p></div><div class="box"><h2>3. ช้าหรือไม่มา</h2><p style="margin-top:16px">บอกผลให้ชัดก่อนลูกค้าจ่าย</p></div></div>`, 'cover');
await render('cancel-policy/cutoff-hours-by-business.webp', `<h1>ควรให้ยกเลิกก่อนกี่ชั่วโมง</h1>${table(['ธุรกิจ', 'จุดเริ่มต้น', 'เพราะ'], [['ตัดผม ทำเล็บ', '2 ถึง 4 ชม.', 'คิวสั้น หาคนแทนได้ในวันเดียว'], ['สนามกีฬา', '4 ถึง 12 ชม.', 'ลูกค้าต้องนัดทีมใหม่'], ['นวด สปา ทำสีผม', '12 ถึง 24 ชม.', 'คิวยาว กันช่างทั้งช่วง'], ['คลินิก', '24 ชม.', 'ต้องเตรียมแพทย์และห้อง'], ['ถ่ายภาพ อีเวนต์', '48 ถึง 72 ชม.', 'จัดทีมและสถานที่ล่วงหน้า']])}<p class="note">เป็นจุดเริ่มต้นที่เราแนะนำ ปรับตามเวลาที่ร้านใช้หาคิวแทนจริง</p>`);
await render('cancel-policy/customer-sees-policy-before-booking.webp', `<div class="row" style="align-items:center"><div>${await crop('cancel-policy-guide/cp-liff-summary.webp', [0, 1930, 780, 730], 690)}</div><div class="center"><h1>ลูกค้าเห็นเงื่อนไขก่อนกดจอง</h1><div class="chip">ระบบคำนวณเป็นเวลาจริง<small>คิว 15:00 ตั้งไว้ 4 ชม. แสดงว่ายกเลิกก่อน 11:00</small></div><div class="chip">แสดงซ้ำบนหน้าจองสำเร็จและการ์ด LINE</div></div></div>`);
await render('cancel-policy/shop-sets-cancellation-cutoff.webp', `<h1>ร้านตั้งครั้งเดียว ใช้กับคิวใหม่ทุกคิว</h1><div>${await crop('cancel-policy-guide/cp-portal-card.png', [0, 0, 1520, 638], 1472)}</div>`);
await browser.close();
