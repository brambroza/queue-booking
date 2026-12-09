import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { Box, Button, Card, CardContent, Container, Grid, Stack, Typography } from '@mui/material';
import { LandingNavbar } from '@/components/public/landing-navbar';
import { LandingFooter } from '@/components/public/landing-footer';
import { FaqSection } from '@/components/public/faq-section';
import { TopicRelatedArticles } from '@/components/public/related-articles';
import { useCases } from '@/components/public/content';
import { getUseCaseDetail, buildUseCaseFaqJsonLd } from '@/components/public/use-case-details';
import { scenarioBySlug } from '@/lib/demo/scenarios';
import { jsonLdScript, sandboxPath } from '@/lib/demo/scenarios/seo';
import { thaiAlternates } from '@/lib/seo/english-pages';
import { clampDescription, fitTitle } from '@/lib/seo/page-title';
import { isMergedUseCase, mergedUseCaseTarget, getUseCaseHref } from '@/lib/seo/use-case-redirects';

type Params = { slug: string };

const sectionCardSx = { borderRadius: 2, border: '1px solid #dce6df', boxShadow: 'none', height: '100%' } as const;

/** Only use cases that keep their own page are built; merged ones redirect (next.config.ts). */
export function generateStaticParams() {
  return useCases.filter((u) => !isMergedUseCase(u.slug)).map((u) => ({ slug: u.slug }));
}

/**
 * Title and description of one use-case page, kept inside the search-result width.
 * @param props.params Route params.
 */
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const found = useCases.find((u) => u.slug === slug);
  if (!found || isMergedUseCase(slug)) return {};
  const detail = getUseCaseDetail(slug);
  const title = fitTitle(detail?.seoTitle ?? `ระบบจองคิว${found.title}ผ่าน LINE`);
  const description = clampDescription(detail?.description ?? `${found.title}: ${found.summary}`);
  return {
    title,
    description,
    alternates: thaiAlternates(`/use-cases/${found.slug}`, `/en/use-cases/${found.slug}`),
    openGraph: { title, description, url: `/use-cases/${found.slug}`, type: 'article' },
  };
}

/**
 * Heading of a content section.
 * @param props.children Heading text.
 */
function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="h5" component="h2" fontWeight={800} sx={{ mt: 5, mb: 2 }}>
      {children}
    </Typography>
  );
}

/**
 * `/use-cases/<slug>`: how one kind of business sets up and runs LINE queue booking.
 * @param props.params Route params.
 */
export default async function UseCaseDetailPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  // Safety net for the redirect in next.config.ts.
  const merged = mergedUseCaseTarget(slug);
  if (merged) permanentRedirect(merged);
  const item = useCases.find((u) => u.slug === slug);
  if (!item) notFound();
  const detail = getUseCaseDetail(item.slug);
  const Icon = item.icon;
  const sandbox = detail?.sandboxSlug ? scenarioBySlug(detail.sandboxSlug) ?? null : null;
  const others = useCases.filter((u) => u.slug !== item.slug);

  return (
    <main>
      {detail && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(buildUseCaseFaqJsonLd(detail)) }} />
      )}
      <LandingNavbar />
      <Container maxWidth="lg" sx={{ pt: 8, pb: 2 }}>
        <Stack direction="row" spacing={1.2} alignItems="center" sx={{ mb: 2 }}>
          <Box sx={{ width: 44, height: 44, borderRadius: 1, bgcolor: '#eaf3de', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Icon sx={{ color: '#12a862' }} />
          </Box>
          <div>
            <Typography variant="h4" component="h1" fontWeight={800}>{detail?.heading ?? item.title}</Typography>
            <Typography color="text.secondary">รูปแบบคิวที่แนะนำ: {item.mode}</Typography>
          </div>
        </Stack>

        <Card sx={{ borderRadius: 2, border: '1px solid #dce6df', boxShadow: 'none' }}>
          <CardContent>
            <Typography variant="body1" sx={{ fontSize: 17, lineHeight: 1.8 }}>{detail?.answer ?? item.summary}</Typography>
            <Typography fontWeight={700} sx={{ mt: 2 }}>ตัวอย่างบริการที่ตั้งได้</Typography>
            <Stack spacing={0.8} sx={{ mt: 1 }}>
              {item.services.map((s) => (
                <Typography key={s}>• {s}</Typography>
              ))}
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.2} sx={{ mt: 3 }}>
              <Button component={Link} href="/register" variant="contained">เริ่มใช้งานฟรี</Button>
              {sandbox && <Button component={Link} href={sandboxPath(sandbox)} variant="outlined">ลองเล่นเดโม{sandbox.label}</Button>}
              <Button component={Link} href="/contact" variant="outlined">ปรึกษาทีมงาน</Button>
            </Stack>
          </CardContent>
        </Card>

        {detail && (
          <>
            <SectionHeading>ปัญหาคิวที่{item.title}เจอบ่อย</SectionHeading>
            <Grid container spacing={1.5}>
              {detail.problems.map((p) => (
                <Grid key={p.title} size={{ xs: 12, md: 4 }}>
                  <Card sx={sectionCardSx}>
                    <CardContent>
                      <Typography component="h3" fontWeight={700}>{p.title}</Typography>
                      <Typography color="text.secondary" sx={{ mt: 0.8 }}>{p.body}</Typography>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>

            <SectionHeading>วิธีตั้งค่าระบบจองคิวสำหรับ{item.title}</SectionHeading>
            <Grid container spacing={1.5}>
              {detail.setup.map((step, i) => (
                <Grid key={step.title} size={{ xs: 12, md: 6 }}>
                  <Card sx={sectionCardSx}>
                    <CardContent>
                      <Typography variant="caption" sx={{ color: '#0a7043', fontWeight: 700 }}>ขั้นที่ {i + 1}</Typography>
                      <Typography component="h3" fontWeight={700} sx={{ mt: 0.3 }}>{step.title}</Typography>
                      <Typography color="text.secondary" sx={{ mt: 0.8 }}>{step.body}</Typography>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>

            <SectionHeading>หนึ่งวันของ{item.title}เมื่อใช้ระบบ</SectionHeading>
            <Stack component="ol" spacing={1} sx={{ pl: 3, m: 0 }}>
              {detail.day.map((line) => (
                <Typography key={line} component="li">{line}</Typography>
              ))}
            </Stack>

            <SectionHeading>สิ่งที่ระบบยังไม่ทำ</SectionHeading>
            <Stack component="ul" spacing={1} sx={{ pl: 3, m: 0 }}>
              {detail.limits.map((line) => (
                <Typography key={line} component="li" color="text.secondary">{line}</Typography>
              ))}
            </Stack>
          </>
        )}
      </Container>

      {detail && <FaqSection items={detail.faqs} />}
      {detail && <TopicRelatedArticles pageKey={`/use-cases/${item.slug}`} match={detail.blogMatch} />}

      <Container maxWidth="lg" sx={{ pb: 8 }}>
        <Typography variant="h6" component="h2" fontWeight={800} gutterBottom>ระบบจองคิวสำหรับธุรกิจอื่น</Typography>
        <Stack direction="row" flexWrap="wrap" gap={1}>
          {others.map((u) => (
            <Button key={u.slug} component={Link} href={getUseCaseHref(u.slug)} variant="outlined" size="small" sx={{ borderColor: '#cfe3d5', color: '#0a7043' }}>
              {u.title}
            </Button>
          ))}
          <Button component={Link} href="/use-cases" variant="text" size="small" sx={{ color: '#0a7043' }}>ดูทั้งหมด</Button>
        </Stack>
      </Container>
      <LandingFooter />
    </main>
  );
}
