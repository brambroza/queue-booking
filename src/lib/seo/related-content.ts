/**
 * Internal links between blog posts and `/solutions/*` pages.
 *
 * Search Console showed most blog posts with no impressions: the only path to
 * them was the `/blog` index. These helpers pick related posts and the matching
 * solution page so every post and solution page links to its neighbours.
 * Pure functions, no data imports, so they are unit-tested on plain fixtures.
 */

/** The subset of a blog post these helpers read. */
export type LinkablePost = {
  slug: string;
  title: string;
  category: string;
  keywords: string[];
  publishedAt: string;
};

/** A solution landing page and the words that mark a post as being about it. */
export type SolutionTopic = {
  path: string;
  label: string;
  /** Lower-case fragments matched against a post's slug and keywords. */
  match: string[];
};

/** Order matters: the first topic that matches a post wins. */
export const SOLUTION_TOPICS: SolutionTopic[] = [
  { path: '/features/queue-display', label: 'จอเรียกคิวหน้าร้านบนทีวี', match: ['queue-display-'] },
  { path: '/solutions/clinic-booking-system', label: 'ระบบนัดหมายคลินิกผ่าน LINE', match: ['clinic', 'คลินิก', 'คนไข้', 'ทันตกรรม'] },
  { path: '/solutions/restaurant-booking-system', label: 'ระบบจองโต๊ะร้านอาหารผ่าน LINE', match: ['restaurant', 'table-booking', 'จองโต๊ะ', 'ร้านอาหาร'] },
  { path: '/solutions/buffet-booking-system', label: 'ระบบจองร้านบุฟเฟ่ต์ผ่าน LINE', match: ['buffet', 'บุฟเฟ่ต์', 'ชาบู'] },
  { path: '/solutions/barbershop-booking-system', label: 'ระบบจองคิวร้านตัดผมผ่าน LINE', match: ['barber', 'ตัดผม', 'ร้านทำผม'] },
  { path: '/solutions/nail-salon-booking-system', label: 'ระบบจองร้านทำเล็บผ่าน LINE', match: ['nail', 'ทำเล็บ', 'เสริมสวย'] },
  { path: '/solutions/badminton-court-booking-system', label: 'ระบบจองสนามแบดผ่าน LINE', match: ['badminton', 'สนามแบด'] },
  { path: '/solutions/tennis-court-booking-system', label: 'ระบบจองสนามเทนนิสผ่าน LINE', match: ['tennis', 'เทนนิส'] },
  { path: '/solutions/bb-gun-field-booking-system', label: 'ระบบจองสนาม BB Gun ผ่าน LINE', match: ['bb-gun', 'bb gun'] },
  { path: '/solutions/fitness-class-booking-system', label: 'ระบบจองคลาสฟิตเนสและโยคะผ่าน LINE', match: ['fitness', 'yoga', 'โยคะ', 'ฟิตเนส'] },
  { path: '/solutions/meeting-room-booking-system', label: 'ระบบจองห้องประชุมผ่าน LINE', match: ['meeting-room', 'coworking', 'ห้องประชุม'] },
  { path: '/features/promptpay-payment', label: 'รับชำระเงิน PromptPay อัตโนมัติผ่าน LINE', match: ['promptpay', 'slip', 'payment', 'สลิป', 'ชำระเงิน'] },
  { path: '/solutions/appointment-booking-system', label: 'ระบบนัดหมายออนไลน์ผ่าน LINE OA', match: ['appointment', 'นัดหมาย', 'no-show', 'reminder'] },
];

/** Fallback when no topic matches: the general LINE booking page. */
export const DEFAULT_SOLUTION: SolutionTopic = {
  path: '/solutions/appointment-booking-system',
  label: 'ระบบนัดหมายออนไลน์ผ่าน LINE OA',
  match: [],
};

/**
 * Text a post is matched on: slug plus keywords, lower-cased.
 * @param post Post to read.
 * @returns One lower-case string.
 */
function haystack(post: LinkablePost): string {
  return [post.slug, ...post.keywords].join(' ').toLowerCase();
}

/**
 * Does this topic describe the post?
 * @param topic Solution topic.
 * @param post Blog post.
 * @returns true when any match fragment appears in the post's slug or keywords.
 */
export function topicMatchesPost(topic: SolutionTopic, post: LinkablePost): boolean {
  const text = haystack(post);
  return topic.match.some((m) => text.includes(m.toLowerCase()));
}

/**
 * The solution page a post should link to.
 * @param post Blog post.
 * @returns First matching topic, else `DEFAULT_SOLUTION`.
 */
export function solutionForPost(post: LinkablePost): SolutionTopic {
  return SOLUTION_TOPICS.find((t) => topicMatchesPost(t, post)) ?? DEFAULT_SOLUTION;
}

/**
 * Relatedness score between two posts.
 * Shared keyword = 3, same category = 2, same solution topic = 2, shared slug word = 1.
 * @param a First post.
 * @param b Second post.
 * @returns Non-negative score; 0 = unrelated.
 */
export function relatedScore(a: LinkablePost, b: LinkablePost): number {
  const kwA = new Set(a.keywords.map((k) => k.toLowerCase()));
  let score = 0;
  for (const k of b.keywords) if (kwA.has(k.toLowerCase())) score += 3;
  if (a.category && a.category === b.category) score += 2;
  if (solutionForPost(a).path === solutionForPost(b).path) score += 2;
  const ignore = new Set(['via', 'line', 'booking', 'queue', 'and', 'the', 'for']);
  const wordsA = new Set(a.slug.split('-').filter((w) => w.length > 2 && !ignore.has(w)));
  for (const w of new Set(b.slug.split('-'))) if (wordsA.has(w)) score += 1;
  return score;
}

/**
 * Posts to show under "บทความที่เกี่ยวข้อง".
 * @param current Post being read.
 * @param posts All posts.
 * @param limit Max posts returned.
 * @returns Highest score first, newer first on ties; never the current post. Pads with the newest posts when too few relate.
 */
export function relatedPosts<T extends LinkablePost>(current: LinkablePost, posts: T[], limit = 3): T[] {
  if (limit <= 0) return [];
  const others = posts.filter((p) => p.slug !== current.slug);
  const byNewest = (x: T, y: T) => y.publishedAt.localeCompare(x.publishedAt);
  const scored = others
    .map((p) => ({ p, s: relatedScore(current, p) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || byNewest(x.p, y.p))
    .map((x) => x.p);
  const picked = scored.slice(0, limit);
  if (picked.length < limit) {
    for (const p of [...others].sort(byNewest)) {
      if (picked.length >= limit) break;
      if (!picked.includes(p)) picked.push(p);
    }
  }
  return picked;
}

/**
 * Posts to list on a solution page.
 * @param path Solution page path, e.g. `/solutions/clinic-booking-system`.
 * @param posts All posts.
 * @param limit Max posts returned.
 * @returns Posts whose topic is this page, newest first; empty for an unknown path.
 */
export function postsForSolution<T extends LinkablePost>(path: string, posts: T[], limit = 4): T[] {
  const topic = SOLUTION_TOPICS.find((t) => t.path === path);
  if (!topic || limit <= 0) return [];
  return posts
    .filter((p) => topicMatchesPost(topic, p))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, limit);
}

/** A `/sandbox-demo/<slug>` page and the words that mark a post as being about that business. */
export type SandboxTopic = {
  /** Scenario slug, the last part of `/sandbox-demo/<slug>`. */
  slug: string;
  /** Lower-case fragments matched against a post's slug and keywords. */
  match: string[];
};

/**
 * One entry per sandbox scenario. Order matters: the first topic that matches a
 * post wins, so narrow topics (beauty clinic) come before broad ones (clinic).
 * `related-content.test.ts` checks the slugs against `SCENARIO_LIST`.
 */
export const SANDBOX_TOPICS: SandboxTopic[] = [
  { slug: 'beauty-clinic', match: ['beauty-clinic'] },
  { slug: 'pet-grooming', match: ['pet-grooming', 'สัตว์เลี้ยง', 'vet-clinic', 'โรงพยาบาลสัตว์'] },
  { slug: 'clinic', match: ['clinic', 'คลินิก', 'คนไข้'] },
  { slug: 'buffet', match: ['buffet', 'บุฟเฟ่ต์', 'ชาบู'] },
  { slug: 'restaurant', match: ['restaurant', 'table-booking', 'จองโต๊ะ'] },
  { slug: 'nail-salon', match: ['nail', 'ทำเล็บ'] },
  { slug: 'salon', match: ['barber', 'ตัดผม', 'ร้านทำผม', 'ซาลอน'] },
  { slug: 'spa-massage', match: ['spa-massage', 'ร้านนวด', 'สปา'] },
  { slug: 'bb-gun-outdoor', match: ['bb-gun', 'bb gun'] },
  { slug: 'sports-court', match: ['badminton', 'tennis', 'golf', 'football', 'สนามแบด', 'เทนนิส', 'กอล์ฟ', 'สนามฟุตบอล', 'ฟุตซอล'] },
  { slug: 'fitness-class', match: ['fitness', 'yoga', 'โยคะ', 'ฟิตเนส'] },
  { slug: 'meeting-room', match: ['meeting-room', 'coworking', 'ห้องประชุม'] },
  { slug: 'car-care', match: ['car-wash', 'car-care', 'ล้างรถ', 'คาร์แคร์'] },
  { slug: 'auto-repair', match: ['auto-repair', 'อู่ซ่อมรถ', 'ซ่อมรถ'] },
  { slug: 'mobile-repair', match: ['mobile-repair', 'ซ่อมมือถือ'] },
  { slug: 'field-service', match: ['field-service', 'ล้างแอร์', 'ช่างติดตั้ง'] },
  { slug: 'government-office', match: ['government', 'ราชการ'] },
  { slug: 'consultation', match: ['consult', 'ที่ปรึกษา'] },
  { slug: 'photo-studio', match: ['photo-studio', 'สตูดิโอถ่ายภาพ'] },
  { slug: 'event-seminar', match: ['event-and', 'event-seminar', 'อีเวนต์', 'สัมมนา'] },
  { slug: 'tutoring-class', match: ['tutor', 'ติวเตอร์', 'คอร์สเรียน'] },
];

/**
 * Does any fragment appear in the post's slug or keywords?
 * @param match Lower-case fragments.
 * @param post Blog post.
 * @returns true on the first hit.
 */
export function postMatches(match: string[], post: LinkablePost): boolean {
  const text = haystack(post);
  return match.some((m) => text.includes(m.toLowerCase()));
}

/**
 * The sandbox page a post should link to.
 * @param post Blog post.
 * @returns First matching topic, or null when the post is not about one business type.
 */
export function sandboxForPost(post: LinkablePost): SandboxTopic | null {
  return SANDBOX_TOPICS.find((t) => postMatches(t.match, post)) ?? null;
}

/**
 * Posts that fit any business: setup guides, basics, payment, queue handling.
 * @param posts All posts.
 * @returns Posts no sandbox topic claims, oldest first so the order is stable when a post is added.
 */
export function generalPosts<T extends LinkablePost>(posts: T[]): T[] {
  return posts
    .filter((p) => sandboxForPost(p) === null)
    .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.slug.localeCompare(b.slug));
}

/**
 * Small stable hash, so each page starts at a different place in the general list.
 * @param key Page key, e.g. its path.
 * @returns Non-negative integer.
 */
export function stableIndex(key: string): number {
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % 1_000_003;
  return hash;
}

/**
 * Posts to list on any landing page: the ones about its topic first, then
 * general guides. Each page starts the general list at its own offset, so the
 * guides get links from many pages instead of every page linking the same three.
 * @param key Stable key of the page, e.g. its path.
 * @param match Fragments that mark a post as being about this page; empty = general only.
 * @param posts All posts.
 * @param limit Max posts returned.
 * @returns Topic posts newest first, padded with general posts; no duplicates.
 */
export function postsForTopic<T extends LinkablePost>(key: string, match: string[], posts: T[], limit = 3): T[] {
  if (limit <= 0) return [];
  const picked = match.length
    ? posts.filter((p) => postMatches(match, p)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, limit)
    : [];
  const pool = generalPosts(posts).filter((p) => !picked.includes(p));
  const start = pool.length ? stableIndex(key) % pool.length : 0;
  for (let i = 0; i < pool.length && picked.length < limit; i += 1) {
    picked.push(pool[(start + i) % pool.length]);
  }
  return picked;
}

/**
 * Posts to list on a sandbox page.
 * @param slug Scenario slug.
 * @param posts All posts.
 * @param limit Max posts returned.
 * @returns Posts about that business, padded with general guides.
 */
export function postsForSandbox<T extends LinkablePost>(slug: string, posts: T[], limit = 3): T[] {
  const topic = SANDBOX_TOPICS.find((t) => t.slug === slug);
  return postsForTopic(`/sandbox-demo/${slug}`, topic?.match ?? [], posts, limit);
}

/**
 * Posts to list on a solution or feature page, always `limit` long when enough posts exist.
 * @param path Page path, e.g. `/solutions/tennis-court-booking-system`.
 * @param posts All posts.
 * @param limit Max posts returned.
 * @returns Posts about the page, padded with general guides.
 */
export function postsForLanding<T extends LinkablePost>(path: string, posts: T[], limit = 3): T[] {
  const topic = SOLUTION_TOPICS.find((t) => t.path === path);
  return postsForTopic(path, topic?.match ?? [], posts, limit);
}
