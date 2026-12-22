import { defineDictionary } from '@/lib/i18n/dictionary';

/** Queue display (TV / kiosk) texts. */
export const signageDictionary = defineDictionary(
  'signage',
  {
    tv_loading: 'กำลังโหลดจอคิว...',
    tv_load_failed: 'ไม่สามารถโหลดข้อมูลจอคิวได้ กำลังลองใหม่',
    designer_language: 'ภาษาบนจอ',
    designer_language_th: 'ไทย',
    designer_language_en: 'English',
    designer_language_hint: 'ภาษาของข้อความบนจอคิว ชื่อร้าน บริการ และประกาศที่ร้านพิมพ์เองไม่ถูกแปล เปลี่ยนเฉพาะจอได้ด้วย ?lang=en ต่อท้ายลิงก์',
    designer_language_not_ready: 'ยังบันทึกภาษาบนจอไม่ได้ (ระบบยังไม่พร้อม) การตั้งค่าอื่นบันทึกแล้ว',
    tv_fullscreen: 'เต็มจอ',
    tv_fullscreen_toggle: 'เปิด / ปิดเต็มจอ',
  },
  {
    tv_loading: 'Loading the queue display...',
    tv_load_failed: 'Could not load the queue display. Trying again.',
    designer_language: 'Display language',
    designer_language_th: 'Thai',
    designer_language_en: 'English',
    designer_language_hint: 'Language of the texts on the queue display. Shop name, services and your own announcement are not translated. Add ?lang=en to the link to change one screen only.',
    designer_language_not_ready: 'The display language could not be saved yet (system not ready). Your other settings were saved.',
    tv_fullscreen: 'Fullscreen',
    tv_fullscreen_toggle: 'Turn fullscreen on / off',
  },
);
