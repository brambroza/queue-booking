import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import { Box, Button, Chip, Container, Divider, Paper, Stack, Typography } from '@mui/material';
import { LandingNavbar } from '@/components/public/landing-navbar';
import { LandingFooter } from '@/components/public/landing-footer';
import { allBlogImages, blogPosts, getBlogBySlug, type BlogImage } from '@/components/public/blog-content';
import { getBlogBySlugEn } from '@/components/public/blog-content-en';
import { BlogReadNext } from '@/components/public/related-articles';
import { formatDateDMY } from '@/lib/utils/date-format';
import { thaiAlternates } from '@/lib/seo/english-pages';
import { clampDescription, fitTitle, shortPostTitle } from '@/lib/seo/page-title';

type Params = { slug: string };

/**
 * One image with its caption, inside the article flow.
 * @param image Image to show.
 * @param priority Load right away (the cover).
 */
function ArticleFigure({ image, priority = false }: { image: BlogImage; priority?: boolean }) {
  return (
    <Box component="figure" sx={{ m: 0, ...(image.narrow ? { maxWidth: 360, mx: 'auto' } : {}) }}>
      <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden', lineHeight: 0 }}>
        <Image
          src={image.src}
          alt={image.alt}
          width={1600}
          height={image.narrow ? 2844 : 900}
          priority={priority}
          sizes="(max-width: 900px) 100vw, 860px"
          style={{ width: '100%', height: 'auto', display: 'block' }}
        />
      </Box>
      <Typography component="figcaption" variant="body2" color="text.secondary" sx={{ mt: 1, lineHeight: 1.65 }}>
        {image.caption}
      </Typography>
    </Box>
  );
}

export function generateStaticParams() {
  return blogPosts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogBySlug(slug);
  if (!post) return {};
  // Point hreflang at the English page only when it exists; a missing
  // translation used to send crawlers to a 404.
  const hasEn = getBlogBySlugEn(post.slug) !== null;
  const shareImage = allBlogImages(post)[0];
  // Search results cut long titles; the H1 on the page keeps the full one.
  const seoTitle = shortPostTitle(post.title, post.seoTitle);
  const description = clampDescription(post.description);
  return {
    title: fitTitle(seoTitle),
    description,
    keywords: post.keywords,
    alternates: thaiAlternates(`/blog/${post.slug}`, hasEn ? `/en/blog/${post.slug}` : undefined),
    openGraph: {
      title: seoTitle,
      description,
      url: `/blog/${post.slug}`,
      type: 'article',
      locale: 'th_TH',
      publishedTime: `${post.publishedAt}T00:00:00+07:00`,
      modifiedTime: `${post.updatedAt ?? post.publishedAt}T00:00:00+07:00`,
      ...(shareImage ? { images: [{ url: shareImage.src, alt: shareImage.alt }] } : {}),
    },
  };
}

export default async function BlogDetailPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const post = getBlogBySlug(slug);
  if (!post) notFound();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://queuebooking.com';
  const images = allBlogImages(post);
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.description,
    datePublished: `${post.publishedAt}T00:00:00+07:00`,
    dateModified: `${post.updatedAt ?? post.publishedAt}T00:00:00+07:00`,
    inLanguage: 'th-TH',
    keywords: post.keywords.join(', '),
    articleSection: post.category,
    ...(images.length ? { image: images.map((img) => `${appUrl}${img.src}`) } : {}),
    ...(post.sources?.length ? { citation: post.sources.map((source) => source.url) } : {}),
    author: {
      '@type': 'Organization',
      name: 'QueueBooking LINE',
    },
    publisher: {
      '@type': 'Organization',
      name: 'QueueBooking LINE',
    },
    mainEntityOfPage: `${appUrl}/blog/${post.slug}`,
  };
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${appUrl}/` },
      { '@type': 'ListItem', position: 2, name: 'บทความ', item: `${appUrl}/blog` },
      { '@type': 'ListItem', position: 3, name: post.title, item: `${appUrl}/blog/${post.slug}` },
    ],
  };
  const faqSchema = post.faqs?.length
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: post.faqs.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      }
    : null;

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />
      {faqSchema ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
      ) : null}
      <LandingNavbar />
      <Container maxWidth="md" sx={{ py: 8 }}>
        <Stack spacing={1}>
          <Chip label={post.category} size="small" sx={{ width: 'fit-content' }} />
          <Typography variant="h3" component="h1" fontWeight={800}>{post.title}</Typography>
          <Typography color="text.secondary">
            {formatDateDMY(post.publishedAt)}
            {post.updatedAt && post.updatedAt !== post.publishedAt
              ? ` • ปรับปรุง ${formatDateDMY(post.updatedAt)}`
              : ''}
            {' '}• เวลาอ่านประมาณ {post.readingMinutes} นาที
          </Typography>
        </Stack>
        <Divider sx={{ my: 3 }} />

        {post.cover ? (
          <Box sx={{ mb: 4 }}>
            <ArticleFigure image={post.cover} priority />
          </Box>
        ) : null}

        {post.summary ? (
          <Paper
            elevation={0}
            sx={{ p: { xs: 2, md: 2.5 }, mb: 4, borderRadius: 2, bgcolor: '#f3faf5', border: '1px solid #cfe8d6' }}
          >
            <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 0.5 }}>สรุปสั้น</Typography>
            <Typography>{post.summary}</Typography>
          </Paper>
        ) : null}

        <Stack spacing={3}>
          {post.sections.map((s) => (
            <Box key={s.heading}>
              <Typography variant="h5" component="h2" fontWeight={700} sx={{ mb: 1.2 }}>{s.heading}</Typography>
              <Stack spacing={1.2}>
                {s.body.map((p) => (
                  <Typography key={p} color="text.secondary">{p}</Typography>
                ))}
              </Stack>
              {s.images?.length ? (
                <Stack spacing={2.5} sx={{ mt: 2 }}>
                  {s.images.map((img) => (
                    <ArticleFigure key={img.src} image={img} />
                  ))}
                </Stack>
              ) : null}
            </Box>
          ))}
        </Stack>

        {post.assets?.pdfUrl || (post.assets?.images?.length ?? 0) > 0 ? (
          <Paper
            sx={{
              mt: 4,
              p: { xs: 2, md: 3 },
              borderRadius: 2,
              border: '1px solid',
              borderColor: 'divider',
              background: 'linear-gradient(135deg,#fff 0%,#f8fbf8 100%)',
            }}
          >
            <Typography variant="h5" fontWeight={800}>ไฟล์แนบและภาพตัวอย่างการตั้งค่า</Typography>
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              ใช้ภาพตัวอย่างตรวจเทียบค่าหน้าจอจริงก่อนกด Verify/Publish
            </Typography>

            {post.assets?.pdfUrl ? (
              <Button
                component={Link}
                href={post.assets.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="contained"
                sx={{ mt: 2 }}
              >
                {post.assets.pdfLabel ?? 'ดาวน์โหลดไฟล์ PDF'}
              </Button>
            ) : null}

            <Stack spacing={2} sx={{ mt: 2.5 }}>
              {post.assets?.images?.map((img) => (
                <Box
                  key={img.src}
                  sx={{
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 2,
                    overflow: 'hidden',
                    bgcolor: '#fcfdfc',
                  }}
                >
                  <Box sx={{ p: { xs: 1.2, md: 1.8 } }}>
                    <Box
                      sx={{
                        border: '1px solid',
                        borderColor: '#e6ece8',
                        borderRadius: 1.5,
                        overflow: 'hidden',
                        bgcolor: '#fff',
                      }}
                    >
                      <Image
                        src={img.src}
                        alt={img.alt}
                        width={1600}
                        height={1200}
                        style={{ width: '100%', height: 'auto', display: 'block' }}
                      />
                    </Box>
                  </Box>
                  <Box sx={{ px: { xs: 1.2, md: 1.8 }, pb: { xs: 1.2, md: 1.6 }, pt: 0.2 }}>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.65 }}>
                      {img.caption}
                    </Typography>
                  </Box>
                </Box>
              ))}
            </Stack>
          </Paper>
        ) : null}

        {post.faqs?.length ? (
          <Box sx={{ mt: 5 }}>
            <Typography variant="h5" component="h2" fontWeight={700} sx={{ mb: 2 }}>คำถามที่พบบ่อย</Typography>
            <Stack spacing={2}>
              {post.faqs.map((f) => (
                <Box key={f.q}>
                  <Typography variant="h6" component="h3" fontWeight={700} sx={{ fontSize: '1.05rem' }}>{f.q}</Typography>
                  <Typography color="text.secondary" sx={{ mt: 0.5 }}>{f.a}</Typography>
                </Box>
              ))}
            </Stack>
          </Box>
        ) : null}

        {post.sources?.length ? (
          <Box sx={{ mt: 5 }}>
            <Typography variant="h6" component="h2" fontWeight={700}>แหล่งอ้างอิง</Typography>
            <Box component="ul" sx={{ mt: 1, mb: 0, pl: 3 }}>
              {post.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>{source.label}</a>
                </li>
              ))}
            </Box>
          </Box>
        ) : null}

        <BlogReadNext post={post} />

        <Box sx={{ mt: 4 }}>
          <Typography>
            <Link href="/register">เริ่มใช้งานฟรี</Link> หรือ <Link href="/contact">ปรึกษาทีมงาน</Link>
          </Typography>
          <Typography sx={{ mt: 1 }}>
            <Link href="/blog">← กลับไปหน้าบทความทั้งหมด</Link>
          </Typography>
        </Box>
      </Container>
      <LandingFooter />
    </main>
  );
}
