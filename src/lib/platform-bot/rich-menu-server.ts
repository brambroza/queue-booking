/**
 * Publish / unpublish the rich menu of the platform OA with the platform token
 * (env). The published id is kept in `platform_settings`, because it is written
 * at runtime. super_admin routes only.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readImageSize } from '@/lib/line/rich-menu/image-size';
import { LAYOUTS } from '@/lib/line/rich-menu/layouts';
import { clearDefaultRichMenu, createRichMenu, deleteRichMenu, setDefaultRichMenu, uploadRichMenuImage } from '@/lib/line/rich-menu/line-api';
import { PLATFORM_RICH_MENU_IMAGE_PATH, PLATFORM_RICH_MENU_SETTING_KEY, buildPlatformRichMenuRequest } from './rich-menu';

const MAX_IMAGE_BYTES = 1024 * 1024;

export type PlatformRichMenuState = {
  /** false = `platform_settings` does not exist yet (migration not run). */
  available: boolean;
  rich_menu_id: string | null;
  published_at: string | null;
};

/** Error with a Thai message safe to show a super_admin. */
export class PlatformRichMenuError extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = 'PlatformRichMenuError';
  }
}

/**
 * Stored state of the platform rich menu.
 *
 * @param admin - Service-role client.
 */
export async function loadPlatformRichMenu(admin: SupabaseClient): Promise<PlatformRichMenuState> {
  const { data, error } = await admin.from('platform_settings').select('value').eq('key', PLATFORM_RICH_MENU_SETTING_KEY).maybeSingle();
  if (error) return { available: false, rich_menu_id: null, published_at: null };
  const value = ((data as { value?: unknown } | null)?.value ?? {}) as { rich_menu_id?: unknown; published_at?: unknown };
  return {
    available: true,
    rich_menu_id: typeof value.rich_menu_id === 'string' ? value.rich_menu_id : null,
    published_at: typeof value.published_at === 'string' ? value.published_at : null,
  };
}

async function saveState(admin: SupabaseClient, value: Record<string, unknown>, userId: string | null): Promise<void> {
  const { error } = await admin
    .from('platform_settings')
    .upsert({ key: PLATFORM_RICH_MENU_SETTING_KEY, value, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new PlatformRichMenuError('บันทึกสถานะ rich menu ไม่สำเร็จ', 500);
}

/** Read the menu image: from disk, or over https when the file is not bundled with the function. */
async function readMenuImage(appUrl: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path.join(process.cwd(), 'public', PLATFORM_RICH_MENU_IMAGE_PATH)));
  } catch {
    const base = appUrl.trim().replace(/\/+$/, '');
    if (!/^https:\/\//i.test(base)) throw new PlatformRichMenuError('ไม่พบไฟล์รูป rich menu ของ OA กลาง', 500);
    const res = await fetch(`${base}${PLATFORM_RICH_MENU_IMAGE_PATH}`, { cache: 'no-store' });
    if (!res.ok) throw new PlatformRichMenuError('ไม่พบไฟล์รูป rich menu ของ OA กลาง', 500);
    return new Uint8Array(await res.arrayBuffer());
  }
}

/**
 * Create the menu on LINE, upload its image and make it the default. A failure
 * after the create step deletes the new menu again. The previous menu is
 * removed best effort.
 *
 * @param admin - Service-role client.
 * @param token - Channel access token of the platform OA.
 * @param userId - super_admin who pressed publish.
 */
export async function publishPlatformRichMenu(
  admin: SupabaseClient,
  token: string,
  userId: string | null,
  appUrl: string = process.env.NEXT_PUBLIC_APP_URL ?? '',
): Promise<PlatformRichMenuState> {
  const previous = await loadPlatformRichMenu(admin);
  if (!previous.available) throw new PlatformRichMenuError('ระบบยังไม่พร้อม (ยังไม่ได้รัน migration)', 503);

  const bytes = await readMenuImage(appUrl);
  const size = readImageSize(bytes);
  const layout = LAYOUTS.grid2x2;
  if (!size || size.width !== layout.width || size.height !== layout.height) {
    throw new PlatformRichMenuError(`รูป rich menu ต้องเป็น ${layout.width}×${layout.height} px`, 500);
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new PlatformRichMenuError('รูป rich menu ต้องไม่เกิน 1 MB', 500);

  const richMenuId = await createRichMenu(token, buildPlatformRichMenuRequest());
  try {
    await uploadRichMenuImage(token, richMenuId, bytes, size.mime);
    await setDefaultRichMenu(token, richMenuId);
  } catch (e) {
    await deleteRichMenu(token, richMenuId).catch(() => undefined);
    throw e;
  }

  const publishedAt = new Date().toISOString();
  await saveState(admin, { rich_menu_id: richMenuId, published_at: publishedAt }, userId);
  if (previous.rich_menu_id && previous.rich_menu_id !== richMenuId) {
    await deleteRichMenu(token, previous.rich_menu_id).catch(() => undefined);
  }
  return { available: true, rich_menu_id: richMenuId, published_at: publishedAt };
}

/**
 * Remove the default menu and delete it on LINE.
 *
 * @param admin - Service-role client.
 * @param token - Channel access token of the platform OA.
 * @param userId - super_admin who pressed unpublish.
 */
export async function unpublishPlatformRichMenu(admin: SupabaseClient, token: string, userId: string | null): Promise<PlatformRichMenuState> {
  const previous = await loadPlatformRichMenu(admin);
  if (!previous.available) throw new PlatformRichMenuError('ระบบยังไม่พร้อม (ยังไม่ได้รัน migration)', 503);
  await clearDefaultRichMenu(token).catch(() => undefined);
  if (previous.rich_menu_id) await deleteRichMenu(token, previous.rich_menu_id).catch(() => undefined);
  await saveState(admin, { rich_menu_id: null, published_at: null }, userId);
  return { available: true, rich_menu_id: null, published_at: null };
}
