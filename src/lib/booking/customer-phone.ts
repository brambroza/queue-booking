import { customerLabel } from '@/lib/booking/customer-label';

/** Name of the DB constraint `unique(shop_id, phone)` on `customers`. */
export const CUSTOMER_PHONE_CONSTRAINT = 'customers_shop_id_phone_key';

/** API error code returned when a phone already belongs to another customer of the shop. */
export const PHONE_TAKEN_CODE = 'phone_taken';

type DbErrorLike = { code?: string | null; message?: string | null; details?: string | null } | null | undefined;

/**
 * True when a Supabase error is the `unique(shop_id, phone)` violation on
 * `customers` (Postgres 23505 naming that constraint).
 */
export function isDuplicatePhoneError(error: DbErrorLike): boolean {
  if (!error || error.code !== '23505') return false;
  const text = `${error.message ?? ''} ${error.details ?? ''}`;
  return text.includes(CUSTOMER_PHONE_CONSTRAINT) || /\(shop_id, phone\)/.test(text);
}

/**
 * Staff-facing message for a phone that another active customer of the shop
 * already uses. Names the holder so staff can find and fix the right record.
 */
export function phoneTakenMessage(holder?: { full_name?: string | null; nickname?: string | null } | null): string {
  const name = holder ? customerLabel(holder) : '';
  return name && name !== '-'
    ? `เบอร์นี้ถูกใช้กับลูกค้า "${name}" ในร้านแล้ว — แก้เบอร์ที่ลูกค้ารายนั้นก่อน หรือใช้เบอร์อื่น`
    : 'เบอร์นี้ถูกใช้กับลูกค้ารายอื่นในร้านแล้ว';
}
