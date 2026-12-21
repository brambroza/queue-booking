import type { Metadata } from 'next';
import { RichMenuBuilder } from '@/components/rich-menu/rich-menu-builder';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';

/** Tab title in the language of the request. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: serverT(await getRequestLang(), 'portalSettings.page.rich_menu_title') };
}

/** Rich Menu master template builder. */
export default function RichMenuPage() {
  return <RichMenuBuilder />;
}
