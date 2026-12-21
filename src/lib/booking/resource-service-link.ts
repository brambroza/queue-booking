/**
 * Optional resource ↔ service link.
 *
 * `booking_resources.service_ids` lists the services a resource can serve
 * (a yoga teacher serves "คลาสโยคะ", a massage room serves "นวดไทย").
 * NULL or an empty list means "serves everything", which keeps every shop that
 * never touched the setting working exactly as before.
 */

import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

export type ServiceLinked = { service_ids?: string[] | null };

/**
 * True when the resource may be booked for the given service.
 * Unlinked resources (no `service_ids`) serve every service; an empty
 * `serviceId` (no service chosen yet) also passes so pickers never go blank.
 */
export function resourceServesService(resource: ServiceLinked, serviceId?: string | null): boolean {
  const ids = resource.service_ids ?? [];
  if (ids.length === 0 || !serviceId) return true;
  return ids.includes(serviceId);
}

/** Keep only resources that can serve `serviceId`; identity when no service is chosen. */
export function filterResourcesForService<T extends ServiceLinked>(resources: T[], serviceId?: string | null): T[] {
  if (!serviceId) return resources;
  return resources.filter((r) => resourceServesService(r, serviceId));
}

/**
 * Customer-facing message when a resource is picked for a service it does not serve.
 * @param resourceLabel - Label of the resource type (used in the Thai sentence only).
 * @param lang - Display language (default Thai).
 */
export function resourceServiceMismatchMessage(resourceLabel: string, lang: Lang = 'th'): string {
  return serverT(lang, 'api.resource_service_mismatch', { label: resourceLabel });
}
