import Link from 'next/link';
import { Box, Card, CardContent, Container, Grid, Stack, Typography } from '@mui/material';
import { blogPosts, type BlogPost } from '@/components/public/blog-content';
import { postsForLanding, postsForSandbox, postsForTopic, relatedPosts, sandboxForPost, solutionForPost } from '@/lib/seo/related-content';
import { scenarioBySlug } from '@/lib/demo/scenarios';
import { SANDBOX_INDEX_PATH, sandboxPath } from '@/lib/demo/scenarios/seo';

const cardSx = { height: '100%', borderRadius: 2, border: '1px solid', borderColor: 'divider', boxShadow: 'none' } as const;

/**
 * Grid of post cards linking to `/blog/<slug>`.
 * @param props.posts Posts to show.
 */
function PostCards({ posts }: { posts: BlogPost[] }) {
  return (
    <Grid container spacing={1.5}>
      {posts.map((p) => (
        <Grid key={p.slug} size={{ xs: 12, sm: 6, md: posts.length >= 3 ? 4 : 6 }}>
          <Card sx={cardSx}>
            <CardContent>
              <Typography variant="caption" color="text.secondary">{p.category}</Typography>
              <Typography component={Link} href={`/blog/${p.slug}`} sx={{ display: 'block', mt: 0.5, fontWeight: 700, color: 'text.primary', textDecoration: 'none', '&:hover': { color: '#0a7043', textDecoration: 'underline' } }}>
                {p.title}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.8 }}>{p.description}</Typography>
            </CardContent>
          </Card>
        </Grid>
      ))}
    </Grid>
  );
}

/**
 * Section wrapper shared by every "บทความที่เกี่ยวข้อง" block on a landing page.
 * @param props.posts Posts to show; an empty list renders nothing.
 * @param props.heading Section heading.
 */
function ArticlesSection({ posts, heading = 'บทความที่เกี่ยวข้อง' }: { posts: BlogPost[]; heading?: string }) {
  if (posts.length === 0) return null;
  return (
    <Container maxWidth="lg" sx={{ py: 7 }}>
      <Typography variant="h4" component="h2" sx={{ fontWeight: 800, mb: 2 }}>
        {heading}
      </Typography>
      <PostCards posts={posts} />
    </Container>
  );
}

/**
 * "บทความที่เกี่ยวข้อง" block for a solution or feature page: posts about the
 * page first, then general guides, always three when enough posts exist.
 * @param props.path Path of the page, e.g. `/solutions/clinic-booking-system`.
 */
export function SolutionRelatedArticles({ path }: { path: string }) {
  return <ArticlesSection posts={postsForLanding(path, blogPosts, 3)} />;
}

/**
 * "บทความที่เกี่ยวข้อง" block for a `/sandbox-demo/<slug>` page.
 * @param props.slug Scenario slug.
 */
export function SandboxRelatedArticles({ slug }: { slug: string }) {
  return <ArticlesSection posts={postsForSandbox(slug, blogPosts, 3)} />;
}

/**
 * "บทความที่เกี่ยวข้อง" block for any other page that names its own topic words.
 * @param props.pageKey Stable key of the page (its path).
 * @param props.match Fragments that mark a post as being about this page.
 * @param props.limit Number of posts.
 */
export function TopicRelatedArticles({ pageKey, match, limit = 3 }: { pageKey: string; match: string[]; limit?: number }) {
  return <ArticlesSection posts={postsForTopic(pageKey, match, blogPosts, limit)} />;
}

/**
 * "อ่านต่อ" block under a blog post: the matching solution page, the matching demo page and three related posts.
 * @param props.post Post being read.
 */
export function BlogReadNext({ post }: { post: BlogPost }) {
  const solution = solutionForPost(post);
  const posts = relatedPosts(post, blogPosts, 3);
  // Demo page of the business the post is about; posts about no single business get the picker.
  const scenario = scenarioBySlug(sandboxForPost(post)?.slug ?? '');
  const demo = scenario
    ? { href: sandboxPath(scenario), label: `ลองเล่นเดโม${scenario.label}` }
    : { href: SANDBOX_INDEX_PATH, label: 'ลองเล่นเดโม 21 ประเภทธุรกิจ' };
  return (
    <Box sx={{ mt: 5 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} sx={{ p: 2, mb: 3, borderRadius: 2, bgcolor: '#F2F8F4', border: '1px solid #DDEBDD' }}>
        <Typography fontWeight={700}>ดูระบบที่ใช้ในบทความนี้:</Typography>
        <Typography component={Link} href={solution.path} sx={{ color: '#0a7043', fontWeight: 700 }}>
          {solution.label}
        </Typography>
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} sx={{ p: 2, mt: -2, mb: 3, borderRadius: 2, border: '1px solid #DDEBDD' }}>
        <Typography fontWeight={700}>ทดลองก่อนสมัคร ไม่ต้องลงทะเบียน:</Typography>
        <Typography component={Link} href={demo.href} sx={{ color: '#0a7043', fontWeight: 700 }}>
          {demo.label}
        </Typography>
      </Stack>
      <Typography variant="h5" component="h2" sx={{ fontWeight: 800, mb: 2 }}>
        บทความที่เกี่ยวข้อง
      </Typography>
      <PostCards posts={posts} />
    </Box>
  );
}
