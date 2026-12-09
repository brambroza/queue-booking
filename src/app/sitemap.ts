import type { MetadataRoute } from 'next';
import { useCases } from '@/components/public/content';
import { isMergedUseCase } from '@/lib/seo/use-case-redirects';
import { blogPosts } from '@/components/public/blog-content';
import { blogPostsEn } from '@/components/public/blog-content-en';
import { ENGLISH_PAGES_INDEXABLE } from '@/lib/seo/english-pages';
import { SCENARIO_LIST } from '@/lib/demo/scenarios';
import { SANDBOX_CONTENT_UPDATED, SANDBOX_INDEX_PATH, sandboxPath } from '@/lib/demo/scenarios/seo';

/** Last real content change of the static marketing pages. */
const STATIC_PAGES_UPDATED = '2026-11-10';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL || 'https://queuebooking.com';
  // A fixed date, not the request time: a lastmod that changes on every fetch
  // tells Google nothing and it stops trusting the field. Bump on real copy changes.
  const now = new Date(`${STATIC_PAGES_UPDATED}T00:00:00+07:00`);
  const defaultDate = now.toISOString().slice(0, 10);

  const staticPages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/pricing`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/contact`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${base}/use-cases`, lastModified: now, changeFrequency: 'weekly', priority: 0.85 },
    { url: `${base}/features/promptpay-payment`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/features/queue-display`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/blog`, lastModified: now, changeFrequency: 'weekly', priority: 0.85 },
    { url: `${base}/solutions/restaurant-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/barbershop-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/clinic-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/badminton-court-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/tennis-court-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/bb-gun-field-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/buffet-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/nail-salon-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/fitness-class-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/meeting-room-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/solutions/appointment-booking-system`, lastModified: now, changeFrequency: 'weekly', priority: 0.85 },
    // /login and /register are intentionally absent: both pages set
    // robots: { index: false }, so submitting them produces
    // "Submitted URL marked noindex" errors in Search Console.
  ];

  // Merged use cases redirect to /solutions/*; a redirecting URL must not be in the sitemap.
  const ownUseCases = useCases.filter((u) => !isMergedUseCase(u.slug));
  const useCasePages: MetadataRoute.Sitemap = ownUseCases.map((u) => ({
    url: `${base}/use-cases/${u.slug}`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.75,
  }));
  const useCasePagesEn: MetadataRoute.Sitemap = ownUseCases.map((u) => ({
    url: `${base}/en/use-cases/${u.slug}`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  const blogPages: MetadataRoute.Sitemap = blogPosts.map((p) => ({
    url: `${base}/blog/${p.slug}`,
    lastModified: new Date(`${p.updatedAt || p.publishedAt || defaultDate}T00:00:00+07:00`),
    changeFrequency: 'monthly',
    priority: 0.72,
  }));
  // Built from the English list, not the Thai one: not every Thai post has a
  // translation, and listing a missing one submits a 404 to Search Console.
  const blogPagesEn: MetadataRoute.Sitemap = blogPostsEn.map((p) => ({
    url: `${base}/en/blog/${p.slug}`,
    lastModified: new Date(`${p.updatedAt || p.publishedAt || defaultDate}T00:00:00+07:00`),
    changeFrequency: 'monthly',
    priority: 0.68,
  }));

  const sandboxUpdated = new Date(`${SANDBOX_CONTENT_UPDATED}T00:00:00+07:00`);
  const sandboxPages: MetadataRoute.Sitemap = [
    { url: `${base}${SANDBOX_INDEX_PATH}`, lastModified: sandboxUpdated, changeFrequency: 'weekly', priority: 0.85 },
    ...SCENARIO_LIST.map((s) => ({
      url: `${base}${sandboxPath(s)}`,
      lastModified: sandboxUpdated,
      changeFrequency: 'monthly' as const,
      priority: 0.75,
    })),
  ];

  // English pages are noindex while ENGLISH_PAGES_INDEXABLE is off; listing them
  // would submit noindexed URLs ("Submitted URL marked noindex").
  const englishPages: MetadataRoute.Sitemap = ENGLISH_PAGES_INDEXABLE
    ? [
        { url: `${base}/en`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
        { url: `${base}/en/pricing`, lastModified: now, changeFrequency: 'weekly', priority: 0.82 },
        { url: `${base}/en/contact`, lastModified: now, changeFrequency: 'monthly', priority: 0.75 },
        { url: `${base}/en/use-cases`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
        { url: `${base}/en/blog`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
        ...useCasePagesEn,
        ...blogPagesEn,
      ]
    : [];

  return [...staticPages, ...sandboxPages, ...useCasePages, ...blogPages, ...englishPages];
}
