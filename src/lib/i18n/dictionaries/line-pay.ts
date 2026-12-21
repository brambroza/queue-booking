import { defineDictionary } from '@/lib/i18n/dictionary';

/** LINE cards about money (QR, transfer, bank app, slip, receipt) and the automation cards. */
export const linePayDictionary = defineDictionary(
  'linePay',
  {
    // Shared rows
    amount: '{amount} บาท',
    queue_title: 'คิว {queue}',
    queue_row: 'คิว: {queue}',
    service_row: 'บริการ: {service}',
    branch_row: 'สาขา: {branch}',
    amount_row: 'ยอด: {amount} บาท',
    pay_within: 'ชำระภายใน: {when}',
    upload_slip: 'อัปโหลดสลิป',

    // Omise PromptPay QR
    qr_alt: 'ชำระเงิน {amount} บาท – คิว {queue}',
    qr_title: 'ชำระเงิน',
    qr_note: 'สแกน QR Code ด้วยแอปธนาคารเพื่อชำระเงิน',
    qr_expires: 'หมดอายุ: {when}',

    // Bank transfer + slip
    transfer_alt: 'โอนเงิน {amount} บาท – คิว {queue}',
    transfer_title: 'โอนเงิน + แนบสลิป',
    transfer_note: 'สแกน QR ด้วยแอปธนาคาร แล้วอัปโหลดสลิปเพื่อให้ร้านตรวจสอบ',
    transfer_payee: 'ผู้รับ: {name}',

    // Bank app
    deeplink_alt: 'ชำระเงิน {amount} บาท ผ่าน {bank} – คิว {queue}',
    deeplink_title: 'ชำระผ่าน {bank}',
    deeplink_note: 'กดปุ่มเพื่อเปิดแอป {bank} ยอดเงินและผู้รับถูกตั้งไว้แล้ว ยืนยันด้วย PIN ได้เลย',
    deeplink_open: 'เปิดแอป {bank}',
    deeplink_status: 'ดูสถานะ / ออกลิงก์ใหม่',

    // Slip received
    slip_received_alt: 'ได้รับสลิปแล้ว – คิว {queue}',
    slip_received_title: 'ได้รับสลิปแล้ว',
    slip_hint_default: 'กำลังรอร้านตรวจสอบ จะแจ้งผลให้ทราบทางนี้ค่ะ',
    slip_hint_restored: 'สลิปมาหลังหมดเวลา แต่รอบยังว่าง ระบบคืนคิวให้แล้ว กำลังรอร้านตรวจสลิปค่ะ',
    slip_hint_slot_taken: 'คิวนี้หมดเวลาชำระ และรอบนี้มีผู้จองแล้ว ร้านจะติดต่อกลับเรื่องคืนเงินหรือย้ายรอบค่ะ',
    slip_hint_not_restored: 'คิวนี้หมดเวลาชำระแล้ว ร้านจะตรวจสลิปและติดต่อกลับค่ะ',

    // Slip rejected
    slip_rejected_alt: 'สลิปไม่ผ่าน – คิว {queue}',
    slip_rejected_title: 'สลิปไม่ผ่านการตรวจสอบ',
    slip_rejected_reason: 'เหตุผล',
    slip_rejected_retry: 'กรุณาอัปโหลดสลิปใหม่อีกครั้งค่ะ',
    slip_rejected_upload: 'อัปโหลดสลิปใหม่',

    // Receipt
    receipt_alt: 'ใบเสร็จรับเงิน {amount} บาท – คิว {queue}',
    receipt_paid_title: 'ชำระเงินสำเร็จ',
    receipt_heading: 'ใบเสร็จรับเงิน',
    receipt_no: 'เลขที่: {ref}',
    receipt_paid_at: 'ชำระเมื่อ: {when}',
    receipt_paid_by: 'รับชำระโดย: {method}',
    receipt_date_row: 'วันที่: {date}  {time}',
    receipt_total: 'ยอดชำระ',
    receipt_thanks: 'ขอบคุณที่ใช้บริการค่ะ',

    // Counter payment methods
    method_cash: 'เงินสด',
    method_counter_transfer: 'โอนเงิน',
    method_counter_other: 'อื่น ๆ',

    // Follow-up card
    followup_greeting: 'ขอบคุณที่มาใช้บริการ',
    followup_greeting_name: 'ขอบคุณคุณ{name}',
    followup_review: 'ให้คะแนนร้าน',
    followup_book_next: 'จองครั้งถัดไป',
    followup_body_review: 'หวังว่าจะประทับใจนะคะ ช่วยให้คะแนนร้านสักนิด เป็นกำลังใจให้ร้านได้มากเลยค่ะ',
    followup_body: 'หวังว่าจะประทับใจนะคะ แล้วพบกันใหม่ค่ะ',

    // Win-back card
    winback_who: 'คุณลูกค้า',
    winback_who_name: 'คุณ{name}',
    winback_months: '{n} เดือน',
    winback_days: '{n} วัน',
    winback_hook_service: 'ครั้งล่าสุดคุณมาใช้บริการ "{service}" เมื่อ {since} ก่อน ถึงเวลาดูแลตัวเองอีกครั้งแล้วหรือยังคะ',
    winback_hook: 'ไม่ได้เจอกัน {since} แล้ว ถึงเวลาแวะมาอีกครั้งหรือยังคะ',
    winback_alt: '{shop} คิดถึง{who} — จองคิวได้เลย',
    winback_title: 'คิดถึง{who}',
    winback_book: 'จองคิวเลย',

    // Package notices (plain text)
    package_activated: 'แพ็กเกจ "{name}" พร้อมใช้แล้ว\nคงเหลือ {remaining}',
    package_valid_until: 'ใช้ได้ถึง {date}',
    package_use_hint: 'เลือก "ใช้แพ็กเกจ" ตอนจองคิวได้เลย',
    package_rejected: 'สลิปซื้อแพ็กเกจ "{name}" ยังไม่ผ่านการตรวจ',
    package_reason: 'เหตุผล: {reason}',
    package_resend: 'กรุณาส่งสลิปใหม่ที่หน้าสมาชิก',

    // Food & drink notices (plain text)
    shop_fallback: 'ร้าน',
    fnb_ack_call_staff: 'พนักงานรับทราบแล้ว กำลังไปที่บูทของคุณค่ะ',
    fnb_ack_bill: 'ร้านรับเรื่องเช็คบิลแล้ว พนักงานจะนำบิลไปให้ที่บูทค่ะ',
    fnb_order_preparing: 'ร้านรับออเดอร์แล้ว กำลังเตรียมให้ค่ะ',
    fnb_order_served: 'เสิร์ฟออเดอร์เรียบร้อยแล้ว ขอให้อร่อยค่ะ',
    fnb_order_cancelled: 'ขออภัย ร้านยกเลิกออเดอร์ของคุณ หากมีข้อสงสัยกรุณาติดต่อพนักงาน',
    fnb_pay_confirmed: 'ร้านยืนยันการชำระค่าอาหาร {amount} บาทแล้ว ขอบคุณค่ะ',
    fnb_slip_rejected: 'สลิปค่าอาหารยังไม่ผ่านการตรวจสอบ: {reason}\nกรุณาส่งสลิปใหม่ในหน้าสั่งอาหาร',
    // Preset reasons for a rejected slip (staff pick a code, the customer reads their own language)
    reject_reason_amount: 'ยอดเงินไม่ตรง',
    reject_reason_unclear: 'รูปไม่ชัด อ่านไม่ออก',
    reject_reason_not_found: 'ไม่พบรายการโอนเข้าบัญชี',
    reject_reason_duplicate: 'สลิปซ้ำ / ถูกใช้ไปแล้ว',
  },
  {
    amount: 'THB {amount}',
    queue_title: 'Queue {queue}',
    queue_row: 'Queue: {queue}',
    service_row: 'Service: {service}',
    branch_row: 'Branch: {branch}',
    amount_row: 'Amount: THB {amount}',
    pay_within: 'Pay by: {when}',
    upload_slip: 'Upload slip',

    qr_alt: 'Pay THB {amount} – queue {queue}',
    qr_title: 'Payment',
    qr_note: 'Scan the QR code with your banking app to pay.',
    qr_expires: 'Expires: {when}',

    transfer_alt: 'Transfer THB {amount} – queue {queue}',
    transfer_title: 'Transfer + upload slip',
    transfer_note: 'Scan the QR with your banking app, then upload the slip for the shop to check.',
    transfer_payee: 'Payee: {name}',

    deeplink_alt: 'Pay THB {amount} with {bank} – queue {queue}',
    deeplink_title: 'Pay with {bank}',
    deeplink_note: 'Tap the button to open {bank}. The amount and payee are already set; confirm with your PIN.',
    deeplink_open: 'Open {bank}',
    deeplink_status: 'Status / new link',

    slip_received_alt: 'Slip received – queue {queue}',
    slip_received_title: 'Slip received',
    slip_hint_default: 'The shop is checking it. You will get the result here.',
    slip_hint_restored: 'The slip came after the payment time, but the round was still free, so your queue is back. The shop is checking the slip.',
    slip_hint_slot_taken: 'The payment time for this queue has passed and the round has been taken. The shop will contact you about returning the money or moving you to another round.',
    slip_hint_not_restored: 'The payment time for this queue has passed. The shop will check the slip and contact you.',

    slip_rejected_alt: 'Slip not accepted – queue {queue}',
    slip_rejected_title: 'Slip not accepted',
    slip_rejected_reason: 'Reason',
    slip_rejected_retry: 'Please upload a new slip.',
    slip_rejected_upload: 'Upload a new slip',

    receipt_alt: 'Receipt THB {amount} – queue {queue}',
    receipt_paid_title: 'Payment received',
    receipt_heading: 'Receipt',
    receipt_no: 'No.: {ref}',
    receipt_paid_at: 'Paid on: {when}',
    receipt_paid_by: 'Received by: {method}',
    receipt_date_row: 'Date: {date}  {time}',
    receipt_total: 'Total paid',
    receipt_thanks: 'Thank you for your visit.',

    method_cash: 'Cash',
    method_counter_transfer: 'Bank transfer',
    method_counter_other: 'Other',

    followup_greeting: 'Thank you for your visit',
    followup_greeting_name: 'Thank you, {name}',
    followup_review: 'Rate the shop',
    followup_book_next: 'Book your next visit',
    followup_body_review: 'We hope you enjoyed it. A quick rating would mean a lot to the shop.',
    followup_body: 'We hope you enjoyed it. See you again soon.',

    winback_who: 'you',
    winback_who_name: 'you, {name}',
    winback_months: '{n} months',
    winback_days: '{n} days',
    winback_hook_service: 'Your last visit was for "{service}", {since} ago. Is it time for the next one?',
    winback_hook: 'It has been {since} since your last visit. Is it time to come by again?',
    winback_alt: '{shop} misses {who} — book a queue now',
    winback_title: 'We miss {who}',
    winback_book: 'Book now',

    package_activated: 'Your package "{name}" is ready to use.\nRemaining: {remaining}',
    package_valid_until: 'Valid until {date}',
    package_use_hint: 'Choose "Use package" when you book a queue.',
    package_rejected: 'The slip for the package "{name}" was not accepted.',
    package_reason: 'Reason: {reason}',
    package_resend: 'Please send a new slip on the member page.',

    shop_fallback: 'Shop',
    fnb_ack_call_staff: 'Staff got your call and are on the way to you.',
    fnb_ack_bill: 'The shop got your bill request. Staff will bring the bill to you.',
    fnb_order_preparing: 'The shop has your order and is preparing it.',
    fnb_order_served: 'Your order has been served. Enjoy!',
    fnb_order_cancelled: 'Sorry, the shop cancelled your order. Please ask the staff if you have any questions.',
    fnb_pay_confirmed: 'The shop confirmed your food payment of THB {amount}. Thank you.',
    fnb_slip_rejected: 'The food payment slip was not accepted: {reason}\nPlease send a new slip on the order page.',
    // Preset reasons for a rejected slip (staff pick a code, the customer reads their own language)
    reject_reason_amount: 'Amount does not match',
    reject_reason_unclear: 'Photo unclear, cannot be read',
    reject_reason_not_found: 'No such transfer reached the account',
    reject_reason_duplicate: 'Duplicate slip / already used',
  },
);
