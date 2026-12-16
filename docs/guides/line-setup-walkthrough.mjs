/**
 * Generates the step-by-step LINE OA connection walkthrough in Thai and English:
 *   docs/guides/line-setup-walkthrough-th.html
 *   docs/guides/line-setup-walkthrough-en.html
 *
 * The text follows the real onboarding flow used with shops in December 2026
 * (manual webhook URL in OA Manager, token + secret in the portal, "Use webhook"
 * switch, LINE Login channel → automatic LIFF, rich menu from the portal).
 * All identifiers are placeholders (SHOP-XXXXXX, 20XXXXXXXX): never paste a
 * real shop's key, token or secret into this file.
 *
 * Styles are reused from line-setup-guide.html so the two guides print alike.
 * Build PDFs with docs/guides/build-line-setup-walkthrough.sh.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const baseHtml = readFileSync(join(here, 'line-setup-guide.html'), 'utf8');
const style = baseHtml.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? '';
// Step headers sit inside .head-block here (see step()), so point the base selectors at them.
const styleForBlocks = style.replaceAll('.step>header', '.step .head-block>header');

const PORTAL = 'https://queuebooking.com/portal/line-settings';
const WEBHOOK = 'https://queuebooking.com/api/line/webhook/SHOP-XXXXXX';

/** @typedef {{ src: string, cap: string, cls?: string }} Fig */
/**
 * @typedef {{
 *   n: string, title: string, where: string, url?: string, intro?: string,
 *   acts: string[], figs?: Fig[], table?: { head: string[], rows: string[][] },
 *   get?: [string, string], put?: [string, string], warn?: string[], note?: string
 * }} Step
 */

const content = {
  th: {
    lang: 'th',
    title: 'คู่มือเชื่อมต่อ LINE OA กับ QueueBooking (ฉบับทำตามจริง)',
    brand: 'QueueBooking · ระบบจองคิวผ่าน LINE OA',
    sub: 'ทำตามทีละขั้นตามลำดับที่ทีมงานพาร้านทำจริง ใช้เวลาประมาณ 20–30 นาที ตั้งแต่เปิด Messaging API จนถึงเผยแพร่ Rich Menu',
    chips: ['LINE OA Manager', 'LINE Developers', 'Portal ตั้งค่า LINE', 'LIFF อัตโนมัติ', 'Rich Menu'],
    needTitle: 'สิ่งที่ต้องเตรียม',
    need: ['บัญชี LINE ของเจ้าของร้าน (ใช้ล็อกอินทั้ง OA Manager และ LINE Developers)', 'LINE Official Account (OA) ของร้าน', 'บัญชี QueueBooking สิทธิ์เจ้าของร้าน', 'คอมพิวเตอร์ + เบราว์เซอร์ (ทำบนมือถือได้แต่สลับหน้าจอลำบาก)'],
    mapTitle: 'สิ่งที่จะได้เมื่อทำครบ',
    mapSub: 'ค่าทั้งหมดอยู่ที่ Portal → ตั้งค่า LINE หน้าเดียว ค่าที่บันทึกแล้วจะแสดงแค่ 4 ตัวท้าย',
    map: [
      ['1', 'Channel Access Token', 'ให้ระบบส่งข้อความหาลูกค้าผ่าน OA ของร้าน'],
      ['2', 'Channel Secret', 'ให้ระบบตรวจว่าข้อความที่ LINE ส่งมาเป็นของจริง'],
      ['3', 'Webhook + Use webhook', 'ให้ LINE ส่งข้อความของลูกค้ามาที่ระบบ (ลืมเปิดบ่อยที่สุด)'],
      ['4', 'LIFF 2 ตัว (จองคิว + สมาชิก)', 'ระบบสร้างให้อัตโนมัติจาก LINE Login channel'],
      ['5', 'Rich Menu', 'เมนูด้านล่างแชทที่ลูกค้ากดจองคิว'],
    ],
    foot: ['QueueBooking by GO Along Co., Ltd.', 'queuebooking.com'],
    secA: 'ส่วนที่ 1 เปิด Messaging API และตั้ง Webhook (LINE OA Manager)',
    secB: 'ส่วนที่ 2 นำ Token และ Secret มาใส่ระบบ (LINE Developers + Portal)',
    secC: 'ส่วนที่ 3 สร้าง LIFF อัตโนมัติ และ Rich Menu',
    steps: /** @type {Step[]} */ ([
      {
        n: '1', title: 'เข้า LINE Official Account Manager', where: 'LINE OA Manager', url: 'https://manager.line.biz/',
        acts: ['ล็อกอินด้วยบัญชี LINE ของเจ้าของร้าน แล้วเลือก OA ของร้าน', 'กดปุ่ม <b>ตั้งค่า</b> (Settings) มุมขวาบน', 'เมนูซ้ายเลือก <b>Messaging API</b>'],
        warn: ['ถ้าหน้าขึ้นข้อความภาษาญี่ปุ่น "ファイルの読み込みに失敗しました" ให้รีเฟรชหน้าหรือเปิดลิงก์ใหม่ เป็นหน้า error ของ LINE ไม่ใช่ของระบบ'],
      },
      {
        n: '2', title: 'เปิด Messaging API และตั้งชื่อ Provider', where: 'LINE OA Manager',
        acts: ['กดปุ่มเขียว <b>Enable Messaging API</b>', 'หน้าต่าง Select provider เลือก <b>New provider</b> ตั้งชื่อเป็นชื่อร้านต่อท้ายด้วย Provider เช่น <span class="mono">MyShopProvider</span>', 'หน้าต่าง Privacy Policy / Terms of Use เป็นช่องไม่บังคับ กด <b>OK</b> ผ่านไปได้เลย'],
        figs: [{ src: 'images/line/line-02-messaging-api.png', cap: '<b>OA Manager → ตั้งค่า → Messaging API</b> เปิดแล้วสถานะขึ้น Enabled พร้อม Channel ID, Channel secret และช่อง Webhook URL' }],
        get: ['ได้อะไรกลับมา', 'สถานะ Enabled, Channel ID (10 หลัก), Channel secret และช่อง Webhook URL ว่าง ๆ'],
        warn: ['ร้านที่มี Provider อยู่แล้ว (เคยทำ LINE Login หรือบริการอื่น) เลือก Provider เดิมได้ แต่ขั้นที่ 7 ต้องสร้าง LINE Login channel ใน Provider เดียวกันนี้'],
      },
      {
        n: '3', title: 'วาง Webhook URL ของร้าน', where: 'Portal + LINE OA Manager', url: WEBHOOK,
        acts: ['เปิด Portal → <b>ตั้งค่า LINE</b> คัดลอก Webhook URL ของร้าน (ลงท้ายด้วยรหัสร้าน SHOP-XXXXXX ของร้านคุณเอง)', 'กลับมาที่ OA Manager → Messaging API วางในช่อง <b>Webhook URL</b> แล้วกด <b>Save</b>'],
        figs: [{ src: 'images/line/line-06-webhook.png', cap: '<b>OA Manager → ตั้งค่า → Messaging API</b> ช่อง Webhook URL ต้องขึ้นต้นด้วย https:// แล้วกด Save' }],
        note: 'ทางลัด: ถ้าทำขั้นที่ 5 (บันทึก Token) ก่อน หน้า ตั้งค่า LINE มีปุ่ม "ตั้งค่า Webhook ให้อัตโนมัติ" ระบบจะตั้ง URL ให้เองและทดสอบให้ แต่สวิตช์ Use webhook ในขั้นที่ 6 ยังต้องเปิดเองอยู่ดี',
      },
      {
        n: '4', title: 'ออก Channel Access Token', where: 'LINE Developers Console', url: 'https://developers.line.biz/console/',
        acts: ['ในหน้า Messaging API ของ OA Manager เลื่อนลงล่างสุด กดลิงก์ <b>LINE Developers Console</b>', 'เลือก Provider ของร้าน แล้วคลิกการ์ด channel ของ OA (มีป้าย Messaging API)', 'แท็บ <b>Messaging API</b> เลื่อนลงท้ายสุดถึงหัวข้อ <b>Channel access token (long-lived)</b> กด <b>Issue</b> แล้วกดคัดลอก'],
        figs: [{ src: 'images/line/line-05-access-token.png', cap: '<b>Developers Console → Messaging API</b> กด Issue ครั้งแรก ได้ token ยาวประมาณ 170 ตัวอักษร' }],
        put: ['นำไปใส่ใน Portal', 'ตั้งค่า LINE → ช่อง <b>LINE Channel Access Token</b>'],
        warn: ['กด Issue ซ้ำ = token เดิมใช้ไม่ได้ทันที ต้องเอาตัวใหม่มาวางในระบบด้วย'],
      },
      {
        n: '5', title: 'คัดลอก Channel Secret แล้วบันทึก', where: 'LINE Developers Console + Portal',
        acts: ['แท็บ <b>Basic settings</b> ของ channel เดียวกัน เลื่อนลงถึง <b>Channel secret</b> (32 ตัวอักษร) กดคัดลอก', 'วางใน Portal → ตั้งค่า LINE → ช่อง <b>LINE Channel Secret</b>', 'กด <b>บันทึก</b> ระบบจะทดสอบการเชื่อมต่อและแสดงผลเป็น 3 บรรทัด'],
        figs: [
          { src: 'images/line/line-04-channel-secret.png', cap: '<b>Basic settings</b> Channel secret อยู่ด้านล่างของแท็บนี้' },
          { src: '../../public/images/product/guide/guide-line-settings.webp', cap: '<b>Portal → ตั้งค่า LINE</b> ช่อง Token, Secret และ LIFF ID ค่าที่บันทึกแล้วแสดง 4 ตัวท้าย' },
        ],
        table: { head: ['ผลหลังบันทึก', 'ความหมาย'], rows: [['✓ เชื่อมต่อ OA สำเร็จ', 'Token ใช้ได้ ระบบเห็นชื่อ OA ของร้าน'], ['✕ Channel Secret ไม่ตรง (401)', 'คัดลอก secret จาก channel ผิดตัว ตรวจว่ามาจาก channel ที่มีป้าย Messaging API ไม่ใช่ LINE Login'], ['✕ ยังไม่ได้เปิด Use webhook', 'ไปทำขั้นที่ 6']] },
        warn: ['Token และ Secret คือรหัสผ่านของ OA ส่งให้ทีมงานทางแชทส่วนตัวเท่านั้น ห้ามโพสต์ในกลุ่ม และลบข้อความทิ้งหลังใส่ระบบแล้ว'],
      },
      {
        n: '6', title: 'เปิดสวิตช์ Use webhook (ขั้นที่ร้านลืมบ่อยที่สุด)', where: 'LINE Developers Console + OA Manager',
        intro: 'การวาง URL ในขั้นที่ 3 แค่บอก LINE ว่าจะส่งไปที่ไหน ยังไม่ได้สั่งให้ส่ง ถ้าสวิตช์นี้ปิด บอทจะไม่ตอบ ปุ่มยกเลิกคิวบนการ์ดไม่ทำงาน และระบบต้องใช้โควตาส่งข้อความมากขึ้น',
        acts: ['Developers Console → channel ของ OA → แท็บ <b>Messaging API</b> → หัวข้อ <b>Webhook settings</b>', 'เปิด <b>Use webhook</b> ให้เป็นสีเขียว', 'กด <b>Verify</b> ข้าง Webhook URL ต้องขึ้น <b>Success</b>', 'OA Manager → ตั้งค่า → <b>Response settings</b> ตั้งตามตาราง'],
        table: { head: ['หัวข้อใน Response settings', 'ตั้งเป็น'], rows: [['Chat', 'เปิด'], ['Webhook', 'เปิด'], ['Auto-response messages (ตอบกลับอัตโนมัติ)', 'ปิด'], ['Greeting message (ทักทายเพื่อนใหม่)', 'เปิดได้ ไม่ชนกับระบบ']] },
        figs: [{ src: 'images/line/line-07-response-settings.png', cap: '<b>OA Manager → ตั้งค่า → Response settings</b> เปิด Chat + Webhook ปิดตอบกลับอัตโนมัติ' }],
        get: ['ตรวจว่าเปิดแล้วจริง', 'พิมพ์ "จองคิว" ใส่ OA ของร้าน ถ้าบอทตอบกลับ = webhook ทำงาน; หน้า Portal ตั้งค่า LINE ก็บอกสถานะ Use webhook ให้'],
      },
      {
        n: '7', title: 'สร้าง LINE Login channel', where: 'LINE Developers Console',
        acts: ['กดชื่อ Provider ด้านบน (breadcrumb) กลับมาหน้ารายการ channel', 'คลิกการ์ด <b>Create a new channel</b> แล้วเลือก <b>LINE Login</b>'],
        table: { head: ['ช่อง', 'ใส่ค่า'], rows: [['Region to provide the service', 'Thailand'], ['Company or owner\'s country or region', 'Thailand'], ['Channel name', 'ชื่อร้าน (ลูกค้าเห็นตอนขอสิทธิ์)'], ['Channel description', 'คำอธิบายสั้น ๆ เช่น "จองคิวร้าน…"'], ['App types', 'ติ๊ก Web app (ติ๊ก Mobile app ด้วยก็ได้)'], ['Email address', 'อีเมลร้าน']] },
        acts2: [],
        get: ['กด Create', 'ได้ LINE Login channel ใหม่ สถานะมุมบนเป็น Developing'],
        warn: ['ต้องอยู่ใน <b>Provider เดียวกับ OA</b> เท่านั้น ถ้าคนละ Provider LINE จะให้รหัสลูกค้าคนละชุด ระบบจะส่งข้อความหาลูกค้าไม่ถึง'],
      },
      {
        n: '8', title: 'เปลี่ยนสถานะเป็น Published', where: 'LINE Developers Console',
        acts: ['ในหน้า LINE Login channel ที่เพิ่งสร้าง กดป้าย <b>Developing</b> ด้านบน แล้วยืนยันให้เป็น <b>Published</b>', '(แนะนำ) แท็บ Basic settings → <b>Linked LINE Official Account</b> เลือก OA ของร้าน เพื่อให้ปุ่มเพิ่มเพื่อนใน LIFF ทำงาน'],
        warn: ['ถ้ายังเป็น Developing ลูกค้าทั่วไปเปิดหน้าจองไม่ได้ เปิดได้เฉพาะบัญชีที่เป็น Admin/Tester ของ channel'],
      },
      {
        n: '9', title: 'ให้ระบบสร้าง LIFF อัตโนมัติ', where: 'LINE Developers Console + Portal',
        acts: ['แท็บ Basic settings ของ LINE Login channel คัดลอก <b>Channel ID</b> (10 หลัก เช่น 20XXXXXXXX)', 'Portal → ตั้งค่า LINE → การ์ด <b>สร้าง LIFF อัตโนมัติ (จองคิว + สมาชิก)</b> วางในช่อง <b>LINE Login Channel ID</b>', 'กลับไปเลื่อนลงที่ <b>Channel secret</b> ของ LINE Login channel (ตัวนี้ไม่ใช่ตัวเดียวกับขั้นที่ 5) คัดลอกมาวางช่อง <b>LINE Login Channel Secret</b>', 'กดปุ่มเขียว <b>สร้าง LIFF ให้อัตโนมัติ</b>'],
        get: ['ผลที่ถูกต้อง', 'ขึ้นบรรทัดเขียว "✓ จองคิว: 20XXXXXXXX-xxxxxxxx · สมาชิก: 20XXXXXXXX-xxxxxxxx (สร้างใหม่ 2 ตัว)" และช่อง LIFF ID ทั้งสองในฟอร์มถูกเติมให้เอง'],
        note: 'ระบบสร้าง LIFF 2 ตัวพร้อม endpoint, scope (profile, openid) และ Bot link ให้ครบ ไม่เก็บ Channel Secret ของ LINE Login ไว้ กดซ้ำได้ ถ้ามี LIFF อยู่แล้วระบบจะใช้ของเดิม',
      },
      {
        n: '10', title: 'สร้างและเผยแพร่ Rich Menu', where: 'Portal',
        acts: ['เมนู <b>LINE & การสื่อสาร → สร้าง Rich Menu</b>', 'เลือกประเภทธุรกิจและแบบเมนู ระบบจัดปุ่ม ไอคอน และข้อความภาษาไทยให้', 'กด <b>บันทึก</b> → <b>บันทึกรูปลงระบบ</b> → <b>เผยแพร่ไป LINE</b>'],
        figs: [{ src: '../../public/images/product/portal-rich-menu.webp', cap: '<b>Portal → สร้าง Rich Menu</b> เลือกประเภทธุรกิจ ดูตัวอย่างบนมือถือ แล้วเผยแพร่' }],
        get: ['ผลที่ได้', 'เมนู จองคิว / คิวของฉัน / ติดต่อร้าน ขึ้นด้านล่างแชท OA ของร้านภายในไม่กี่วินาที'],
        warn: ['ร้านที่เคยสร้าง Rich Menu ใน OA Manager ไว้แล้ว: เมนูที่เผยแพร่จากระบบจะแสดงแทนของเดิมอัตโนมัติ ไม่ต้องลบก่อน แต่เมนูจากระบบจะไม่โผล่ในหน้า OA Manager ให้จัดการจาก Portal', 'ต้องมี LIFF ID (ขั้นที่ 9) ก่อน ปุ่มเผยแพร่จึงจะกดได้'],
      },
      {
        n: '11', title: 'ทดสอบด้วยตัวเอง', where: 'LINE + Portal',
        acts: ['เพิ่ม OA ของร้านเป็นเพื่อนด้วยมือถือของตัวเอง', 'พิมพ์ "จองคิว" ในแชท บอทต้องตอบกลับ (พิสูจน์ว่า webhook เปิด)', 'กดเมนู <b>จองคิว</b> เลือกสาขา บริการ วันเวลา แล้วยืนยัน ต้องได้การ์ดยืนยันคิวในแชท', 'เปิด Portal → <b>การจอง</b> เห็นคิวที่เพิ่งจอง ลองกด <b>เรียกคิว</b> มือถือต้องได้ข้อความ "ถึงคิวของคุณแล้ว"'],
        get: ['เสร็จสมบูรณ์', 'แดชบอร์ดขึ้น 5/5 และร้านพร้อมรับคิวจากลูกค้าจริง'],
      },
    ]),
    wrapTitle: 'ตรวจสอบก่อนปิดงาน + ปัญหาที่พบบ่อย',
    checkTitle: 'เช็กลิสต์',
    check: ['Token บันทึกแล้ว ขึ้น ✓ เชื่อมต่อ OA', 'Secret ตรง (ไม่ขึ้น 401)', 'Webhook URL ชี้มาที่ระบบ', 'Use webhook เปิด + Verify Success', 'Response settings ปิดตอบกลับอัตโนมัติ', 'LINE Login channel เป็น Published', 'LIFF ID ครบ 2 ช่อง', 'Rich Menu เผยแพร่แล้ว', 'พิมพ์ "จองคิว" แล้วบอทตอบ', 'จองทดสอบแล้วเห็นใน Portal'],
    problemsTitle: 'อาการ → สาเหตุ → วิธีแก้',
    problems: [
      ['บอทเงียบ พิมพ์อะไรก็ไม่ตอบ', 'Use webhook ยังปิด หรือ Response settings เป็นตอบกลับอัตโนมัติ', 'ทำขั้นที่ 6 ใหม่ แล้วกด Verify'],
      ['ลูกค้าจองได้ แต่ไม่ได้การ์ดยืนยันใน LINE', 'LINE Login channel อยู่คนละ Provider กับ OA', 'สร้าง LINE Login channel ใหม่ใน Provider ของ OA แล้วทำขั้นที่ 9 ซ้ำ'],
      ['Portal ขึ้น Channel Secret ไม่ตรง (401)', 'คัดลอก secret จาก LINE Login channel มาใส่ช่องของ Messaging API', 'ใช้ secret จาก channel ที่มีป้าย Messaging API (ขั้นที่ 5)'],
      ['Portal ขึ้น Token ไม่ถูกต้อง (401)', 'กด Issue ซ้ำแล้ว token เก่าถูกยกเลิก', 'คัดลอก token ล่าสุดมาวางแล้วบันทึกใหม่'],
      ['เปิดลิงก์แล้วขึ้น "กรุณาเปิดหน้านี้ผ่าน LINE"', 'เปิดด้วยเบราว์เซอร์ธรรมดา ไม่ใช่จากในแอป LINE', 'เปิดจาก Rich Menu หรือลิงก์ liff.line.me ในแชทเท่านั้น'],
      ['ลูกค้าทั่วไปเปิดหน้าจองไม่ได้ แต่เจ้าของร้านเปิดได้', 'LINE Login channel ยังเป็น Developing', 'เปลี่ยนเป็น Published (ขั้นที่ 8)'],
    ],
    contactTitle: 'ติดต่อทีมงาน',
    contact: ['LINE OA: @queuebooking', 'เว็บไซต์: queuebooking.com', 'เวลาทำการ จ–ศ 09:00–18:00 (ระบบล่ม 24 ชม.)'],
    placeholderNote: 'ตัวอย่างในคู่มือ (SHOP-XXXXXX, 20XXXXXXXX, MyShopProvider) เป็นค่าสมมติ ใช้ค่าของร้านคุณเองจากหน้า ตั้งค่า LINE',
    labels: { get: 'ได้อะไรกลับมา', put: 'นำไปใส่ใน Portal' },
  },
  en: {
    lang: 'en',
    title: 'Connecting your LINE OA to QueueBooking (hands-on walkthrough)',
    brand: 'QueueBooking · Queue booking through LINE OA',
    sub: 'The exact order our team walks shops through: about 20–30 minutes from enabling the Messaging API to publishing the rich menu',
    chips: ['LINE OA Manager', 'LINE Developers', 'Portal LINE settings', 'Automatic LIFF', 'Rich Menu'],
    needTitle: 'What you need',
    need: ['The shop owner\'s LINE account (signs in to both OA Manager and LINE Developers)', 'The shop\'s LINE Official Account (OA)', 'A QueueBooking account with the shop owner role', 'A computer with a browser (a phone works, but switching screens is awkward)'],
    mapTitle: 'What you will have at the end',
    mapSub: 'Everything lives on one page: Portal → LINE settings. Saved values show only their last 4 characters',
    map: [
      ['1', 'Channel Access Token', 'Lets the system send messages to customers through your OA'],
      ['2', 'Channel Secret', 'Lets the system verify that incoming messages really come from LINE'],
      ['3', 'Webhook + Use webhook', 'Tells LINE to deliver customer messages to the system (the step most often forgotten)'],
      ['4', 'Two LIFF apps (booking + member)', 'Created automatically from a LINE Login channel'],
      ['5', 'Rich Menu', 'The menu under the chat that customers tap to book'],
    ],
    foot: ['QueueBooking by GO Along Co., Ltd.', 'queuebooking.com'],
    secA: 'Part 1 Enable the Messaging API and set the webhook (LINE OA Manager)',
    secB: 'Part 2 Put the token and secret into the system (LINE Developers + Portal)',
    secC: 'Part 3 Automatic LIFF and the rich menu',
    steps: /** @type {Step[]} */ ([
      {
        n: '1', title: 'Open LINE Official Account Manager', where: 'LINE OA Manager', url: 'https://manager.line.biz/',
        acts: ['Sign in with the shop owner\'s LINE account and pick the shop\'s OA', 'Click <b>Settings</b> in the top-right corner', 'In the left menu choose <b>Messaging API</b>'],
        warn: ['If the page shows a Japanese message "ファイルの読み込みに失敗しました", reload or open the link again. It is a LINE error page, not the system'],
      },
      {
        n: '2', title: 'Enable the Messaging API and name the provider', where: 'LINE OA Manager',
        acts: ['Click the green <b>Enable Messaging API</b> button', 'In "Select provider" choose <b>New provider</b> and name it after the shop, e.g. <span class="mono">MyShopProvider</span>', 'The Privacy Policy / Terms of Use fields are optional: click <b>OK</b> to continue'],
        figs: [{ src: 'images/line/line-02-messaging-api.png', cap: '<b>OA Manager → Settings → Messaging API</b> Once enabled the status reads Enabled, with Channel ID, Channel secret and an empty Webhook URL field' }],
        get: ['What you get', 'Status Enabled, a 10-digit Channel ID, a Channel secret and an empty Webhook URL field'],
        warn: ['A shop that already has a provider (LINE Login or another service) may pick it, but the LINE Login channel in step 7 must be created inside that same provider'],
      },
      {
        n: '3', title: 'Paste the shop\'s Webhook URL', where: 'Portal + LINE OA Manager', url: WEBHOOK,
        acts: ['Open Portal → <b>LINE settings</b> and copy the shop\'s Webhook URL (it ends with your own shop key SHOP-XXXXXX)', 'Back in OA Manager → Messaging API, paste it into <b>Webhook URL</b> and click <b>Save</b>'],
        figs: [{ src: 'images/line/line-06-webhook.png', cap: '<b>OA Manager → Settings → Messaging API</b> The Webhook URL must start with https://, then Save' }],
        note: 'Shortcut: once the token is saved (step 5), the LINE settings page offers "Set up webhook automatically", which sets the URL and runs LINE\'s test for you. The Use webhook switch in step 6 still has to be turned on by hand',
      },
      {
        n: '4', title: 'Issue a Channel Access Token', where: 'LINE Developers Console', url: 'https://developers.line.biz/console/',
        acts: ['At the bottom of the Messaging API page in OA Manager click the <b>LINE Developers Console</b> link', 'Pick the shop\'s provider, then click the OA\'s channel card (labelled Messaging API)', 'On the <b>Messaging API</b> tab scroll to the very bottom, <b>Channel access token (long-lived)</b>, click <b>Issue</b> and copy it'],
        figs: [{ src: 'images/line/line-05-access-token.png', cap: '<b>Developers Console → Messaging API</b> The first Issue produces a token of about 170 characters' }],
        put: ['Put it in the Portal', 'LINE settings → <b>LINE Channel Access Token</b>'],
        warn: ['Clicking Issue again invalidates the old token at once: paste the new one into the system too'],
      },
      {
        n: '5', title: 'Copy the Channel Secret and save', where: 'LINE Developers Console + Portal',
        acts: ['On the same channel open the <b>Basic settings</b> tab, scroll to <b>Channel secret</b> (32 characters) and copy it', 'Paste it into Portal → LINE settings → <b>LINE Channel Secret</b>', 'Click <b>Save</b>. The system tests the connection and shows three result lines'],
        figs: [
          { src: 'images/line/line-04-channel-secret.png', cap: '<b>Basic settings</b> The Channel secret sits near the bottom of this tab' },
          { src: '../../public/images/product/guide/guide-line-settings.webp', cap: '<b>Portal → LINE settings</b> Token, Secret and both LIFF ID fields; saved values show their last 4 characters' },
        ],
        table: { head: ['Result after saving', 'Meaning'], rows: [['✓ OA connected', 'The token works; the system sees the OA\'s name'], ['✕ Channel Secret does not match (401)', 'The secret came from the wrong channel. Use the one labelled Messaging API, not LINE Login'], ['✕ Use webhook is off', 'Go to step 6']] },
        warn: ['The token and secret are the OA\'s passwords. Send them to our team in a private chat only, never in a group, and delete the message once they are saved'],
      },
      {
        n: '6', title: 'Turn on Use webhook (the step shops forget most)', where: 'LINE Developers Console + OA Manager',
        intro: 'Step 3 only told LINE where to deliver; it did not tell LINE to deliver. With this switch off the bot stays silent, the cancel button on booking cards does nothing, and the system has to spend more of your message quota',
        acts: ['Developers Console → the OA\'s channel → <b>Messaging API</b> tab → <b>Webhook settings</b>', 'Switch <b>Use webhook</b> on (green)', 'Click <b>Verify</b> next to the Webhook URL: it must say <b>Success</b>', 'OA Manager → Settings → <b>Response settings</b>: set as in the table'],
        table: { head: ['Response settings item', 'Set to'], rows: [['Chat', 'On'], ['Webhook', 'On'], ['Auto-response messages', 'Off'], ['Greeting message', 'May stay on; it does not conflict with the system']] },
        figs: [{ src: 'images/line/line-07-response-settings.png', cap: '<b>OA Manager → Settings → Response settings</b> Chat + Webhook on, auto-response off' }],
        get: ['Check that it really is on', 'Type "จองคิว" (book) to the shop\'s OA. A bot reply proves the webhook works; the Portal LINE settings page also reports the Use webhook state'],
      },
      {
        n: '7', title: 'Create a LINE Login channel', where: 'LINE Developers Console',
        acts: ['Click the provider name in the breadcrumb at the top to return to the channel list', 'Click the <b>Create a new channel</b> card and choose <b>LINE Login</b>'],
        table: { head: ['Field', 'Value'], rows: [['Region to provide the service', 'Thailand'], ['Company or owner\'s country or region', 'Thailand'], ['Channel name', 'The shop\'s name (customers see it on the consent screen)'], ['Channel description', 'A short line such as "Queue booking for …"'], ['App types', 'Tick Web app (Mobile app may be ticked too)'], ['Email address', 'The shop\'s email']] },
        get: ['Click Create', 'A new LINE Login channel appears with the status Developing at the top'],
        warn: ['It must be inside the <b>same provider as the OA</b>. In another provider LINE issues different user IDs and the system cannot reach your customers'],
      },
      {
        n: '8', title: 'Switch the status to Published', where: 'LINE Developers Console',
        acts: ['On the new LINE Login channel click the <b>Developing</b> badge at the top and confirm <b>Published</b>', '(Recommended) Basic settings → <b>Linked LINE Official Account</b>: pick the shop\'s OA so the add-friend prompt in LIFF works'],
        warn: ['While it stays Developing only the channel\'s admins and testers can open the booking page; ordinary customers cannot'],
      },
      {
        n: '9', title: 'Let the system create the LIFF apps', where: 'LINE Developers Console + Portal',
        acts: ['On the LINE Login channel\'s Basic settings tab copy the <b>Channel ID</b> (10 digits, e.g. 20XXXXXXXX)', 'Portal → LINE settings → card <b>Create LIFF automatically (booking + member)</b>: paste it into <b>LINE Login Channel ID</b>', 'Back on Basic settings scroll to the LINE Login channel\'s <b>Channel secret</b> (not the one from step 5) and paste it into <b>LINE Login Channel Secret</b>', 'Click the green <b>Create LIFF automatically</b> button'],
        get: ['Correct result', 'A green line "✓ Booking: 20XXXXXXXX-xxxxxxxx · Member: 20XXXXXXXX-xxxxxxxx (2 created)" and both LIFF ID fields in the form filled in by themselves'],
        note: 'The system creates both LIFF apps with their endpoints, scopes (profile, openid) and Bot link. The LINE Login secret is not stored. The button is safe to press again: existing LIFF apps are reused',
      },
      {
        n: '10', title: 'Build and publish the rich menu', where: 'Portal',
        acts: ['Menu <b>LINE & messaging → Rich Menu builder</b>', 'Pick the business type and layout; the system lays out buttons, icons and Thai labels', 'Click <b>Save</b> → <b>Save image</b> → <b>Publish to LINE</b>'],
        figs: [{ src: '../../public/images/product/portal-rich-menu.webp', cap: '<b>Portal → Rich Menu builder</b> Pick a business type, preview on a phone, publish' }],
        get: ['Result', 'Book / My queue / Contact buttons appear under the OA chat within seconds'],
        warn: ['If the shop already made a rich menu in OA Manager, the one published from the system replaces it automatically; nothing needs deleting first. Menus published by the system do not appear in OA Manager, so manage them from the Portal', 'The LIFF IDs from step 9 must exist before the Publish button is enabled'],
      },
      {
        n: '11', title: 'Test it yourself', where: 'LINE + Portal',
        acts: ['Add the shop\'s OA as a friend on your own phone', 'Type "จองคิว" in the chat: the bot must answer (proves the webhook is on)', 'Tap <b>Book</b> in the rich menu, choose branch, service, date and time, confirm: a confirmation card must arrive in the chat', 'Open Portal → <b>Bookings</b>, find the queue and tap <b>Call</b>: the phone must receive "it is your turn"'],
        get: ['Done', 'The dashboard shows 5/5 and the shop is ready for real customers'],
      },
    ]),
    wrapTitle: 'Final checks + common problems',
    checkTitle: 'Checklist',
    check: ['Token saved, shows ✓ OA connected', 'Secret matches (no 401)', 'Webhook URL points at the system', 'Use webhook on + Verify Success', 'Response settings: auto-response off', 'LINE Login channel is Published', 'Both LIFF ID fields filled', 'Rich menu published', 'Typing "จองคิว" gets a bot reply', 'A test booking shows in the Portal'],
    problemsTitle: 'Symptom → cause → fix',
    problems: [
      ['The bot is silent, nothing gets a reply', 'Use webhook is off, or Response settings use auto-response', 'Redo step 6 and click Verify'],
      ['Customers can book but get no confirmation card in LINE', 'The LINE Login channel sits in a different provider from the OA', 'Create a new LINE Login channel inside the OA\'s provider and repeat step 9'],
      ['Portal says Channel Secret does not match (401)', 'The LINE Login channel\'s secret was pasted into the Messaging API field', 'Use the secret of the channel labelled Messaging API (step 5)'],
      ['Portal says the token is invalid (401)', 'Issue was clicked again, which cancelled the old token', 'Copy the newest token, paste and save again'],
      ['The link opens with "Please open this page through LINE"', 'It was opened in an ordinary browser, not inside the LINE app', 'Open it from the rich menu or a liff.line.me link in the chat only'],
      ['Customers cannot open the booking page but the owner can', 'The LINE Login channel is still Developing', 'Switch it to Published (step 8)'],
    ],
    contactTitle: 'Contact the team',
    contact: ['LINE OA: @queuebooking', 'Website: queuebooking.com', 'Mon–Fri 09:00–18:00 ICT (outages 24 h)'],
    placeholderNote: 'Values in this guide (SHOP-XXXXXX, 20XXXXXXXX, MyShopProvider) are placeholders. Use your own shop\'s values from the LINE settings page',
    labels: { get: 'What you get', put: 'Put it in the Portal' },
  },
};

const esc = (s) => s;
const list = (items) => `<ol class="acts">${items.map((a) => `<li>${a}</li>`).join('')}</ol>`;
const fig = (f) => `<figure class="fig ${f.cls ?? ''}"><img data-fig src="${f.src}" alt=""><figcaption>${f.cap}</figcaption></figure>`;
const figs = (fs) => (fs.length === 2 ? `<div class="figrow">${fs.map(fig).join('')}</div>` : fs.map(fig).join(''));
const table = (t) => `<table class="t"><tr>${t.head.map((h) => `<th>${h}</th>`).join('')}</tr>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;

/** @param {Step} s */
function step(s) {
  // Header, URL, intro and the action list print as one block so a step
  // heading can never be left alone at the bottom of a page.
  const head = [
    s.url ? `<div><span class="url">${s.url}</span></div>` : '',
    s.intro ? `<p>${s.intro}</p>` : '',
    list(s.acts),
  ].join('\n');
  const parts = [];
  if (s.table) parts.push(table(s.table));
  if (s.figs?.length) parts.push(figs(s.figs));
  if (s.get) parts.push(`<div class="get"><b>${s.get[0]}</b>${s.get[1]}</div>`);
  if (s.put) parts.push(`<div class="put"><b>${s.put[0]}</b>${s.put[1]}</div>`);
  for (const w of s.warn ?? []) parts.push(`<div class="warn">${w}</div>`);
  if (s.note) parts.push(`<p><b>Note:</b> ${s.note}</p>`);
  return `<article class="step"><div class="head-block"><header><span class="n">${s.n}</span><h2>${s.title}</h2><span class="where">${s.where}</span></header><div class="body">${head}</div></div><div class="body">${parts.join('\n')}</div></article>`;
}

function render(c) {
  const sections = [
    [c.secA, c.steps.slice(0, 3)],
    [c.secB, c.steps.slice(3, 6)],
    [c.secC, c.steps.slice(6)],
  ];
  return `<!doctype html>
<html lang="${c.lang}">
<head>
<meta charset="utf-8">
<title>${esc(c.title)}</title>
${styleForBlocks}
<style>
.problems td:nth-child(2){color:var(--muted)}
.ph-note{font-size:9pt;color:var(--muted);margin-top:6px}
.head-block{break-inside:avoid}
.head-block .body{padding-bottom:0}
/* The cover carries more text than line-setup-guide.html: let it size to its content and keep it under one A4 page. */
.cover{height:auto;min-height:0;gap:16px}
.cover h1{font-size:24pt;margin-top:22px;max-width:460px}
.cover .top{padding:26px 30px 28px}
.cover .sub{font-size:11.5pt}
.need li{font-size:10pt;padding:7px 11px}
.map table{font-size:10pt}
.map td{padding:5px 8px}
</style>
</head>
<body>
<section class="page cover">
  <div>
    <div class="top">
      <div class="brand">${c.brand}</div>
      <h1>${c.title}</h1>
      <p class="sub">${c.sub}</p>
      <div class="chips">${c.chips.map((x) => `<span>${x}</span>`).join('')}</div>
    </div>
    <div class="need" style="margin-top:22px">
      <h2>${c.needTitle}</h2>
      <ol>${c.need.map((x, i) => `<li><b>${i + 1}</b>${x}</li>`).join('')}</ol>
    </div>
  </div>
  <div class="map">
    <h2>${c.mapTitle}</h2>
    <p class="s">${c.mapSub}</p>
    <table>${c.map.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table>
    <p class="ph-note">${c.placeholderNote}</p>
  </div>
  <div class="foot"><span>${c.foot[0]}</span><span>${c.foot[1]}</span></div>
</section>
${sections.map(([title, steps]) => `<section class="page"><h2 class="sec-title">${title}</h2>${steps.map(step).join('\n')}</section>`).join('\n')}
<section class="page">
  <h2 class="sec-title">${c.wrapTitle}</h2>
  <div class="card"><h3>${c.checkTitle}</h3><ul class="check">${c.check.map((x) => `<li>${x}</li>`).join('')}</ul></div>
  <div class="card bad" style="margin-top:12px"><h3>${c.problemsTitle}</h3>
    <table class="t problems">${c.problems.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table>
  </div>
  <div class="contact"><h2>${c.contactTitle}</h2><div>${c.contact.map((x) => `<p>${x}</p>`).join('')}</div></div>
</section>
<script>
// A screenshot that is not on disk becomes a labelled placeholder instead of a broken image.
document.querySelectorAll('img[data-fig]').forEach((img) => {
  img.addEventListener('error', () => {
    const ph = document.createElement('div');
    ph.className = 'ph';
    ph.innerHTML = '${c.lang === 'th' ? 'รอภาพ' : 'screenshot pending'}<code>' + img.getAttribute('src') + '</code>';
    img.replaceWith(ph);
  });
});
</script>
</body>
</html>
`;
}

for (const c of Object.values(content)) {
  const out = join(here, `line-setup-walkthrough-${c.lang}.html`);
  writeFileSync(out, render(c));
  console.log('wrote', out);
}
