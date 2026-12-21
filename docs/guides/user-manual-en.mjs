/**
 * English user manuals for QueueBooking, issued by GoAlong Co., Ltd.:
 *   docs/guides/user-manual-admin-en.html     shop owners, managers and staff
 *   docs/guides/user-manual-customer-en.html  customers who book through LINE
 *
 * The product screens are mostly Thai, so every control is written as
 * [[English|ไทย]]: the English meaning followed by the exact on-screen Thai label.
 * Labels are copied from the source code; when a label changes in the UI, change it here.
 * Build PDFs with docs/guides/build-user-manual-en.sh.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const IMG = '../../public/images/product';
const CP = 'images/cancel-policy-guide';
const VERSION = 'Version 1.0 · December 2026';

/** Turns [[English|ไทย]] into a bold English label followed by the Thai on-screen text. */
const t = (s) => s.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '<b>$1</b> <span class="th">$2</span>');

/** Numbered actions. */
const steps = (...items) => `<ol class="acts">${items.map((x) => `<li>${t(x)}</li>`).join('')}</ol>`;
/** Plain paragraph. */
const p = (s) => `<p>${t(s)}</p>`;
/** Bulleted facts. */
const list = (...items) => `<ul>${items.map((x) => `<li>${t(x)}</li>`).join('')}</ul>`;
/** Neutral note. */
const note = (s) => `<div class="note">${t(s)}</div>`;
/** Something that can go wrong. */
const warn = (s) => `<div class="warn"><b>Important.</b> ${t(s)}</div>`;
/** Table with a header row. */
const table = (head, rows, cls = '') =>
  `<table class="t ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${t(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
/** Wide (portal) screenshot; `h` caps the visible height in mm, `up` hides that many mm at the top. */
const shot = (src, cap, h = 95, up = 0) =>
  `<figure class="fig"><div class="crop" style="max-height:${h}mm"><img src="${src}" alt="" style="margin-top:-${up}mm"></div><figcaption>${t(cap)}</figcaption></figure>`;
/** A row of phone screenshots: [src, caption, object-position]. */
const phones = (...figs) =>
  `<div class="phones">${figs
    .map(([src, cap, pos = 'top']) => `<figure class="fig"><img src="${src}" alt="" style="object-position:${pos}"><figcaption>${t(cap)}</figcaption></figure>`)
    .join('')}</div>`;
/** Sub-section kept together with its first block. */
const sub = (title, ...body) => `<div class="sub-sec"><h3>${t(title)}</h3>${body.join('')}</div>`;

const contact = `<div class="contact"><h2>Contact GoAlong support</h2>
<table><tr><td>LINE</td><td>@queuebooking</td><td>Phone</td><td>+66 85-608-3298</td></tr>
<tr><td>Email</td><td>info@goalong.co.th</td><td>Website</td><td>queuebooking.com</td></tr>
<tr><td>Hours</td><td colspan="3">Monday to Friday, 09:00–18:00 (Bangkok time). Report system outages 24 hours a day.</td></tr></table></div>`;

const admin = {
  file: 'user-manual-admin-en.html',
  title: 'Admin User Manual',
  sub: 'For shop owners, branch managers and staff who run bookings in the QueueBooking portal',
  intro: p('QueueBooking lets customers book through your LINE Official Account (OA) while you manage every booking from a web portal. This manual covers first-time setup, daily queue work, payments and reports.'),
  chapters: [
    ['Before you start', [
      sub('Reading the labels in this manual',
        p('Many portal screens are in Thai. Each button or field is written with its English meaning first and the Thai text you will see on screen after it, for example [[Save|บันทึก]].'),
        p('To see the dashboard, bookings, reports and most of the menu in English, click the flag icon at the top right and choose <b>English</b>. Setup pages such as services, working hours and payment settings stay in Thai.')),
      sub('Signing in', steps(
        'Open <b>queuebooking.com/login</b> in Chrome, Safari or Edge, on a computer or a phone.',
        'Enter your email and password, then click [[Sign in|เข้าสู่ระบบ]].',
        'If you cannot remember the password, click [[Forgot password?|ลืมรหัสผ่าน?]] and follow the link sent to your email.')),
      sub('New shops', p('Register at <b>queuebooking.com/register</b> with your company name, shop name, owner name, mobile number and email. Confirm your email address, then sign in. Choosing a business type creates starter services for you.')),
      sub('Who can do what', table(['Task', 'Shop owner', 'Branch manager', 'Staff'], [
        ['View, create, move, call and cancel bookings', 'Yes', 'Yes', 'Yes'],
        ['Approve or reject payment slips', 'Yes', 'Yes', 'View'],
        ['Add or edit customers', 'Yes', 'Yes', 'Yes'],
        ['Restore a cancelled booking', 'Yes', 'Yes', 'No'],
        ['Services, resources, working hours, holidays', 'Yes', 'Add and edit', 'View'],
        ['Reports and sales of hour packages', 'Yes', 'Yes', 'No'],
        ['Add branches', 'Yes', 'No', 'No'],
        ['LINE connection, rich menu, payment settings', 'Yes', 'No', 'No'],
      ], 'roles'), p('A branch manager or staff member assigned to a branch sees only that branch.')),
      sub('Finding your way around', table(['Menu group', 'What is inside'], [
        ['[[Overview|ภาพรวม]]', 'Dashboard, bookings, calendar, queue board, queue display'],
        ['[[Shop|จัดการร้าน]]', 'Branches, services, resources, food menu and orders, working hours, holidays, staff, customers, hour packages'],
        ['[[LINE and messages|LINE & การสื่อสาร]]', 'LINE settings, rich menu builder, chat inbox, notifications'],
        ['[[Reports and settings|รายงาน & ตั้งค่า]]', 'Reports, shop settings, payment settings, payment verification'],
      ]), shot(`${IMG}/portal-dashboard.webp`, 'The dashboard: menu on the left, language and notifications at the top right, today’s figures in the middle.', 92)),
    ]],
    ['Set up your shop', [
      p('Work through these steps in order. A checklist on the dashboard shows how far you have got. Customers cannot book until you have at least one branch, one service and working hours.'),
      sub('Step 1. Branch', steps(
        'Open [[Branches|สาขา]] and click [[Add branch|เพิ่มสาขา]].',
        'Enter the branch name, address, phone, opening time and closing time. Keep [[Active|เปิดใช้งาน]] ticked.',
        'Optional: set how far ahead customers may book with [[Can book ahead|จองล่วงหน้าได้]], or limit bookings to fixed dates with [[Open from date|เปิดจองตั้งแต่วันที่]] and [[Open until date|เปิดจองถึงวันที่]].',
        'Save.')),
      sub('Step 2. Services', steps(
        'Open [[Services|บริการ]] and click [[Add service|เพิ่มบริการ]].',
        'Enter the name, duration and price, and choose the booking type from the table below.',
        'Set [[Bookings per round|จำนวนคิวต่อรอบ]]: how many customers can book this service at the same start time.',
        'Optional: add a cover photo. Customers see it when they choose a service.',
        'Save.'),
        table(['Booking type', 'Use it when'], [
          ['[[Fixed time|จองตามเวลาที่แน่นอน]]', 'Each booking has a set length, such as a haircut'],
          ['[[Flexible time|เวลายืดหยุ่น]]', 'The length varies between a minimum and a maximum'],
          ['[[Capacity per round|รับจำนวนต่อรอบ]]', 'Several customers share a round, such as a class or buffet'],
          ['[[Approval required|ต้องยืนยันก่อน]]', 'You want to accept each request yourself before it is confirmed'],
        ]),
        shot(`${IMG}/guide/guide-services.webp`, 'Services page: shop-wide switches at the top, the service list below.', 80)),
      sub('Shop-wide booking switches', p('Three switches at the top of the Services page apply to every service:'), list(
        '[[Show duration on the booking page|แสดงระยะเวลาบริการในหน้าจอง LIFF]]',
        '[[One booking per customer per day|ลูกค้าจองได้วันละ 1 คิว]]. Staff can still add more from the portal.',
        '[[Customers may pick several time slots / extend time|ลูกค้าเลือกได้หลายช่องเวลา / ต่อเวลา]]. Up to 4 slots per order; each slot becomes its own queue.')),
      sub('Step 3. Working hours', steps(
        'Open [[Working hours|เวลาทำการ]] and click [[Add working day|เพิ่มวันทำงาน]].',
        'Choose the branch and tick the days. Shortcuts are available for every day, weekdays and weekends.',
        'Enter opening time, closing time and break time. For midnight closing, enter 00:00.',
        'Set [[Minutes per slot|ช่วงเวลาต่อสล็อต (นาที)]], for example 30 for rounds at 09:00, 09:30, 10:00.',
        'Save.'),
        warn('A day with no working hours counts as closed. If customers see no available dates, check this page first.')),
      sub('Step 4. Holidays', p('To close on a single day, open [[Holidays|วันหยุด]], click [[Add holiday|เพิ่มวันหยุด]], choose the date and the branch (or all branches) and save. Bookings already made for that day are not cancelled; move or cancel them yourself.')),
      sub('Step 5. Tables, rooms, courts or providers (optional)', steps(
        'Open [[Resources|ทรัพยากร]] and click [[Add|เพิ่ม]]. Use [[Quick add|เพิ่มด่วน]] to create a numbered set, such as tables 1 to 10.',
        'Choose the type, branch, name and capacity. If you set a price here above 0, it replaces the service price.',
        'Under [[Serves only|ให้บริการเฉพาะ]], tick the services this resource is for. Leave it empty for all services.',
        'Add up to 5 photos to help customers recognise the place.'),
        p('The system never books the same resource twice for overlapping times. To stop customers choosing “no preference”, turn on [[Customers must choose a resource|ลูกค้าต้องเลือกสนาม / ห้อง / ผู้ให้บริการ]].')),
      sub('Step 6. Staff accounts', steps(
        'Open [[Staff|พนักงาน]] and click [[Add staff|เพิ่มพนักงาน]].',
        'Choose to invite by email, enter the email and display name, and select the role.',
        'Assign at least one branch. Without a branch the person sees no bookings.',
        'Save. The invited person sets a password from the link in the email.'),
        p('When someone leaves, delete the account or mark it inactive. Access ends immediately and existing bookings stay.')),
    ]],
    ['Connect LINE', [
      p('You need a LINE Official Account and the shop owner’s LINE login. Allow about 20 to 30 minutes. The separate guide <b>Connecting your LINE OA to QueueBooking</b> shows every screen; this is the short version.'),
      steps(
        'In LINE Official Account Manager, open Settings → Messaging API and enable it.',
        'In LINE Developers Console, open the Messaging API channel. Copy the <b>Channel access token</b> and the <b>Channel secret</b>.',
        'In the portal, open [[LINE settings|ตั้งค่า LINE]], paste both values and click [[Save|บันทึก]]. The system sets the webhook address for you and tests the connection.',
        'In LINE Developers Console, turn on <b>Use webhook</b>. In OA Manager → Response settings, turn Webhook on and auto-response messages off.',
        'Create a <b>LINE Login</b> channel under the <b>same provider</b> as your OA, and change its status to <b>Published</b>.',
        'Back in LINE settings, paste the LINE Login Channel ID and secret and click [[Create LIFF automatically|สร้าง LIFF ให้อัตโนมัติ]]. LIFF is the booking page that opens inside LINE.'),
      warn('The token and secrets work like passwords. Do not post them in group chats. If the LINE Login channel is under a different provider, your messages will not reach customers.'),
      sub('Publish the rich menu', p('The rich menu is the set of buttons under your LINE chat.'), steps(
        'Open [[Rich menu builder|สร้าง Rich Menu]] and choose your business type. Adjust the layout, icons, text and colours.',
        'Click [[Save settings|บันทึกการตั้งค่า]].',
        'Click [[Save image to system|บันทึกรูปลงระบบ]].',
        'Click [[Publish to LINE|เผยแพร่ไป LINE]] and confirm. Customers see the menu within seconds.'),
        shot(`${IMG}/portal-rich-menu.webp`, 'Rich menu builder with a phone preview on the right.', 88),
        note('A menu published from the portal does not appear in LINE OA Manager. Edit or remove it in the portal.')),
      sub('Automatic messages', p('All of these are on the LINE settings page.'), table(['Setting', 'What it does'], [
        ['[[Auto Reply|เปิด Auto Reply]]', 'Answers customers who type requests such as “จองคิว” (book) or “เช็คคิว” (check my queue)'],
        ['[[Remind customers before their queue|แจ้งเตือนลูกค้าล่วงหน้าก่อนถึงคิว]]', 'Sends one LINE reminder 15 minutes to 1 day before the booking. Off until you turn it on'],
        ['[[Thank you and review request|ขอบคุณ + ขอรีวิว หลังใช้บริการ]]', 'Sends a message after you mark a queue completed, with a link to your review page if you add one'],
        ['[[Shop owner’s LINE|LINE เจ้าของร้าน (รับแจ้งเตือน)]]', 'Sends important alerts, such as a nearly full booking quota, to the owner’s own LINE'],
      ])),
      sub('LINE message quota', p('LINE limits how many messages an OA may send each month. Calling a queue, reminders and receipts count towards the limit. Replies to a customer’s message do not. The card [[LINE message quota|โควตาข้อความ LINE ของร้าน]] on the LINE settings page shows how many you have used. If the quota runs out, customers can still book and pay, but they stop receiving calls and reminders in chat.')),
      sub('Test before you open', steps(
        'Add your OA as a friend on your own phone.',
        'Book through the rich menu. A confirmation card should arrive in the chat.',
        'Find the booking in the portal and click [[Call|เรียกคิว]]. Your phone should receive the call message.')),
    ]],
    ['Daily queue work', [
      sub('Booking statuses', table(['Status', 'Meaning', 'What you do next'], [
        ['[[Pending approval|รออนุมัติ]]', 'Waiting for your approval or for the customer’s payment', 'Approve, or check the slip'],
        ['[[Confirmed|ยืนยันแล้ว]]', 'The time is held for the customer', 'Wait for arrival, or call'],
        ['[[Checked in|เช็คอินแล้ว]]', 'The customer tapped “I have arrived” in LINE', 'Call when ready'],
        ['[[Waiting|รอเรียก]]', 'You marked the customer as waiting', 'Call when ready'],
        ['[[Called|กำลังเรียก]]', 'The customer has been told in LINE to come', 'Start service, or call again'],
        ['[[Serving|กำลังให้บริการ]]', 'Service in progress', 'Complete'],
        ['[[Completed|เสร็จสิ้น]]', 'Finished', 'Nothing'],
        ['[[Cancelled|ยกเลิก]] / [[No-show|ไม่มา]]', 'Will not be served', 'Restore if cancelled by mistake'],
      ])),
      sub('Work from the bookings list', steps(
        'Open [[Bookings|จัดการคิว]]. Today’s bookings are shown first.',
        'When a customer arrives or it is their turn, click [[Call|เรียกคิว]]. LINE tells them their queue number and where to go.',
        'If they do not come, click [[Call again|เรียกซ้ำ]] or mark [[No-show|ไม่มา]].',
        'Click [[Start service|เริ่มบริการ]] when you begin and [[Complete|เสร็จสิ้น]] when you finish.'),
        shot(`${IMG}/portal-bookings.webp`, 'Lower part of the bookings list. The icons on the right call, move, edit or cancel a queue.', 70, 63),
        note('A booking without a linked LINE account gets no messages. Call that customer yourself.')),
      sub('Queue board', p('The [[Queue board|บอร์ดคิว]] shows the same bookings as columns by status, which suits a tablet at the counter. Cancelled and no-show queues are left out.'),
        shot(`${IMG}/portal-queue-board.webp`, 'Queue board for one day.', 78)),
      sub('Add a walk-in or phone booking', steps(
        'On the bookings page, click [[New booking|เพิ่มคิวใหม่]].',
        'Choose the branch and service, and enter the customer’s name and phone. If you select their LINE user, they receive the confirmation in LINE.',
        'Choose the date, start time and, if needed, the resource.',
        'Click [[Create booking|ยืนยันสร้างคิว]] and tell the customer the queue number.'),
        p('If the round is full, the system asks before letting you book over the limit.')),
      sub('Move a booking', steps(
        'Click [[Move queue|โยกย้ายคิว]] on the booking.',
        'Choose the new date, time or provider and click [[Move|ย้ายคิว]].'),
        p('The customer gets a LINE message with an [[Acknowledge|รับทราบ]] button. The booking stays confirmed even if they do not tap it; the list shows whether they have.')),
      sub('Approve a request', p('For services that need approval, click [[Approve|อนุมัติ]]. The customer is told in LINE. To refuse, cancel the booking.'),
        warn('Approving a queue does not approve its payment. If a slip is waiting, also check it on the payment verification page.')),
      sub('Cancel or restore', p('Choose [[Cancel booking|ยกเลิกการจอง]] and confirm. The customer is told in LINE. If the cancellation policy is on and they have already paid, the system asks whether to give the value back.'),
        p('To undo a cancellation, choose [[Restore queue|กู้คิวกลับ]]. This works for owners and managers, until the booking day has passed and only while the time is still free.')),
      sub('Extend time', p('For a booking on a court, room or other resource, open its details and use [[Extend time|ต่อเวลา]]. The system checks that the next period is free. Collect the extra payment at the counter; it is not charged online.')),
      sub('Calendar', p('[[Calendar|ปฏิทิน]] shows bookings by month, or by resource for one day. Click a date to see its bookings.')),
    ]],
    ['Payments', [
      p('Online payment is optional. Without it, customers book first and pay at the shop. Only the shop owner can change payment settings.'),
      sub('Turn on PromptPay transfer with slip', steps(
        'Open [[Payment settings|ตั้งค่าการชำระเงิน]] and tick [[Bank transfer with slip|โอนเงิน + แนบสลิป]].',
        'Enter your PromptPay ID (mobile number or 13-digit tax ID) and the receiver name customers will see.',
        'Set [[Time allowed to pay, in minutes|ให้เวลาชำระ (นาที)]]. The default is 1,440 minutes (24 hours).',
        'Save, then scan the sample QR with a banking app to check the receiver name.'),
        p('The page also offers automatic confirmation through Omise: PromptPay QR and mobile banking. These need an Omise account and have a fee per transaction.')),
      sub('What happens when a customer books', list(
        'The booking is held as pending until it is paid.',
        'With slip transfer, it is confirmed when an owner or manager approves the slip, or automatically if you have turned on automatic slip approval. With Omise, it is confirmed automatically.',
        'If nothing is paid in time, the system cancels the booking and frees the slot.')),
      sub('Check a slip', steps(
        'Open [[Payment verification|ตรวจสอบการชำระเงิน]]. New slips are under [[Waiting|รอตรวจสอบ]].',
        'Click [[Check|ตรวจสอบ]]. Compare the amount, receiver and transfer time with the booking.',
        'Click [[Approve|อนุมัติ]]. The queue is confirmed and the customer receives a receipt in LINE.',
        'If the slip is wrong, enter a reason and click [[Reject|ปฏิเสธ]]. The customer sees the reason and can upload another slip.'),
        shot(`${IMG}/payment-guide/pay-portal-slip-inbox.webp`, 'Slips waiting to be checked.', 37),
        table(['Automatic check result', 'Meaning'], [
          ['[[Confirmed by bank|ธนาคารยืนยันแล้ว]]', 'The bank record matches the amount and receiver'],
          ['[[QR valid, amount not confirmed|QR ถูกต้อง · ยังไม่ยืนยันยอด]]', 'The slip has a valid QR code, but you must check the money yourself'],
          ['[[Suspicious|น่าสงสัย]]', 'Duplicate or inconsistent slip. Check your bank account before approving'],
          ['[[QR not readable|อ่าน QR ไม่ได้]]', 'The picture is unclear or has no QR code'],
        ]),
        warn('Unless the result says the bank has confirmed it, look for the money in your bank account before you approve.')),
      sub('Cancellation policy and customer credit', steps(
        'On the payment settings page, find [[Cancellation policy|นโยบายยกเลิกคิว]] and turn it on.',
        'Choose how many hours before the booking a customer must cancel.'),
        table(['When the customer cancels', 'Paid with money', 'Paid with an hour package'], [
          ['In time', 'Store credit for the value of the queue, not cash', 'Hours go back to the package'],
          ['Too late', 'Nothing is returned', 'Nothing is returned'],
        ]),
        p('The policy applies only to bookings made after you turn it on. Customers see it on the booking page. To view or adjust a customer’s credit, open [[Customers|ลูกค้า]] and click the wallet icon.'),
        shot(`${CP}/cp-portal-card.png`, 'Cancellation policy set to 4 hours.', 62)),
    ]],
    ['Customers, packages and food orders', [
      sub('Customers', p('[[Customers|ลูกค้า]] lists everyone who has booked. Search by name, nickname, phone or note. [[Memo name|ชื่อจำ]] is a private name your team gives a customer so you can find them again. Customers never see it. The nickname is different: it is used to call the queue and can appear on the display screen.')),
      sub('Chat inbox', p('[[Chat inbox|กล่องแชท]] shows LINE messages from customers. Choose a chat, type and click [[Send|ส่ง]]. You can attach pictures, video or PDF files. Your replies go out through the shop’s OA.')),
      sub('Hour packages', p('Sell hours in advance and deduct them when the customer books. This needs the Professional plan or higher.'), steps(
        'Open [[Hour packages|แพ็กเกจชั่วโมง]] and click [[Add package|เพิ่มแพ็กเกจ]]. Set the hours, price and number of days it is valid.',
        'To sell at the counter, click [[Sell package at shop|ขายแพ็กเกจที่ร้าน]], choose the customer, record how they paid and save. The package works immediately.',
        'For packages bought in LINE, open the item under [[Waiting for slip check|รอตรวจสลิป]], check the slip and approve it.'),
        note('A customer without a linked LINE account cannot see or use a package in LINE. The sale window warns you when this is the case.')),
      sub('Food and drink orders', p('Customers who have checked in can order from LINE. This needs the Professional plan or higher.'), steps(
        'Add items on the [[Food menu|เมนูอาหาร]] page and turn ordering on.',
        'Watch [[Food orders|ออเดอร์อาหาร]]. Click [[Accept order|รับออเดอร์]], then [[Served|เสิร์ฟแล้ว]].',
        'The same page shows requests to call staff and to bring the bill. Click [[Acknowledge|รับทราบ]] so the customer knows you are coming.'),
        shot(`${IMG}/fnb-order-guide/fnbo-portal-orders.webp`, 'Food orders, with the newest ones waiting to be accepted.', 56)),
    ]],
    ['Queue display and reports', [
      sub('Queue display on a TV', steps(
        'Open [[Queue display|จอคิว]] and choose a template, colour theme and screen orientation.',
        'Choose how customer names appear: hidden, masked or full.',
        'Save, then copy the TV link or scan its QR code with the TV or tablet. Open it full screen.'),
        p('The screen refreshes by itself when you call a queue.'),
        shot(`${IMG}/signage-tv.webp`, 'A queue display: the queue being called on the left, the next ones on the right.', 72)),
      sub('Reports', steps(
        'Open [[Reports|รายงาน]] and choose a period: today, tomorrow, the next 7 days, past periods or your own dates (up to 92 days).',
        'Click <b>Export CSV</b> for a spreadsheet, or [[Save PDF|บันทึก PDF]] to print or keep a copy.'),
        p('Today and tomorrow give you a printable queue list. Past periods show totals, cancellations, popular services and results by staff or resource.'),
        shot(`${IMG}/portal-reports.webp`, 'Report for the last 7 days.', 60)),
    ]],
    ['Daily checklist and troubleshooting', [
      sub('Daily checklist', table(['When', 'What to do'], [
        ['Before opening', 'Check today’s bookings and approve waiting requests. Turn on the queue display.'],
        ['During the day', 'Check new slips. Call, start and complete queues as they happen. Answer the chat inbox.'],
        ['Before closing', 'Mark remaining queues completed or no-show. Look at tomorrow’s bookings.'],
      ])),
      sub('Common problems', table(['Problem', 'Likely cause', 'What to do'], [
        ['Customers see no dates or times', 'No working hours, a holiday, or a booking date limit on the branch', 'Check working hours, holidays and the branch form'],
        ['The LINE bot does not reply', '<b>Use webhook</b> is off, or Auto Reply is off', 'Turn both on, then click [[Test connection|ทดสอบการเชื่อมต่อ]] in LINE settings'],
        ['Customers book but get no LINE messages', 'LINE message quota used up, or LINE Login is under another provider', 'Check the quota card and the provider'],
        ['The booking page says to open it through LINE', 'The link was opened in a normal browser', 'Open it from the rich menu in the LINE app'],
        ['Only the owner can open the booking page', 'The LINE Login channel is still “Developing”', 'Change it to Published in LINE Developers Console'],
        ['A customer paid but the queue was cancelled', 'Payment came after the deadline', 'Confirm the money, then restore the queue, or refund the customer'],
        ['A new staff member sees no bookings', 'No branch assigned', 'Edit the staff record and assign a branch'],
        ['New bookings are refused', 'The monthly booking quota of your plan is full', 'Contact GoAlong to upgrade'],
        ['A card says the feature is not ready', 'The feature is not yet switched on for your system', 'Contact GoAlong support'],
      ], 'three')),
      contact,
    ]],
  ],
};

const R = `${IMG}/restaurant-flow`;
const PAY = `${IMG}/payment-guide`;
const customer = {
  file: 'user-manual-customer-en.html',
  title: 'Customer User Manual',
  sub: 'How to book, pay, check in and manage your queue in LINE',
  intro: p('You can book with any shop that uses QueueBooking from inside the LINE app. There is nothing else to install. The screens are in Thai, so this manual gives the English meaning of each button followed by the Thai text you will see, for example [[Confirm booking|ยืนยันจองคิว]].'),
  chapters: [
    ['Book a queue', [
      sub('Step 1. Open the booking page', steps(
        'Add the shop’s LINE Official Account as a friend, using its QR code or link.',
        'Open the chat and tap the booking button in the menu at the bottom. It may say [[Book|จองคิว]], [[Book a table|จองโต๊ะ]] or something similar.',
        'The first time, LINE asks for permission to share your profile. Tap <b>Allow</b>.'),
        warn('Open the page from the LINE app. It does not work from a link opened in a normal browser.')),
      sub('Step 2. Enter your details and choose a service', steps(
        'Enter your [[Name|ชื่อผู้จอง]] and 10-digit [[Phone number|เบอร์โทร]]. The shop will remember them next time.',
        'A [[Nickname|ชื่อเล่น]] is optional. The shop may use it to call you and show it on the queue screen.',
        'Choose a service. If the shop offers a choice of table, room, court or provider, pick one, or choose [[No preference|ไม่ระบุ]] if it is available.',
        'Tap [[Next: choose a time|ถัดไป: เลือกคิว]].')),
      sub('Step 3. Choose a date and time', steps(
        'Tap a date. The calendar shows only days you can book.',
        'Tap a time. Grey times marked [[Full|เต็ม]] are taken, and times with a dashed border have passed.',
        'Check the summary and price, then tap [[Confirm booking|ยืนยันจองคิว]].'),
        p('Some shops let you pick up to 4 times in one order. You get one queue number for each time.')),
      phones(
        [`${R}/rf-liff-service.webp`, 'Your details and the service'],
        [`${R}/rf-liff-time.webp`, 'Date and time', 'bottom'],
        [`${R}/rf-liff-success.webp`, 'Booked, with your queue number']),
      sub('Step 4. Keep your queue number', p('Your [[Queue number|เลขคิว]], such as A012, appears on the screen, and the shop’s LINE chat sends you a confirmation card. Read the heading: it tells you whether you still have something to do.'),
        table(['Heading', 'Meaning'], [
          ['[[Booking successful|จองคิวสำเร็จ]]', 'Your booking is confirmed'],
          ['[[Waiting for payment|รอชำระเงิน]]', 'Pay before the time limit or the booking is cancelled'],
          ['[[Waiting for the shop to confirm|รอร้านยืนยัน]]', 'The shop will reply in LINE'],
        ])),
    ]],
    ['Pay online', [
      p('Some shops ask you to pay when you book. Others take payment at the shop, so you may not see this step. The methods on offer depend on the shop.'),
      sub('Transfer and upload a slip', steps(
        'Scan the PromptPay QR code with your banking app, or save the picture and open it in the app.',
        'Check the receiver name and the amount, then pay.',
        'Return to the page and upload a picture of the slip.',
        'Wait for the shop to check it. The result is sent to you in LINE.'),
        p('If you closed the page, open [[My queue|คิวของฉัน]] and tap [[Pay / upload slip|ชำระเงิน / อัปโหลดสลิป]].'),
        warn('The page shows how much time you have left. If you do not pay and send the slip in time, the booking is cancelled automatically.')),
      phones(
        [`${PAY}/pay-liff-awaiting-payment.webp`, 'Amount, time left and QR code', 'center 20%'],
        [`${PAY}/pay-liff-my-queue-unpaid.webp`, 'Return to payment from My queue'],
        [`${PAY}/pay-liff-slip-review.webp`, 'Slip sent, shop is checking it']),
      sub('Automatic QR or banking app', p('With [[Automatic QR payment|สแกน QR ชำระอัตโนมัติ]] or [[Pay with banking app|จ่ายผ่านแอปธนาคาร]], the system confirms your payment without a slip. Check the amount, approve it in your banking app, then return to LINE.')),
      sub('If your slip is rejected', p('The page shows the reason. Tap [[Upload a new slip|อัปโหลดสลิปใหม่]] and send a clear picture of the correct slip. If you have paid and the booking was still cancelled, contact the shop and keep your slip.')),
      sub('Hour packages and credit', list(
        '<b>Hour package.</b> If you have bought hours from the shop, choose the package under [[Pay with package|ชำระด้วยแพ็กเกจ]]. The page shows the hours used and the hours left.',
        '<b>Credit.</b> Credit from an earlier cancellation appears as [[Your credit|เครดิตของคุณ]] and can pay for all or part of a new booking at the same shop. It cannot be exchanged for cash.')),
    ]],
    ['On the day', [
      steps(
        'Arrive about 10 minutes early. If the shop uses reminders, LINE sends you one before your time.',
        'When you arrive, open [[My queue|คิวของฉัน]] and tap [[I have arrived|ฉันมาถึงแล้ว]]. The button works only on the day of your booking.',
        'Wait nearby. When it is your turn, LINE sends [[It is your turn|ถึงคิวของคุณแล้ว]] with the place to go. Your number may also appear on the shop’s screen.'),
      phones(
        [`${R}/rf-liff-my-queue.webp`, 'Tap “I have arrived”', 'bottom'],
        [`${R}/rf-liff-checked-in.webp`, 'Checked in', 'bottom'],
        [`${R}/rf-line-called.webp`, 'The message when you are called', 'top; object-fit:contain']),
      sub('Order food and drinks', p('Some shops take orders through LINE after you check in.'), steps(
        'On your queue, tap [[Order food / drinks|สั่งอาหาร / เครื่องดื่ม]].',
        'Tap + to add items, then tap the green button at the bottom to send the order.',
        'Use [[Call staff|เรียกพนักงาน]] or [[Ask for the bill|เช็คบิล]] when you need them.'),
        p('The bill on the page is an estimate. Staff confirm the final amount.')),
    ]],
    ['Check, change or cancel', [
      sub('Check your queue', p('Tap the queue or member button in the shop’s menu, or type <b>เช็คคิว</b> (check my queue) in the chat if the shop uses automatic replies. [[My queue|คิวของฉัน]] lists current bookings and your history.')),
      sub('If the shop changes your booking', p('LINE sends you the new details. Check them and tap [[Acknowledge|รับทราบ]]. If the new time does not suit you, contact the shop or cancel.')),
      sub('Change the date or time', p('You cannot edit a booking yourself. Ask the shop to move it, or cancel and book again. Check the cancellation terms first if you have paid.')),
      sub('Cancel', steps(
        'Open [[My queue|คิวของฉัน]] and tap [[Cancel queue|ยกเลิกคิว]], then confirm.',
        'Or tap [[Cancel queue|ยกเลิกคิว]] on the booking card in the chat.'),
        warn('The button in the chat cancels at once, without asking again. Once you have been called, only the shop can cancel.')),
      sub('What you get back', p('Each shop sets its own terms. If the shop has a cancellation policy, you see it before you confirm a paid booking.'),
        table(['When you cancel', 'Paid with money', 'Paid with an hour package'], [
          ['Before the shop’s deadline', 'Credit for your next booking at that shop', 'Hours go back to your package'],
          ['After the deadline', 'Nothing. The system warns you first', 'Nothing. The system warns you first'],
        ]),
        p('If no policy is shown, ask the shop about refunds.')),
    ]],
    ['Help', [
      sub('Common questions', table(['Question', 'Answer'], [
        ['The page says to open it through LINE', 'Open it from the menu in the shop’s LINE chat'],
        ['The date I want is missing', 'The shop is closed that day or has not opened it for booking'],
        ['I did not receive a LINE message', 'Make sure you have not blocked the shop’s account. Your booking is always shown in [[My queue|คิวของฉัน]]'],
        ['I cannot book a second queue on the same day', 'Some shops allow one booking per person per day. Ask the shop'],
        ['The page says many people are booking', 'Do not refresh. It tries again by itself'],
        ['I transferred the wrong amount', 'Contact the shop. The money goes directly to the shop, not to QueueBooking'],
      ], 'two')),
      sub('Useful Thai words', table(['Thai', 'English', 'Thai', 'English'], [
        ['จองคิว', 'Book', 'ยืนยันแล้ว', 'Confirmed'],
        ['คิวของฉัน', 'My queue', 'รอยืนยัน', 'Waiting for confirmation'],
        ['บริการ', 'Service', 'เช็คอินแล้ว', 'Checked in'],
        ['สาขา', 'Branch', 'กำลังเรียก', 'Being called'],
        ['วันที่ / เวลา', 'Date / time', 'เสร็จสิ้น', 'Completed'],
        ['ย้อนกลับ', 'Back', 'ยกเลิก', 'Cancel / cancelled'],
        ['ชั่วโมง / นาที', 'Hours / minutes', 'บาท', 'Baht (THB)'],
      ], 'words')),
      sub('Who to contact', p('For bookings, payments, refunds or changes, message the shop in its LINE chat. For a technical problem with the booking page, the shop can contact GoAlong, or you can reach us below.')),
      contact,
    ]],
  ],
};

const css = `
@font-face{font-family:'Kanit';font-weight:400;src:url('../../public/fonts/Kanit-Regular.ttf')}
@font-face{font-family:'Kanit';font-weight:700;src:url('../../public/fonts/Kanit-Bold.ttf')}
:root{--ink:#14211a;--muted:#56655d;--line:#d6e1da;--tint:#f1f7f3;--brand:#0a6b3d;--soft:#e4f5ec;--amber:#6b3e03;--amber-soft:#fdf1dc}
@page{size:A4;margin:17mm 17mm 18mm;@bottom-left{content:"GoAlong Co., Ltd. · QueueBooking";font:8.5pt Kanit;color:#56655d}@bottom-right{content:counter(page);font:8.5pt Kanit;color:#56655d}}
@page:first{@bottom-left{content:""}@bottom-right{content:""}}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0 auto;max-width:176mm;font:400 10.5pt/1.55 Kanit,sans-serif;color:var(--ink)}
h1,h2,h3{margin:0;line-height:1.25}
p{margin:0 0 7px}
.th{color:var(--brand);background:var(--soft);border-radius:4px;padding:0 5px;white-space:nowrap;font-size:.95em}
td .th,figcaption .th,li .th{white-space:normal;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.cover{min-height:255mm;display:flex;flex-direction:column;break-after:page}
.cover .logo{width:30mm;height:30mm;object-fit:contain}
.cover .name{font-size:13pt;font-weight:700;margin-top:8px}
.cover h1{font-size:36pt;margin-top:38mm}
.cover .product{font-size:15pt;color:var(--brand);font-weight:700}
.cover .sub{font-size:14pt;color:var(--muted);margin-top:8px;max-width:130mm}
.cover .intro{margin-top:14mm;max-width:140mm}
.cover .foot{margin-top:auto;border-top:1px solid var(--line);padding-top:10px;color:var(--muted);display:flex;justify-content:space-between}
.toc{break-after:page}
.toc h2,.ch>h2{font-size:20pt;color:var(--brand);margin-bottom:12px}
.toc ol{list-style:none;margin:0;padding:0}
.toc li{border-bottom:1px solid var(--line);padding:9px 0}
.toc a{color:inherit;text-decoration:none;font-weight:700;font-size:12pt}
.toc p{color:var(--muted);margin:2px 0 0}
.ch{break-before:page}
.toc+.ch{break-before:auto}
h3{font-size:13pt;margin:16px 0 6px;break-after:avoid}
.ch>h2+.sub-sec h3{margin-top:0}
ol.acts,ul{margin:0 0 8px;padding-left:20px}
li{margin:3px 0;break-inside:avoid}
ol.acts li::marker{font-weight:700;color:var(--brand)}
.note,.warn{border-radius:8px;padding:8px 12px;margin:8px 0;break-inside:avoid}
.note{background:var(--tint)}
.warn{background:var(--amber-soft);color:var(--amber)}
.warn .th{background:#fff8ea;color:inherit}
table.t{width:100%;border-collapse:collapse;margin:8px 0 10px;font-size:10pt}
.t th{text-align:left;background:var(--brand);color:#fff;padding:6px 9px;font-weight:700}
.t td{border:1px solid var(--line);padding:6px 9px;vertical-align:top}
.t tr{break-inside:avoid}
.roles td:not(:first-child),.roles th:not(:first-child){width:27mm}
.three td:first-child{width:50mm}.two td:first-child{width:62mm}
.fig{margin:10px 0;border:1px solid var(--line);border-radius:8px;overflow:hidden;break-inside:avoid}
.fig img{display:block;width:100%}
.crop{overflow:hidden}
figcaption{font-size:9pt;color:var(--muted);padding:5px 9px;border-top:1px solid var(--line);background:#fff}
.phones{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0;break-inside:avoid}
.phones .fig{margin:0}
.phones img{height:118mm;object-fit:cover;background:var(--tint)}
.contact{background:var(--tint);border:1px solid var(--line);border-radius:10px;padding:9px 16px;margin-top:10px;break-inside:avoid}
.contact h2{font-size:13pt;margin-bottom:6px}
.contact td{padding:3px 14px 3px 0;vertical-align:top}
.contact td:nth-child(odd){color:var(--muted);white-space:nowrap}
`;

/** Full HTML document of one manual. `toc` gives a one-line list of each chapter's sections. */
function render(m) {
  const plain = (s) => s.replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, '$1').replace(/<[^>]+>/g, '');
  const toc = m.chapters
    .map(([title, body], i) => {
      const subs = [...body.join('').matchAll(/<h3>(.*?)<\/h3>/g)].map((x) => plain(x[1]).replace(/^(Step )?\d+\. /, ''));
      return `<li><a href="#c${i + 1}">${i + 1}. ${title}</a><p>${subs.join(' · ')}</p></li>`;
    })
    .join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QueueBooking ${m.title} | GoAlong Co., Ltd.</title><meta name="author" content="GoAlong Co., Ltd."><style>${css}</style></head><body>
<section class="cover"><div><img class="logo" src="images/payment/goalong-logo.png" alt="GoAlong"><div class="name">GoAlong Co., Ltd.</div></div>
<h1>${m.title}</h1><div class="product">QueueBooking</div><p class="sub">${m.sub}</p><div class="intro">${m.intro}</div>
<div class="foot"><span>${VERSION}</span><span>© 2026 GoAlong Co., Ltd.</span></div></section>
<nav class="toc"><h2>Contents</h2><ol>${toc}</ol><p style="margin-top:14px">Screenshots use sample names and sample data. Some features depend on your plan and settings, so your screen may look slightly different.</p></nav>
${m.chapters.map(([title, body], i) => `<section class="ch" id="c${i + 1}"><h2>${i + 1}. ${title}</h2>${body.join('\n')}</section>`).join('\n')}
</body></html>
`;
}

for (const m of [admin, customer]) {
  writeFileSync(join(here, m.file), render(m));
  console.log('wrote', m.file);
}
