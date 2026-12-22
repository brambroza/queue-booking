import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getCodeTexts } from '@/lib/i18n/fallback';

const ROOTS = ['src/components', 'src/app'];

/**
 * Key-shaped strings that are not translation keys (or are filled at run time).
 * Add an entry here only after checking the text on screen.
 */
const ALLOWED = new Set<string>([]);

/** Every `.ts` / `.tsx` source file under `dir`, tests left out. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * Keys a file hands to the translator as a literal: `labelKey: 'a.b'`,
 * `titleKey: 'a.b'` and `t('a.b'` where `a` is a known namespace.
 */
function keysUsedIn(source: string, namespaces: Set<string>): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(/\b(?:labelKey|titleKey)\s*[:=]\s*\{?\s*'([A-Za-z]\w*\.[\w.]+)'/g)) found.push(m[1]);
  for (const m of source.matchAll(/\bt\(\s*'([A-Za-z]\w*)\.([\w.]+)'/g)) {
    if (namespaces.has(m[1])) found.push(`${m[1]}.${m[2]}`);
  }
  return found;
}

describe('translation keys used on screen', () => {
  it('all exist in the English texts (a missing key shows its fallback in both languages)', () => {
    const en = getCodeTexts('en');
    const namespaces = new Set(Object.keys(en).map((key) => key.split('.')[0]));
    const missing: string[] = [];

    for (const root of ROOTS) {
      for (const file of sourceFiles(root)) {
        const source = readFileSync(file, 'utf8');
        // A file may read a namespace through `useTranslation('ns')`: `t('a.b')` then means `ns.a.b`.
        const local = [...source.matchAll(/useTranslation\(\s*'(\w+)'\s*\)/g)].map((m) => m[1]);
        for (const key of keysUsedIn(source, namespaces)) {
          if (ALLOWED.has(key) || key in en) continue;
          if (local.some((ns) => `${ns}.${key}` in en)) continue;
          missing.push(`${file}: ${key}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
