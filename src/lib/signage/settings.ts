import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  CUSTOMER_NAME_MODES,
  SIGNAGE_LAYOUTS,
  SIGNAGE_TEMPLATES,
  SIGNAGE_THEMES,
  type SignageConfig,
  type SignageScopeSource,
  type SignageTemplate,
  type SignageTheme,
} from './types';
import { parseSignageLang } from './lang';

export const SIGNAGE_ANNOUNCEMENT_MAX = 160;

/** Zod schema for a full config. Also the single source of truth for numeric ranges. */
export const SignageConfigSchema = z.object({
  enabled: z.boolean(),
  template: z.enum(SIGNAGE_TEMPLATES),
  theme: z.enum(SIGNAGE_THEMES),
  layout: z.enum(SIGNAGE_LAYOUTS),
  customer_name_mode: z.enum(CUSTOMER_NAME_MODES),
  show_logo: z.boolean(),
  show_service_name: z.boolean(),
  show_resource_name: z.boolean(),
  show_clock: z.boolean(),
  show_qr: z.boolean(),
  announcement_text: z.string().trim().max(SIGNAGE_ANNOUNCEMENT_MAX).nullable(),
  next_queue_limit: z.number().int().min(1).max(10),
  waiting_queue_limit: z.number().int().min(0).max(20),
  refresh_seconds: z.number().int().min(5).max(120),
});

/** Display language as the API accepts it. Kept out of `SignageConfigSchema`: the column may not exist yet. */
export const SignageLanguageSchema = z.enum(['th', 'en']).nullable();

/** Thrown when a language is saved before migration 202612210005 ran. Every other setting of the same save is already stored. */
export class SignageLanguageNotReadyError extends Error {
  constructor() {
    super('signage_language_not_ready');
    this.name = 'SignageLanguageNotReadyError';
  }
}

/** How long to stop asking for the `language` column after it turned out to be missing. */
const LANGUAGE_COLUMN_PAUSE_MS = 10 * 60 * 1000;
let languageColumnMissingUntil = 0;

/** True for PostgREST / Postgres "column does not exist" answers about `language`. */
function isMissingLanguageColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  const message = error.message ?? '';
  return /language/i.test(message) && /column|schema cache/i.test(message);
}

/** Test hook: forget that the `language` column was found missing. */
export function resetSignageLanguageColumnForTests() {
  languageColumnMissingUntil = 0;
}

export const DEFAULT_SIGNAGE_CONFIG: SignageConfig = {
  enabled: true,
  template: 'classic',
  theme: 'emerald',
  layout: 'landscape',
  customer_name_mode: 'masked',
  show_logo: true,
  show_service_name: true,
  show_resource_name: true,
  show_clock: true,
  show_qr: false,
  announcement_text: null,
  next_queue_limit: 5,
  waiting_queue_limit: 10,
  refresh_seconds: 10,
};

/**
 * Sensible template/palette per demo business type. Keyed by string so this file
 * does not depend on the demo module; unknown keys fall back to the default.
 */
export const SIGNAGE_DEFAULTS_BY_BUSINESS: Record<string, Pick<SignageConfig, 'template' | 'theme'>> = {
  restaurant: { template: 'spotlight', theme: 'restaurant' },
  buffet: { template: 'board', theme: 'restaurant' },
  clinic: { template: 'counter', theme: 'clinic' },
  meeting_room: { template: 'counter', theme: 'meeting' },
  barber: { template: 'classic', theme: 'midnight' },
  general_service: { template: 'classic', theme: 'emerald' },
};

/** Pick the template/theme preset for a business type, defaulting when unknown. */
export function signageDefaultsForBusiness(businessType?: string | null): Pick<SignageConfig, 'template' | 'theme'> {
  return SIGNAGE_DEFAULTS_BY_BUSINESS[businessType ?? ''] ?? { template: DEFAULT_SIGNAGE_CONFIG.template, theme: DEFAULT_SIGNAGE_CONFIG.theme };
}

/** Raw `signage_settings` row as returned by Supabase (only the columns we read). */
export type SignageSettingsRow = {
  id: string;
  branch_id: string | null;
  enabled: boolean | null;
  template: string | null;
  theme: string | null;
  layout: string | null;
  customer_name_mode: string | null;
  show_logo: boolean | null;
  show_service_name: boolean | null;
  show_resource_name: boolean | null;
  show_clock: boolean | null;
  show_qr: boolean | null;
  announcement_text: string | null;
  next_queue_limit: number | null;
  waiting_queue_limit: number | null;
  refresh_seconds: number | null;
  /** Missing before migration 202612210005. */
  language?: string | null;
};

const SIGNAGE_ROW_SELECT =
  'id,branch_id,enabled,template,theme,layout,customer_name_mode,show_logo,show_service_name,show_resource_name,show_clock,show_qr,announcement_text,next_queue_limit,waiting_queue_limit,refresh_seconds';

const LEGACY_THEME_MAP: Record<string, SignageTheme> = { dark: 'emerald', default: 'emerald' };

function pickEnum<T extends string>(value: string | null | undefined, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * Turn a DB row into a fully valid config. Unknown or legacy values fall back to
 * defaults so a bad row never breaks the TV.
 */
export function normalizeSignageRow(row: Partial<SignageSettingsRow> | null | undefined): SignageConfig {
  const d = DEFAULT_SIGNAGE_CONFIG;
  if (!row) return { ...d };
  const themeRaw = row.theme ? LEGACY_THEME_MAP[row.theme] ?? row.theme : null;
  const parsed = SignageConfigSchema.safeParse({
    enabled: row.enabled ?? d.enabled,
    template: pickEnum<SignageTemplate>(row.template, SIGNAGE_TEMPLATES, d.template),
    theme: pickEnum<SignageTheme>(themeRaw, SIGNAGE_THEMES, d.theme),
    layout: pickEnum(row.layout, SIGNAGE_LAYOUTS, d.layout),
    customer_name_mode: pickEnum(row.customer_name_mode, CUSTOMER_NAME_MODES, d.customer_name_mode),
    show_logo: row.show_logo ?? d.show_logo,
    show_service_name: row.show_service_name ?? d.show_service_name,
    show_resource_name: row.show_resource_name ?? d.show_resource_name,
    show_clock: row.show_clock ?? d.show_clock,
    show_qr: row.show_qr ?? d.show_qr,
    announcement_text: row.announcement_text?.slice(0, SIGNAGE_ANNOUNCEMENT_MAX) || null,
    next_queue_limit: clamp(row.next_queue_limit, 1, 10, d.next_queue_limit),
    waiting_queue_limit: clamp(row.waiting_queue_limit, 0, 20, d.waiting_queue_limit),
    refresh_seconds: clamp(row.refresh_seconds, 5, 120, d.refresh_seconds),
  });
  const config: SignageConfig = parsed.success ? parsed.data : { ...d };
  return { ...config, language: parseSignageLang(row.language) };
}

function clamp(value: number | null | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Read the live row of one scope (a branch, or the shop-wide row when `branchId`
 * is null). Asks for `language` too and quietly retries without it when the
 * column is not there yet, so an unmigrated database keeps working in Thai.
 * @throws The Supabase error of the read (other than the missing column).
 */
async function fetchSignageRow(client: SupabaseClient, shopId: string, branchId: string | null): Promise<SignageSettingsRow | null> {
  const run = (columns: string) => {
    let query = client.from('signage_settings').select(columns).eq('shop_id', shopId).eq('is_deleted', false);
    query = branchId ? query.eq('branch_id', branchId) : query.is('branch_id', null).order('updated_at', { ascending: false });
    return query.limit(1).maybeSingle<SignageSettingsRow>();
  };
  if (Date.now() >= languageColumnMissingUntil) {
    const withLanguage = await run(`${SIGNAGE_ROW_SELECT},language`);
    if (!withLanguage.error) return withLanguage.data ?? null;
    if (!isMissingLanguageColumn(withLanguage.error)) throw withLanguage.error;
    languageColumnMissingUntil = Date.now() + LANGUAGE_COLUMN_PAUSE_MS;
  }
  const { data, error } = await run(SIGNAGE_ROW_SELECT);
  if (error) throw error;
  return data ?? null;
}

/**
 * Store the display language of one settings row.
 * @throws SignageLanguageNotReadyError when the column does not exist yet.
 */
async function writeSignageLanguage(client: SupabaseClient, shopId: string, settingsId: string, language: 'th' | 'en' | null): Promise<void> {
  const { error } = await client.from('signage_settings').update({ language }).eq('id', settingsId).eq('shop_id', shopId);
  if (!error) return;
  if (isMissingLanguageColumn(error)) {
    languageColumnMissingUntil = Date.now() + LANGUAGE_COLUMN_PAUSE_MS;
    throw new SignageLanguageNotReadyError();
  }
  throw error;
}

export type LoadedSignageSettings = {
  config: SignageConfig;
  source: SignageScopeSource;
  settings_id: string | null;
  branch_id: string | null;
};

/**
 * Load the effective signage config for a shop, optionally narrowed to a branch.
 *
 * Resolution order: branch row → shop-wide row (`branch_id IS NULL`) → defaults.
 * Works with both the RLS session client and the admin client.
 */
export async function loadSignageSettings(
  client: SupabaseClient,
  shopId: string,
  branchId: string | null,
): Promise<LoadedSignageSettings> {
  if (branchId) {
    const branchRow = await fetchSignageRow(client, shopId, branchId);
    if (branchRow) return { config: normalizeSignageRow(branchRow), source: 'branch', settings_id: branchRow.id, branch_id: branchId };
  }

  const shopRow = await fetchSignageRow(client, shopId, null);
  if (shopRow) return { config: normalizeSignageRow(shopRow), source: 'shop', settings_id: shopRow.id, branch_id: null };

  return { config: { ...DEFAULT_SIGNAGE_CONFIG }, source: 'default', settings_id: null, branch_id: null };
}

export type SaveSignageSettingsInput = {
  companyId: string;
  shopId: string;
  branchId: string | null;
  userId: string | null;
  patch: Partial<SignageConfig>;
};

/**
 * Persist a config for exactly one scope (branch row or shop-wide row).
 *
 * Uses select-then-write instead of `upsert(onConflict)` because the unique index on
 * `(shop_id, branch_id)` is partial (`where is_deleted = false`), which PostgREST
 * cannot target in an ON CONFLICT clause.
 *
 * `patch.language` is stored by a second small write, so a database without the
 * column still saves everything else and then throws `SignageLanguageNotReadyError`.
 *
 * @returns the saved config and the row id.
 */
export async function saveSignageSettings(
  client: SupabaseClient,
  input: SaveSignageSettingsInput,
): Promise<{ config: SignageConfig; settings_id: string }> {
  const row = await fetchSignageRow(client, input.shopId, input.branchId);

  const current = normalizeSignageRow(row);
  const merged = SignageConfigSchema.parse({ ...current, ...input.patch });
  // `language` lives outside the schema (its column may be missing): written on its own, only when asked and changed.
  const wantsLanguage = 'language' in input.patch;
  const language = wantsLanguage ? parseSignageLang(input.patch.language) : current.language ?? null;
  const languageChanged = wantsLanguage && language !== (current.language ?? null);

  if (row) {
    const { error } = await client
      .from('signage_settings')
      .update({ ...merged, updated_by: input.userId })
      .eq('id', row.id)
      .eq('shop_id', input.shopId);
    if (error) throw error;
    if (languageChanged) await writeSignageLanguage(client, input.shopId, row.id, language);
    return { config: { ...merged, language }, settings_id: row.id };
  }

  const { data: inserted, error: insertError } = await client
    .from('signage_settings')
    .insert({
      ...merged,
      company_id: input.companyId,
      shop_id: input.shopId,
      branch_id: input.branchId,
      is_demo: false,
      created_by: input.userId,
      updated_by: input.userId,
    })
    .select('id')
    .single<{ id: string }>();
  if (insertError) throw insertError;
  if (languageChanged) await writeSignageLanguage(client, input.shopId, inserted.id, language);
  return { config: { ...merged, language }, settings_id: inserted.id };
}
