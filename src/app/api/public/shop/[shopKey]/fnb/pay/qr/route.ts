import { langFromRequest } from '@/lib/i18n/resolve-lang';
import QRCode from 'qrcode';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { buildPromptPayPayload } from '@/lib/payments/promptpay';
import { getShopPaymentConfig } from '@/lib/payments/settings';
import { FNB_PAYMENT_OPEN_STATUSES } from '@/lib/fnb/schemas';
import { verifyFnbPaymentToken } from '@/lib/fnb/payments-server';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';

/**
 * PromptPay QR PNG for an open food payment.
 * GET `?id=<fnb_payment_id>&t=<hmac>` — public (an `<img>` in LIFF), so the
 * HMAC token is the access check. Every failure is the same 404.
 */
export async function GET(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id) || !verifyFnbPaymentToken(id, searchParams.get('t'))) return new Response('Not found', { status: 404 });

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffRead', clientIp(req)))) return tooManyRequests(lang);
  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return new Response('Not found', { status: 404 });

  const { data: row } = await admin.from('fnb_payments').select('id,status,amount,method').eq('id', id).eq('shop_id', shop.id).maybeSingle();
  if (!row || row.method !== 'promptpay' || !(FNB_PAYMENT_OPEN_STATUSES as readonly string[]).includes(String(row.status)) || !(Number(row.amount) > 0)) {
    return new Response('Not found', { status: 404 });
  }

  const config = await getShopPaymentConfig(admin, shop.id);
  if (!config.promptpayId) return new Response('Not found', { status: 404 });

  const payload = buildPromptPayPayload({ target: config.promptpayId, amountTHB: Number(row.amount) });
  const buffer = await QRCode.toBuffer(payload, { type: 'png', width: 512, margin: 1, errorCorrectionLevel: 'M' });
  const bytes = new Uint8Array(buffer);
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, { status: 200, headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=300' } });
}
