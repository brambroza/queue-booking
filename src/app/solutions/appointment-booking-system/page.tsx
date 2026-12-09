import type { Metadata } from 'next';
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded';
import NotificationsActiveRoundedIcon from '@mui/icons-material/NotificationsActiveRounded';
import PersonSearchRoundedIcon from '@mui/icons-material/PersonSearchRounded';
import FactCheckRoundedIcon from '@mui/icons-material/FactCheckRounded';
import EventBusyRoundedIcon from '@mui/icons-material/EventBusyRounded';
import StorefrontRoundedIcon from '@mui/icons-material/StorefrontRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import SmartToyRoundedIcon from '@mui/icons-material/SmartToyRounded';
import HowToRegRoundedIcon from '@mui/icons-material/HowToRegRounded';
import SpaRoundedIcon from '@mui/icons-material/SpaRounded';
import SchoolRoundedIcon from '@mui/icons-material/SchoolRounded';
import { fitTitle } from '@/lib/seo/page-title';
import { SolutionPage, type SolutionPageContent } from '@/components/public/solution-page';

const path = '/solutions/appointment-booking-system';
const title = 'ระบบนัดหมายออนไลน์ผ่าน LINE OA | นัดหมายลูกค้าอัตโนมัติ เริ่มฟรี';
const description =
  'ระบบนัดหมายออนไลน์ผ่าน LINE OA ให้ลูกค้าเลือกบริการ เลือกพนักงาน และเลือกเวลาว่างนัดหมายได้เองตลอด 24 ชั่วโมง ร้านอนุมัตินัดก่อนได้ เตือนนัดทาง LINE อัตโนมัติ ลูกค้ายกเลิกเองได้ ใช้ฟรี 50 คิวต่อเดือน';

export const metadata: Metadata = {
  // Too long for a search result with the brand appended; fitTitle drops the brand.
  title: fitTitle(title),
  description,
  keywords: [
    'ระบบนัดหมายออนไลน์',
    'ระบบนัดหมายลูกค้า',
    'ระบบนัดหมาย line oa',
    'ระบบนัดหมาย',
    'โปรแกรมนัดหมายลูกค้า',
    'นัดหมายผ่านไลน์',
    'ระบบนัดหมายลูกค้าออนไลน์ฟรี',
    'ระบบจองนัดออนไลน์',
    'line appointment booking',
  ],
  alternates: { canonical: path, languages: { 'th-TH': path, 'x-default': path } },
  openGraph: { title, description, url: path, type: 'website', locale: 'th_TH' },
};

const content: SolutionPageContent = {
  path,
  badge: 'LINE OA Appointment Booking',
  heroTitle: 'ระบบนัดหมายออนไลน์ผ่าน LINE OA ให้ลูกค้านัดเวลาเองได้ ไม่ต้องทักแชทถาม',
  heroSubtitle:
    'ลูกค้าเปิดเมนูใน LINE ของร้าน เลือกบริการ เลือกพนักงาน และเลือกเวลาที่ว่างจริง ระบบกันนัดซ้อน ส่งข้อความยืนยัน และเตือนก่อนถึงเวลานัดให้เอง ร้านเห็นนัดทุกคนในหลังบ้านเดียว เริ่มใช้ฟรีโดยไม่ต้องใช้บัตรเครดิต',
  heroPills: ['ลูกค้านัดเองใน LINE', 'กันนัดซ้อนพนักงาน', 'เตือนนัดอัตโนมัติ', 'ใช้ฟรี 50 คิว/เดือน'],
  whyTitle: 'ทำไมนัดหมายผ่าน LINE ถึงได้ผลกว่าแชทหรือโทร',
  whyItems: [
    'ลูกค้าไทยเปิด LINE ทุกวัน ไม่ต้องโหลดแอปใหม่',
    'เห็นเวลาว่างจริง ไม่ต้องรอแอดมินตอบ',
    'ข้อความยืนยันและเตือนนัดอยู่ในแชทเดียว',
    'ลูกค้ายกเลิกเองได้ ช่องว่างคืนให้คนอื่นทันที',
  ],
  painTitle: 'การรับนัดแบบเดิมสร้างปัญหาเหล่านี้หรือไม่?',
  painPoints: [
    'ลูกค้าทักถาม "ว่างวันไหน" แล้วต้องคุยไปกลับหลายรอบกว่าจะได้เวลา',
    'นัดพนักงานคนเดียวกันซ้อนเวลาเพราะจดในสมุดคนละเล่ม',
    'ลูกค้าลืมนัดหรือไม่กล้าทักมายกเลิก ช่องเวลาเสียเปล่า',
    'นอกเวลาทำการไม่มีใครตอบ ลูกค้าไปนัดร้านอื่น',
    'ต้องโทรหรือทักไปเตือนนัดลูกค้าทีละคน',
    'ไม่รู้ว่าเดือนนี้มีนัดเท่าไร บริการไหนคนนัดมากที่สุด',
  ],
  featuresTitle: 'สิ่งที่ระบบนัดหมายออนไลน์ทำให้ร้านอัตโนมัติ',
  solutionFeatures: [
    'หน้านัดหมายใน LINE (LIFF) ไม่ต้องลงแอป',
    'เลือกบริการ ระยะเวลา และราคา',
    'เลือกพนักงาน ห้อง หรือแพทย์ที่ว่าง',
    'กันนัดซ้อนตามระยะเวลาบริการ',
    'ตั้งเวลาทำการ วันหยุด และช่วงที่เปิดให้นัดล่วงหน้า',
    'ให้ร้านอนุมัตินัดก่อนยืนยันได้',
    'ข้อความยืนยันและเตือนนัดทาง LINE',
    'ลูกค้ายกเลิกนัดเองด้วยปุ่มเดียว',
    'รายงานนัดหมายรายวัน รายเดือน ส่งออก CSV',
  ],
  stepsTitle: 'ลูกค้านัดหมายได้ใน 5 ขั้นตอน',
  steps: [
    'เพิ่มเพื่อน LINE OA ของร้าน',
    'กดเมนู "นัดหมาย" ใน Rich Menu',
    'เลือกบริการและพนักงาน',
    'เลือกวันและเวลาที่ว่าง',
    'รับข้อความยืนยัน และข้อความเตือนก่อนถึงนัด',
  ],
  useCasesTitle: 'ธุรกิจที่ใช้ระบบนัดหมายออนไลน์ผ่าน LINE',
  useCases: [
    { title: 'คลินิกและทันตกรรม', desc: 'คนไข้นัดแพทย์เอง คลินิกตั้งให้ต้องอนุมัติก่อนยืนยันได้ และเตือนนัดล่วงหน้าเพื่อลดคนไข้ไม่มาตามนัด.', icon: HowToRegRoundedIcon },
    { title: 'ร้านตัดผมและเสริมสวย', desc: 'ลูกค้าเลือกช่างคนที่ชอบ ระบบล็อกเวลาตามความยาวของบริการ ช่างคนเดียวไม่ถูกนัดซ้อน.', icon: PersonSearchRoundedIcon },
    { title: 'สปาและนวด', desc: 'ตั้งห้องหรือหมอนวดเป็นทรัพยากร ลูกค้าเห็นเฉพาะเวลาที่ทั้งห้องและคนว่าง.', icon: SpaRoundedIcon },
    { title: 'ครูสอนพิเศษและคอร์สเรียน', desc: 'นักเรียนนัดคาบเรียนเอง จำกัดจำนวนต่อรอบ และเปิดให้นัดเฉพาะช่วงวันที่กำหนด.', icon: SchoolRoundedIcon },
    { title: 'ศูนย์บริการและงานซ่อม', desc: 'ลูกค้านัดเวลานำของเข้ามา ร้านจัดคิวช่างได้ล่วงหน้า ไม่ต้องรอหน้าร้าน.', icon: StorefrontRoundedIcon },
    { title: 'ที่ปรึกษาและงานบริการรายบุคคล', desc: 'นักกฎหมาย นักบัญชี หรือโค้ช เปิดเวลาให้ลูกค้านัดคุยเองโดยไม่ต้องส่งข้อความต่อรองเวลา.', icon: EventAvailableRoundedIcon },
  ],
  benefitsTitle: 'สิ่งที่ร้านได้จากระบบนัดหมายออนไลน์',
  benefits: [
    'ลดแชทถามเวลาว่าง',
    'นัดไม่ชนกัน',
    'ลูกค้าลืมนัดน้อยลง',
    'ได้ช่องว่างคืนเมื่อลูกค้ายกเลิก',
    'รับนัดได้ 24 ชั่วโมง',
    'พนักงานทุกคนเห็นตารางเดียวกัน',
    'รู้ว่าบริการไหนขายดี',
    'เริ่มได้ภายในวันเดียว',
  ],
  featureHighlights: [
    { title: 'ปฏิทินนัดหมาย', desc: 'ดูนัดทุกพนักงานทุกสาขาในหน้าเดียว ย้ายเวลาได้และลูกค้าได้ LINE แจ้งอัตโนมัติ', icon: EventAvailableRoundedIcon },
    { title: 'อนุมัติก่อนยืนยัน', desc: 'บริการที่ต้องตรวจก่อนรับ ตั้งให้นัดเข้าสถานะ "รออนุมัติ" แล้วค่อยกดยืนยัน', icon: FactCheckRoundedIcon },
    { title: 'เตือนนัดทาง LINE', desc: 'เลือกเวลาเตือนได้ตั้งแต่ 15 นาทีถึง 1 วันก่อนนัด ระบบส่งให้ครั้งเดียวต่อนัด', icon: NotificationsActiveRoundedIcon },
    { title: 'ลูกค้ายกเลิกเอง', desc: 'ข้อความยืนยันมีปุ่มยกเลิกนัด ร้านได้รับแจ้งเตือน และเวลานั้นเปิดให้คนอื่นนัดทันที', icon: EventBusyRoundedIcon },
    { title: 'แชทบอทตอบเวลาว่าง', desc: 'ลูกค้าพิมพ์ถามคิวว่าง บอทตอบเวลาที่ว่างและส่งลิงก์หน้านัดหมายให้', icon: SmartToyRoundedIcon },
    { title: 'รับชำระล่วงหน้า', desc: 'เปิดรับชำระด้วย PromptPay ตอนนัดได้ ถ้าไม่ชำระตามเวลา ระบบยกเลิกนัดและคืนช่องเอง', icon: PaymentsRoundedIcon },
  ],
  previewItems: [
    { title: 'หน้าเลือกบริการใน LINE', image: '/images/product/liff-services.webp', alt: 'หน้าเลือกบริการและพนักงานในระบบนัดหมายผ่าน LINE', width: 780, height: 1688 },
    { title: 'หน้าเลือกวันเวลา', image: '/images/product/liff-slots.webp', alt: 'หน้าเลือกวันและเวลานัดหมายที่ว่างผ่าน LINE', width: 780, height: 1688 },
    { title: 'ปฏิทินนัดหมายหลังบ้าน', image: '/images/product/portal-calendar.webp', alt: 'ปฏิทินนัดหมายของร้านในระบบหลังบ้าน', width: 2400, height: 1500 },
    { title: 'รายงานนัดหมาย', image: '/images/product/portal-reports.webp', alt: 'รายงานจำนวนนัดหมายและบริการขายดี', width: 2400, height: 1833 },
  ],
  faqItems: [
    { q: 'ระบบนัดหมายออนไลน์คืออะไร', a: 'คือระบบที่ให้ลูกค้าเลือกบริการและเวลาว่างแล้วนัดหมายได้เองผ่านช่องทางออนไลน์ ระบบเช็คเวลาว่าง กันนัดซ้อน และส่งข้อความยืนยันกับเตือนนัดให้อัตโนมัติ.' },
    { q: 'ระบบนัดหมายผ่าน LINE OA ต่างจากรับนัดทางแชทอย่างไร', a: 'รับนัดทางแชทต้องมีคนตอบและเช็คตารางเองทุกครั้ง ระบบนัดหมายผ่าน LINE OA ให้ลูกค้าเห็นเวลาว่างและกดนัดเองในแชทของร้าน ร้านไม่ต้องตอบ และนัดจะไม่ชนกัน.' },
    { q: 'ลูกค้าต้องโหลดแอปหรือสมัครสมาชิกไหม', a: 'ไม่ต้อง ลูกค้านัดหมายในแอป LINE ที่มีอยู่แล้ว ระบบรู้ตัวลูกค้าจากบัญชี LINE.' },
    { q: 'ร้านอนุมัตินัดก่อนได้ไหม', a: 'ได้ ตั้งรายบริการให้นัดเข้าสถานะรออนุมัติ เมื่อร้านกดยืนยัน ลูกค้าจะได้ข้อความ "ร้านยืนยันคิว" ทาง LINE.' },
    { q: 'ระบบเตือนนัดลูกค้าอย่างไร', a: 'ร้านเปิดการเตือนและเลือกเวลา เช่น 1 ชั่วโมงหรือ 1 วันก่อนนัด ระบบส่งข้อความเตือนทาง LINE OA ของร้านให้เองครั้งเดียวต่อนัด.' },
    { q: 'ลูกค้ายกเลิกหรือเลื่อนนัดเองได้ไหม', a: 'ยกเลิกได้เองจากปุ่มในข้อความยืนยันหรือหน้านัดหมายใน LINE ส่วนการย้ายเวลา ร้านทำจากหลังบ้านและลูกค้าได้ LINE แจ้งเวลาใหม่.' },
    { q: 'ใช้ฟรีได้ไหม', a: 'ได้ แพ็กเกจ Starter ใช้ฟรีตลอด 50 คิวต่อเดือน 1 สาขา 3 บริการ ไม่ต้องใช้บัตรเครดิต เมื่อนัดเยอะขึ้นค่อยอัปเกรด.' },
    { q: 'รองรับหลายพนักงานหรือหลายสาขาไหม', a: 'รองรับ ตั้งพนักงาน ห้อง หรือแพทย์เป็นทรัพยากรแยกกัน และดูนัดของทุกสาขาในหลังบ้านเดียว.' },
    { q: 'ต้องมี LINE OA ก่อนไหม', a: 'ต้องมี LINE OA ของร้าน ซึ่งสมัครได้ฟรี แล้วเชื่อมกับระบบผ่าน Messaging API และ LIFF ตามคู่มือ ใช้เวลาไม่เกินหนึ่งวัน.' },
    { q: 'ค่าข้อความ LINE ใครจ่าย', a: 'ข้อความยืนยันและเตือนนัดส่งผ่าน LINE OA ของร้าน จึงใช้โควตาข้อความของร้าน ถ้าเกินโควตาฟรีรายเดือนของ LINE ร้านซื้อเพิ่มกับ LINE โดยตรง.' },
  ],
  ctaTitle: 'เปิดรับนัดหมายออนไลน์ผ่าน LINE OA ของร้านวันนี้',
  ctaSubtitle: 'เริ่มฟรี ตั้งบริการและเวลาทำการ แล้วให้ลูกค้านัดเองได้ทันที',
  schemaDescription:
    'ระบบนัดหมายออนไลน์ผ่าน LINE OA ให้ลูกค้าเลือกบริการ พนักงาน และเวลาว่างได้เอง พร้อมอนุมัตินัด เตือนนัด และยกเลิกนัดอัตโนมัติ',
};

/** `/solutions/appointment-booking-system` — targets "ระบบนัดหมายออนไลน์" / "ระบบนัดหมาย line oa". */
export default function AppointmentBookingSystemPage() {
  return <SolutionPage content={content} />;
}
