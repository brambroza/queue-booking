import type { I18nPayload, LanguageOption } from '@/lib/i18n/types';

/**
 * One request per language per page load: several providers (root + portal /
 * LIFF boundary) ask for the same texts, and a failed request is forgotten so
 * the next call retries.
 */
const inFlight = new Map<string, Promise<unknown>>();

/** Share one fetch per key; drop it from the map when it fails. */
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = load().catch((error: unknown) => {
    inFlight.delete(key);
    throw error;
  });
  inFlight.set(key, promise);
  return promise;
}

/** GET a JSON `{ data }` endpoint, throwing the server's message on failure. */
async function getJson<T>(url: string, fallbackError: string): Promise<T> {
  const res = await fetch(url);
  const json = (await res.json()) as { data?: T; error?: string };
  if (!res.ok) throw new Error(json.error ?? fallbackError);
  return json.data as T;
}

/** Active languages for the switch. */
export async function getLanguages(): Promise<LanguageOption[]> {
  return once('languages', async () => (await getJson<LanguageOption[] | null>('/api/i18n/languages', 'Failed to load languages')) ?? []);
}

/**
 * Dictionary of one language (code texts + database overrides).
 * @param languageCode `th` | `en`.
 */
export async function getTranslations(languageCode: string): Promise<I18nPayload> {
  return once(`texts:${languageCode}`, () =>
    getJson<I18nPayload>(`/api/i18n/translations?lang=${encodeURIComponent(languageCode)}`, 'Failed to load translations'),
  );
}

/**
 * Dictionary of one language with database overrides of a single namespace.
 * @param languageCode `th` | `en`.
 * @param namespace Namespace code.
 */
export async function getTranslationsByNamespace(languageCode: string, namespace: string): Promise<I18nPayload> {
  return once(`texts:${languageCode}:${namespace}`, () =>
    getJson<I18nPayload>(
      `/api/i18n/translations?lang=${encodeURIComponent(languageCode)}&namespace=${encodeURIComponent(namespace)}`,
      'Failed to load translations',
    ),
  );
}
