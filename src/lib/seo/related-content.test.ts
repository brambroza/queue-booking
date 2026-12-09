import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOLUTION,
  postsForSolution,
  relatedPosts,
  relatedScore,
  solutionForPost,
  type LinkablePost,
} from './related-content';

const post = (slug: string, keywords: string[], category = 'Guide', publishedAt = '2026-10-01'): LinkablePost => ({
  slug,
  title: slug,
  category,
  keywords,
  publishedAt,
});

const clinic = post('clinic-appointment-booking-via-line', ['ระบบนัดหมายคลินิก', 'จองคิวคลินิก'], 'Clinic', '2026-10-13');
const dental = post('dental-clinic-reminder', ['ระบบนัดหมายคลินิกทันตกรรม', 'จองคิวคลินิก'], 'Clinic', '2026-11-01');
const table = post('line-table-booking', ['ระบบจองโต๊ะ', 'ร้านอาหาร'], 'Restaurant', '2026-05-21');
const barber = post('barber-shop-flow', ['ระบบจองคิวร้านตัดผม'], 'Barber', '2026-05-16');
const generic = post('what-is-line-queue-booking-system', ['ระบบจองคิวผ่าน line'], 'Guide', '2026-10-01');
const all = [clinic, dental, table, barber, generic];

describe('solutionForPost', () => {
  it('maps a clinic post to the clinic page', () => {
    expect(solutionForPost(clinic).path).toBe('/solutions/clinic-booking-system');
  });
  it('maps a table booking post to the restaurant page', () => {
    expect(solutionForPost(table).path).toBe('/solutions/restaurant-booking-system');
  });
  it('falls back to the default page', () => {
    expect(solutionForPost(generic)).toBe(DEFAULT_SOLUTION);
  });
});

describe('relatedScore', () => {
  it('scores shared keyword + category + topic', () => {
    expect(relatedScore(clinic, dental)).toBeGreaterThanOrEqual(7);
  });
  it('is zero for unrelated posts', () => {
    expect(relatedScore(clinic, barber)).toBe(0);
  });
});

describe('relatedPosts', () => {
  it('never returns the current post and puts the closest first', () => {
    const r = relatedPosts(clinic, all, 3);
    expect(r).not.toContain(clinic);
    expect(r[0]).toBe(dental);
    expect(r).toHaveLength(3);
  });
  it('pads with newest posts when few relate', () => {
    const r = relatedPosts(barber, all, 2);
    expect(r).toHaveLength(2);
    expect(r[0]).toBe(dental);
  });
  it('returns nothing for limit 0', () => {
    expect(relatedPosts(clinic, all, 0)).toEqual([]);
  });
});

describe('postsForSolution', () => {
  it('lists matching posts newest first', () => {
    expect(postsForSolution('/solutions/clinic-booking-system', all)).toEqual([dental, clinic]);
  });
  it('returns empty for an unknown path', () => {
    expect(postsForSolution('/nope', all)).toEqual([]);
  });
});

describe('landing page links (real posts)', async () => {
  const { blogPosts } = await import('@/components/public/blog-content');
  const { SCENARIO_LIST } = await import('@/lib/demo/scenarios');
  const { USE_CASE_DETAILS } = await import('@/components/public/use-case-details');
  const { SANDBOX_TOPICS, SOLUTION_TOPICS, postsForLanding, postsForSandbox, postsForTopic, sandboxForPost, stableIndex } = await import('./related-content');

  it('has one sandbox topic per scenario', () => {
    expect(SANDBOX_TOPICS.map((t) => t.slug).sort()).toEqual(SCENARIO_LIST.map((s) => s.slug).sort());
  });
  it('gives every landing page three different posts', () => {
    const lists = [
      ...SOLUTION_TOPICS.map((t) => postsForLanding(t.path, blogPosts, 3)),
      ...SANDBOX_TOPICS.map((t) => postsForSandbox(t.slug, blogPosts, 3)),
      ...USE_CASE_DETAILS.map((d) => postsForTopic(`/use-cases/${d.slug}`, d.blogMatch, blogPosts, 3)),
    ];
    for (const list of lists) {
      expect(list).toHaveLength(3);
      expect(new Set(list.map((p) => p.slug)).size).toBe(3);
    }
  });
  it('links every post from at least one landing page', () => {
    const linked = new Set<string>();
    for (const t of SOLUTION_TOPICS) postsForLanding(t.path, blogPosts, 3).forEach((p) => linked.add(p.slug));
    for (const t of SANDBOX_TOPICS) postsForSandbox(t.slug, blogPosts, 3).forEach((p) => linked.add(p.slug));
    for (const d of USE_CASE_DETAILS) postsForTopic(`/use-cases/${d.slug}`, d.blogMatch, blogPosts, 3).forEach((p) => linked.add(p.slug));
    expect(blogPosts.filter((p) => !linked.has(p.slug)).map((p) => p.slug)).toEqual([]);
  });
  it('puts the posts about the page first', () => {
    const [first] = postsForSandbox('spa-massage', blogPosts, 3);
    expect(first.slug).toContain('spa');
  });
  it('maps a post to the demo of its own business, not a look-alike', () => {
    const bySlug = (slug: string) => blogPosts.find((p) => p.slug === slug)!;
    expect(sandboxForPost(bySlug('nail-salon-beauty-booking-via-line'))?.slug).toBe('nail-salon');
    expect(sandboxForPost(bySlug('clinic-appointment-booking-via-line'))?.slug).toBe('clinic');
    expect(sandboxForPost(bySlug('reduce-repetitive-line-oa-chat-with-auto-queue-booking'))).toBeNull();
  });
  it('picks the same padding for the same page every time', () => {
    expect(stableIndex('/sandbox-demo/clinic')).toBe(stableIndex('/sandbox-demo/clinic'));
  });
});
