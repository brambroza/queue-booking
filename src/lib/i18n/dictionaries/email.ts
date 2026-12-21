import { defineDictionary } from '@/lib/i18n/dictionary';

/**
 * Emails sent to shop owners (quota, onboarding, LINE quota).
 *
 * Keys ending in `_html` hold markup: every `{param}` they receive must already
 * be escaped by the builder. The same key without `_html` is the plain-text part.
 * Thai texts are the wording the emails had before the rollout: do not reword
 * them without updating the builder tests.
 */
export const emailDictionary = defineDictionary(
  'email',
  {
    // Shared
    tagline: 'ระบบจองคิวผ่าน LINE OA',
    fallback_owner: 'เจ้าของร้าน',
    regards: 'ขอแสดงความนับถือ',
    signer: 'อำนาจ กองเพชร',
    label_email: 'อีเมล',
    label_phone: 'โทร',
    label_line: 'LINE',
    label_line_oa: 'LINE OA',
    test_prefix: '[ทดสอบ]',

    // Setup guide (sent while LINE OA is not connected)
    sg_subject: 'QueueBooking ระบบจองคิวผ่าน LINE OA',
    sg_greeting: 'เรียนคุณ {owner},',
    sg_thanks: 'ขอขอบคุณที่ลงทะเบียนใช้งาน QueueBooking ระบบจองคิวผ่าน LINE OA ครับ',
    sg_status:
      'ขณะนี้บัญชีของท่านพร้อมใช้งานแล้ว แต่จากข้อมูลในระบบพบว่ายังไม่ได้ดำเนินการตั้งค่าเชื่อมต่อกับ LINE OA จึงขอแนะนำขั้นตอนเริ่มต้นเพื่อให้สามารถเปิดรับการจองคิวได้อย่างรวดเร็ว',
    sg_attach_label: 'ไฟล์แนบ:',
    sg_attach_body: 'คู่มือตั้งค่า LINE OA ทีละขั้นตอน (PDF) ใช้เวลาตั้งค่าประมาณ 30–45 นาที',
    sg_attach_text: 'ดูขั้นตอนทั้งหมดในไฟล์แนบ (คู่มือตั้งค่า LINE OA)',
    sg_contact_intro: 'หากต้องการให้ทีมงานช่วยแนะนำการตั้งค่าหรือการใช้งาน สามารถติดต่อเราได้โดยตรง',
    sg_closing:
      'ขอบพระคุณที่ไว้วางใจ QueueBooking เราหวังเป็นอย่างยิ่งว่าจะได้เป็นส่วนหนึ่งในการช่วยให้ธุรกิจของท่านจัดการคิวและนัดหมายได้อย่างมีประสิทธิภาพมากยิ่งขึ้น',

    // Go live (all five setup steps done, trial mode closed)
    gl_subject: 'ระบบจองคิว QueueBooking ของ {shop} พร้อมใช้งานแล้ว',
    gl_greeting: 'เรียน คุณ {owner},',
    gl_thanks: 'ขอบคุณที่เลือกใช้ QueueBooking ระบบจองคิวผ่าน LINE OA ครับ',
    gl_ready_html:
      'จากที่ท่านได้เชื่อมต่อ LINE OA และทดสอบการจองคิวเรียบร้อยแล้ว ทีมงานได้ปิดโหมดทดลอง (Demo) ให้แล้ว ตอนนี้ระบบของ <b>{shop}</b> พร้อมรับคิวจากลูกค้าจริงได้ทันที',
    gl_ready:
      'จากที่ท่านได้เชื่อมต่อ LINE OA และทดสอบการจองคิวเรียบร้อยแล้ว ทีมงานได้ปิดโหมดทดลอง (Demo) ให้แล้ว ตอนนี้ระบบของ {shop} พร้อมรับคิวจากลูกค้าจริงได้ทันที',
    gl_contact_intro: 'หากต้องการปรับแก้ข้อมูลหรือพบปัญหาระหว่างใช้งาน ติดต่อทีมงานได้ทาง',
    gl_wish: 'ขอให้การเปิดรับคิวของ {shop} ราบรื่นครับ',

    // Booking quota (80 / 90 / 100 %)
    q_unit_month: 'เดือน',
    q_unit_round: 'รอบ',
    q_period: '{unit} {label}',
    q_subject_full: '[QueueBooking] โควต้าการจอง{period} ของ {shop} ครบแล้ว',
    q_subject_pct: '[QueueBooking] {shop} ใช้โควต้าการจอง{period} ไปแล้ว {pct}%',
    q_headline_full: 'โควต้าการจอง{period} ของร้าน {shop} ครบแล้ว',
    q_headline_pct: 'โควต้าการจอง{period} ของร้าน {shop} ใช้ไปแล้ว {pct}%',
    q_greeting: 'เรียน คุณ{owner}',
    q_intro_html: 'ขอแจ้งสถานะการใช้งานโควต้าการจองของร้าน <b>{shop}</b> ประจำ{period} ดังนี้',
    q_stat_used: 'จองแล้ว',
    q_stat_left: 'คงเหลือ',
    q_stat_plan: 'แพ็กเกจปัจจุบัน',
    q_queues: '{n} คิว',
    q_count_note: 'นับเฉพาะคิวที่มีวันนัดใน{period} · คิวของ{unit}ถัดไปนับโควต้าแยกใหม่',
    q_consequence_full_html:
      'ตั้งแต่ตอนนี้ ลูกค้าจะ<b>ไม่สามารถจองคิวที่มีวันนัดใน{unit}นี้เพิ่มได้</b> ทั้งผ่าน LINE และการสร้างคิวในระบบหลังร้าน จนกว่าจะปรับแพ็กเกจ คิวที่จองไว้แล้วยังใช้งานได้ตามปกติ',
    q_consequence_left_html:
      'เหลืออีก <b>{remaining} คิว</b> ก่อนครบโควต้า เมื่อครบแล้วลูกค้าจะจองคิวที่มีวันนัดใน{unit}นี้เพิ่มไม่ได้ เพื่อไม่ให้เสียโอกาสรับลูกค้า แนะนำให้ปรับแพ็กเกจก่อนโควต้าเต็ม',
    q_next_plan_html: 'แพ็กเกจที่แนะนำ: <b>{plan}</b> รองรับจำนวนคิวต่อเดือนมากขึ้น ทีมงานพร้อมช่วยปรับให้ภายในวันทำการ',
    q_no_next_plan: 'ทีมงานพร้อมช่วยปรับโควต้าให้เหมาะกับปริมาณลูกค้าของร้าน',
    q_button_full: 'ปรับแพ็กเกจเพื่อเปิดรับคิวต่อ',
    q_button_view: 'ดูแพ็กเกจและการใช้งาน',
    q_contact_intro: 'หากต้องการคำแนะนำหรือปรับแพ็กเกจ ติดต่อทีมงานได้ทาง',
    q_auto_note: 'อีเมลนี้ส่งอัตโนมัติเมื่อการใช้งานถึง 80%, 90% และ 100% ของโควต้า (ระดับละครั้งต่อ{unit})',
    q_text_used: 'จองแล้ว: {used} / {limit} คิว',
    q_text_left: 'คงเหลือ: {remaining} คิว',
    q_text_plan: 'แพ็กเกจปัจจุบัน: {plan}',
    q_text_count: '(นับเฉพาะคิวที่มีวันนัดใน{period})',
    q_text_full: 'ลูกค้าจะไม่สามารถจองคิวที่มีวันนัดใน{unit}นี้เพิ่มได้จนกว่าจะปรับแพ็กเกจ คิวที่จองไว้แล้วยังใช้งานได้ตามปกติ',
    q_text_left_note: 'เหลืออีก {remaining} คิวก่อนครบโควต้า แนะนำให้ปรับแพ็กเกจก่อนโควต้าเต็ม',
    q_text_next_plan: 'แพ็กเกจที่แนะนำ: {plan}',
    q_text_plan_url: 'ดูแพ็กเกจ: {url}',
    q_text_contacts: 'LINE OA: {line} · โทร: {phone} · อีเมล: {email}',

    // LINE push quota used up (the shop's own LINE OA plan)
    lq_title: 'ข้อความ LINE ของร้านหมดโควตาเดือนนี้',
    lq_message:
      'LINE OA ของร้านส่งข้อความถึงลูกค้าไม่ได้แล้วในเดือนนี้ (ครบจำนวนตามแพ็กเกจ) — ลูกค้าที่จองใหม่จะไม่ได้รับการ์ดยืนยัน/QR/ใบเสร็จทาง LINE แต่ยังจองและชำระเงินได้ในหน้า LIFF ตามปกติ เพิ่มแพ็กเกจ LINE OA หรือรอต้นเดือนหน้า',
    lq_greeting: 'เรียนคุณ {owner}',
    lq_shop_html: '<strong>{title}</strong> (ร้าน {shop})',
    lq_still_works_html:
      'สิ่งที่ยังทำงานปกติ: ลูกค้ายังจองคิว ดู QR และอัปโหลดสลิปในหน้า LIFF ได้ และข้อความที่ระบบ<u>ตอบกลับ</u>ลูกค้า (เช่น หลังลูกค้าพิมพ์ "เช็คคิวของฉัน") ยังส่งได้ไม่จำกัด',
    lq_link: 'ดูโควตาและวิธีเพิ่มแพ็กเกจ',
    lq_text_shop: 'ร้าน {shop}',
    lq_default_shop: 'ร้านของคุณ',
  },
  {
    // Shared
    tagline: 'Queue booking through LINE OA',
    fallback_owner: 'shop owner',
    regards: 'Kind regards,',
    signer: 'Amnart Kongpet',
    label_email: 'Email',
    label_phone: 'Phone',
    label_line: 'LINE',
    label_line_oa: 'LINE OA',
    test_prefix: '[Test]',

    // Setup guide
    sg_subject: 'QueueBooking: connect your LINE OA to start taking bookings',
    sg_greeting: 'Dear {owner},',
    sg_thanks: 'Thank you for signing up for QueueBooking, queue booking through LINE OA.',
    sg_status:
      'Your account is ready. Our records show that your LINE OA is not connected yet, so here are the first steps to open your shop for bookings quickly.',
    sg_attach_label: 'Attached:',
    sg_attach_body: 'a step-by-step guide to setting up LINE OA (PDF). Setup takes about 30–45 minutes.',
    sg_attach_text: 'All the steps are in the attached file (LINE OA setup guide).',
    sg_contact_intro: 'If you would like our team to help with setup or with using the system, contact us directly.',
    sg_closing:
      'Thank you for choosing QueueBooking. We hope to help your business manage queues and appointments more smoothly.',

    // Go live
    gl_subject: 'QueueBooking for {shop} is ready to use',
    gl_greeting: 'Dear {owner},',
    gl_thanks: 'Thank you for choosing QueueBooking, queue booking through LINE OA.',
    gl_ready_html:
      'You have connected your LINE OA and tested a booking, so our team has switched off trial (Demo) mode. <b>{shop}</b> can take queues from real customers right now.',
    gl_ready:
      'You have connected your LINE OA and tested a booking, so our team has switched off trial (Demo) mode. {shop} can take queues from real customers right now.',
    gl_contact_intro: 'If you need to change any details or run into a problem, contact our team at',
    gl_wish: 'We wish {shop} a smooth start.',

    // Booking quota
    q_unit_month: 'month',
    q_unit_round: 'billing round',
    q_period: '{label}',
    q_subject_full: '[QueueBooking] Booking quota of {shop} for {period} is used up',
    q_subject_pct: '[QueueBooking] {shop} has used {pct}% of its booking quota for {period}',
    q_headline_full: 'The booking quota of {shop} for {period} is used up',
    q_headline_pct: '{shop} has used {pct}% of its booking quota for {period}',
    q_greeting: 'Dear {owner},',
    q_intro_html: 'Here is the booking quota status of <b>{shop}</b> for {period}.',
    q_stat_used: 'Booked',
    q_stat_left: 'Left',
    q_stat_plan: 'Current plan',
    q_queues: '{n} queues',
    q_count_note: 'Only queues dated in {period} are counted. Queues of the next {unit} count against a new quota.',
    q_consequence_full_html:
      'From now on customers <b>cannot book more queues dated in this {unit}</b>, through LINE or from the portal, until the plan is changed. Queues already booked are not affected.',
    q_consequence_left_html:
      '<b>{remaining} queues</b> are left before the quota is full. After that customers cannot book more queues dated in this {unit}. To avoid turning customers away, we suggest changing the plan before the quota is full.',
    q_next_plan_html: 'Suggested plan: <b>{plan}</b>, with more queues per month. Our team can switch it for you within one working day.',
    q_no_next_plan: 'Our team can adjust the quota to fit your number of customers.',
    q_button_full: 'Change plan to keep taking queues',
    q_button_view: 'View plan and usage',
    q_contact_intro: 'For advice or to change your plan, contact our team at',
    q_auto_note: 'This email is sent automatically when usage reaches 80%, 90% and 100% of the quota (once per level per {unit}).',
    q_text_used: 'Booked: {used} / {limit} queues',
    q_text_left: 'Left: {remaining} queues',
    q_text_plan: 'Current plan: {plan}',
    q_text_count: '(Only queues dated in {period} are counted)',
    q_text_full: 'Customers cannot book more queues dated in this {unit} until the plan is changed. Queues already booked are not affected.',
    q_text_left_note: '{remaining} queues are left before the quota is full. We suggest changing the plan before then.',
    q_text_next_plan: 'Suggested plan: {plan}',
    q_text_plan_url: 'View plan: {url}',
    q_text_contacts: 'LINE OA: {line} · Phone: {phone} · Email: {email}',

    // LINE push quota used up
    lq_title: 'Your shop has used up its LINE messages for this month',
    lq_message:
      'Your LINE OA cannot send messages to customers for the rest of this month (the monthly number of your LINE OA plan is used up). Customers who book now get no confirmation card, QR or receipt in LINE, but they can still book and pay on the LIFF page as usual. Buy a larger LINE OA plan or wait until the start of next month.',
    lq_greeting: 'Dear {owner},',
    lq_shop_html: '<strong>{title}</strong> (shop: {shop})',
    lq_still_works_html:
      'What still works: customers can book, see the QR and upload a slip on the LIFF page, and messages the system sends as a <u>reply</u> to a customer (for example after they type "Check my queue") are still unlimited.',
    lq_link: 'See the quota and how to add a LINE OA plan',
    lq_text_shop: 'Shop: {shop}',
    lq_default_shop: 'your shop',
  },
);
