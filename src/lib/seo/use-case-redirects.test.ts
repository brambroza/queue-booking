import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { useCases } from '@/components/public/content';
import { USE_CASE_DETAILS } from '@/components/public/use-case-details';
import { SCENARIO_LIST } from '@/lib/demo/scenarios';
import { MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH, fitTitle, visibleLength } from './page-title';
import {
  USE_CASE_REDIRECTS,
  isMergedUseCase,
  mergedUseCaseTarget,
  getUseCaseHref,
  useCaseRedirectRules,
} from './use-case-redirects';

describe('use-case redirects', () => {
  it('every merged slug is a real use case', () => {
    const slugs = useCases.map((u) => u.slug);
    for (const slug of Object.keys(USE_CASE_REDIRECTS)) expect(slugs).toContain(slug);
  });
  it('every target is an existing solution page', () => {
    for (const target of Object.values(USE_CASE_REDIRECTS)) {
      expect(existsSync(join(process.cwd(), 'src/app', target, 'page.tsx'))).toBe(true);
    }
  });
  it('agrees with the solution page each sandbox scenario points to', () => {
    for (const s of SCENARIO_LIST) {
      const slug = s.seo.useCaseSlug;
      if (slug && isMergedUseCase(slug)) expect(mergedUseCaseTarget(slug)).toBe(s.seo.solutionPath);
    }
  });
  it('links straight to the solution page for merged slugs', () => {
    expect(getUseCaseHref('clinic')).toBe('/solutions/clinic-booking-system');
    expect(getUseCaseHref('hospital')).toBe('/use-cases/hospital');
    expect(mergedUseCaseTarget('toString')).toBeNull();
  });
  it('builds a permanent rule for the Thai and the English URL', () => {
    const rules = useCaseRedirectRules();
    expect(rules).toHaveLength(Object.keys(USE_CASE_REDIRECTS).length * 2);
    expect(rules.every((r) => r.permanent)).toBe(true);
    expect(rules).toContainEqual({ source: '/en/use-cases/buffet', destination: '/solutions/buffet-booking-system', permanent: true });
  });
});

describe('use-case details', () => {
  const kept = useCases.filter((u) => !isMergedUseCase(u.slug)).map((u) => u.slug);

  it('covers exactly the use cases that keep their own page', () => {
    expect(USE_CASE_DETAILS.map((d) => d.slug).sort()).toEqual([...kept].sort());
  });
  it('keeps titles and descriptions inside the search-result width, brand included', () => {
    for (const d of USE_CASE_DETAILS) {
      const title = fitTitle(d.seoTitle).absolute;
      expect(title, d.slug).toContain('QueueBooking');
      expect(visibleLength(title), d.slug).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
      expect(visibleLength(d.description), d.slug).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    }
  });
  it('has enough content of its own on every page', () => {
    for (const d of USE_CASE_DETAILS) {
      expect(d.problems.length, d.slug).toBeGreaterThanOrEqual(3);
      expect(d.setup.length, d.slug).toBeGreaterThanOrEqual(4);
      expect(d.day.length, d.slug).toBeGreaterThanOrEqual(4);
      expect(d.limits.length, d.slug).toBeGreaterThanOrEqual(2);
      expect(d.faqs.length, d.slug).toBeGreaterThanOrEqual(4);
      expect(d.blogMatch.length, d.slug).toBeGreaterThan(0);
    }
  });
  it('never repeats a FAQ question, here or on a sandbox page', () => {
    const seen = new Set(SCENARIO_LIST.flatMap((s) => s.seo.faqs.map((f) => f.q)));
    for (const d of USE_CASE_DETAILS) {
      for (const f of d.faqs) {
        expect(seen.has(f.q), f.q).toBe(false);
        seen.add(f.q);
      }
    }
  });
  it('points at a sandbox page that exists', () => {
    const slugs = SCENARIO_LIST.map((s) => s.slug);
    for (const d of USE_CASE_DETAILS) if (d.sandboxSlug) expect(slugs, d.slug).toContain(d.sandboxSlug);
  });
  it('does not use the word the product never uses for payment', () => {
    expect(JSON.stringify(USE_CASE_DETAILS)).not.toContain('มัดจำ');
  });
});
