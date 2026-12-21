/**
 * Rich menu of the platform OA (QueueBooking): four buttons, each a postback
 * the bot's parser accepts. Uses the same `grid2x2` cells as shop menus, so the
 * tap areas match a 2500×1686 image split in four.
 *
 * Pure. Publishing is in `rich-menu-server.ts`.
 */
import { LAYOUTS } from '@/lib/line/rich-menu/layouts';
import type { LineRichMenuRequest } from '@/lib/line/rich-menu/line-request';
import { postback } from './intents';

/** LINE caps the chat bar text at 14 characters. */
export const PLATFORM_CHAT_BAR_TEXT = 'เมนูช่วยเหลือ';

/** Image served from `public/`, 2500×1686, at most 1 MB. */
export const PLATFORM_RICH_MENU_IMAGE_PATH = '/images/platform-oa/rich-menu.png';

/** Key under which the published menu is stored in `platform_settings`. */
export const PLATFORM_RICH_MENU_SETTING_KEY = 'platform_oa_rich_menu';

/** Buttons in cell order: top left, top right, bottom left, bottom right. */
export const PLATFORM_RICH_MENU_BUTTONS: ReadonlyArray<{ key: string; label: string; hint: string; data: string }> = [
  { key: 'pricing', label: 'ราคา', hint: 'ดูแพ็กเกจทั้งหมด', data: postback.pricing(true) },
  { key: 'trial', label: 'ทดลองใช้', hint: 'เริ่มฟรี ไม่มีวันหมดอายุ', data: postback.trial(true) },
  { key: 'line_setup', label: 'วิธีเชื่อม LINE', hint: '6 ขั้นตอน + ตรวจร้านให้', data: postback.lineSetup(true) },
  { key: 'human', label: 'ติดต่อเจ้าหน้าที่', hint: 'จ-ศ 09:00–18:00', data: postback.human(true) },
];

/**
 * Request body for LINE "create rich menu".
 *
 * @param name - Internal name shown only in the API (max 300 characters).
 */
export function buildPlatformRichMenuRequest(name = 'QueueBooking OA menu'): LineRichMenuRequest {
  const layout = LAYOUTS.grid2x2;
  return {
    size: { width: layout.width, height: layout.height },
    selected: true,
    name: name.slice(0, 300),
    chatBarText: PLATFORM_CHAT_BAR_TEXT,
    areas: layout.cells.map((cell, index) => {
      const button = PLATFORM_RICH_MENU_BUTTONS[index];
      return {
        bounds: { x: cell.x, y: cell.y, width: cell.width, height: cell.height },
        action: { type: 'postback' as const, label: button.label, data: button.data, displayText: button.label },
      };
    }),
  };
}
