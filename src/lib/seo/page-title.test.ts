import { describe, expect, it } from 'vitest';
import { blogPosts } from '@/components/public/blog-content';
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  clampDescription,
  fitTitle,
  shortPostTitle,
  visibleLength,
} from './page-title';

describe('visibleLength', () => {
  it('does not count Thai vowels and tone marks that sit above or below a consonant', () => {
    expect(visibleLength('ที่นี่')).toBe(2);
    expect(visibleLength('abc')).toBe(3);
  });
});

describe('fitTitle', () => {
  it('adds the brand when it fits', () => {
    expect(fitTitle('ระบบจองคิวคลินิก').absolute).toBe('ระบบจองคิวคลินิก | QueueBooking');
  });
  it('drops the brand when the title would pass the limit', () => {
    const long = 'a'.repeat(55);
    expect(fitTitle(long).absolute).toBe(long);
  });
  it('never returns a title wider than the limit for a title that fits on its own', () => {
    for (let n = 1; n <= MAX_TITLE_LENGTH; n += 1) {
      expect(visibleLength(fitTitle('a'.repeat(n)).absolute)).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
    }
  });
});

describe('shortPostTitle', () => {
  it('prefers the hand-written search title', () => {
    expect(shortPostTitle('หัวข้อยาว: รายละเอียด', 'หัวข้อสั้น')).toBe('หัวข้อสั้น');
  });
  it('keeps a title that already fits', () => {
    expect(shortPostTitle('หัวข้อสั้น: ต่อท้าย')).toBe('หัวข้อสั้น: ต่อท้าย');
  });
  it('falls back to the part before the colon when the title is too long', () => {
    const title = `หัวข้อ: ${'a'.repeat(80)}`;
    expect(shortPostTitle(title)).toBe('หัวข้อ');
  });
});

describe('clampDescription', () => {
  it('keeps a short description as is', () => {
    expect(clampDescription('สั้น')).toBe('สั้น');
  });
  it('cuts a long description inside the limit', () => {
    const out = clampDescription('คำ '.repeat(200));
    expect(visibleLength(out)).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    expect(out.length).toBeGreaterThan(50);
  });
});

describe('blog titles in search results', () => {
  it('every post has a title of 60 visible characters or fewer', () => {
    const tooLong = blogPosts
      .map((p) => ({ slug: p.slug, title: shortPostTitle(p.title, p.seoTitle) }))
      .filter((p) => visibleLength(p.title) > MAX_TITLE_LENGTH);
    expect(tooLong).toEqual([]);
  });
});
