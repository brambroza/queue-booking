/**
 * `/use-cases/<slug>` pages that were merged into a `/solutions/*` page.
 *
 * Both pages answered the same search ("ระบบจองคิวร้านตัดผม" and so on) and the
 * use-case page was the thin one, so Google kept it out of the index. The
 * use-case URL now answers 308 to the solution page.
 *
 * This file is read by `next.config.ts`, so it must stay free of `@/` imports.
 */
export const USE_CASE_REDIRECTS: Readonly<Record<string, string>> = {
  'barber-shop': '/solutions/barbershop-booking-system',
  clinic: '/solutions/clinic-booking-system',
  'nail-salon': '/solutions/nail-salon-booking-system',
  restaurant: '/solutions/restaurant-booking-system',
  buffet: '/solutions/buffet-booking-system',
  'meeting-room': '/solutions/meeting-room-booking-system',
};

/**
 * Solution page a use-case slug was merged into.
 * @param slug Use-case slug, e.g. `clinic`.
 * @returns The solution path, or null when the use case keeps its own page.
 */
export function mergedUseCaseTarget(slug: string): string | null {
  return Object.prototype.hasOwnProperty.call(USE_CASE_REDIRECTS, slug) ? USE_CASE_REDIRECTS[slug] : null;
}

/**
 * Whether a use-case slug no longer has its own page.
 * @param slug Use-case slug.
 */
export function isMergedUseCase(slug: string): boolean {
  return mergedUseCaseTarget(slug) !== null;
}

/**
 * Link target for a use case: the solution page when merged, else its own page.
 * Use this for every internal link so no link goes through a redirect.
 * @param slug Use-case slug.
 */
export function getUseCaseHref(slug: string): string {
  return mergedUseCaseTarget(slug) ?? `/use-cases/${slug}`;
}

/** One entry of the Next.js `redirects()` config. */
export type UseCaseRedirectRule = { source: string; destination: string; permanent: true };

/**
 * Redirect rules for `next.config.ts`: the Thai and the English use-case URL of
 * every merged slug go to the Thai solution page with a permanent (308) redirect.
 */
export function useCaseRedirectRules(): UseCaseRedirectRule[] {
  return Object.entries(USE_CASE_REDIRECTS).flatMap(([slug, destination]) => [
    { source: `/use-cases/${slug}`, destination, permanent: true as const },
    { source: `/en/use-cases/${slug}`, destination, permanent: true as const },
  ]);
}
