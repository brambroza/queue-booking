import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { sniffImageMime } from '@/lib/utils/image-sniff';
import { clientIp, hitRateLimit, liffSubject, tooManyRequests } from '@/lib/security/rate-limit';
import { PAYMENT_SLIP_BUCKET, SLIP_ALLOWED_MIME, SLIP_MAX_BYTES, ensurePaymentSlipBucket } from '@/lib/storage/buckets';
import { getFnbAccessWithOptions } from '@/lib/fnb/options-server';

/** A slip may be (re)sent until staff have decided. */
const UPLOADABLE = new Set(['pending_payment', 'rejected', 'awaiting_verification']);
const MAX_SLIPS_PER_PAYMENT_PER_HOUR = 5;
const EXT_BY_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function randomHex(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * LIFF: upload the transfer slip of a food payment. Stored in the private slip
 * bucket; the payment goes to `awaiting_verification` and staff get a
 * notification to approve it on the order board. No automatic approval.
 * POST multipart: payment_id, file, id_token, line_user_id.
 */
export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const { shopKey } = await params;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }
  const id = String(form.get('payment_id') ?? '').trim();
  const idToken = String(form.get('id_token') ?? '').trim() || null;
  const lineUserId = String(form.get('line_user_id') ?? '').trim() || null;
  const file = form.get('file');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffAction', liffSubject(req, idToken ?? undefined)))) return tooManyRequests();
  if (!(await hitRateLimit(admin, 'liffIp', clientIp(req)))) return tooManyRequests();

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
  const access = await getFnbAccessWithOptions(admin, shop.id);
  if (!access.enabled || !access.options.payEnabled) {
    return NextResponse.json({ error: 'ร้านนี้ยังไม่เปิดชำระค่าอาหารผ่าน LINE กรุณาชำระที่ร้าน' }, { status: 403 });
  }

  const caller = await resolveLiffCaller(admin, shop.id, lineUserId ?? undefined, idToken ?? undefined);
  if (!caller.ok) return NextResponse.json({ error: caller.error }, { status: caller.status });
  const { data: lineUser } = await admin
    .from('line_users')
    .select('id')
    .eq('shop_id', shop.id)
    .eq('line_user_id', caller.lineUserId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!lineUser) return NextResponse.json({ error: 'ไม่พบรายการชำระเงิน' }, { status: 404 });

  // Ownership: the payment must be this LINE user's own.
  const { data: payment } = await admin
    .from('fnb_payments')
    .select('id,status,amount,branch_id,booking_id,bookings!fnb_payments_booking_id_fkey(queue_number,resource_name)')
    .eq('id', id)
    .eq('shop_id', shop.id)
    .eq('line_user_id', lineUser.id)
    .maybeSingle();
  if (!payment) return NextResponse.json({ error: 'ไม่พบรายการชำระเงิน' }, { status: 404 });
  if (!UPLOADABLE.has(String(payment.status))) return NextResponse.json({ error: 'รายการนี้ไม่ต้องส่งสลิปแล้ว' }, { status: 409 });

  if (file.size > SLIP_MAX_BYTES) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 5MB' }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageMime(bytes);
  if (!mime || !SLIP_ALLOWED_MIME.includes(mime)) return NextResponse.json({ error: 'รองรับเฉพาะไฟล์รูป JPG, PNG หรือ WebP' }, { status: 400 });

  const { count } = await admin
    .from('fnb_payment_slips')
    .select('id', { count: 'exact', head: true })
    .eq('payment_id', payment.id)
    .gte('created_at', new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= MAX_SLIPS_PER_PAYMENT_PER_HOUR) return NextResponse.json({ error: 'อัปโหลดบ่อยเกินไป กรุณารอสักครู่' }, { status: 429 });

  try {
    await ensurePaymentSlipBucket(admin);
  } catch (e) {
    console.error('[fnb-slip] bucket error:', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'อัปโหลดไม่สำเร็จ' }, { status: 500 });
  }
  const storagePath = `${shop.id}/fnb/${payment.id}/${Date.now()}-${randomHex(6)}.${EXT_BY_MIME[mime]}`;
  const { error: uploadError } = await admin.storage.from(PAYMENT_SLIP_BUCKET).upload(storagePath, bytes, { contentType: mime, upsert: false });
  if (uploadError) {
    console.error('[fnb-slip] upload error:', uploadError.message);
    return NextResponse.json({ error: 'อัปโหลดไม่สำเร็จ' }, { status: 500 });
  }

  // Older pending slips are replaced by this one.
  await admin.from('fnb_payment_slips').update({ status: 'superseded' }).eq('payment_id', payment.id).eq('shop_id', shop.id).eq('status', 'pending');
  const { error: insertError } = await admin.from('fnb_payment_slips').insert({
    company_id: shop.company_id,
    shop_id: shop.id,
    payment_id: payment.id,
    storage_path: storagePath,
    status: 'pending',
    uploaded_by_line_user: lineUser.id,
  });
  if (insertError) {
    console.error('[fnb-slip] insert error:', insertError.message);
    await admin.storage.from(PAYMENT_SLIP_BUCKET).remove([storagePath]);
    return NextResponse.json({ error: 'อัปโหลดไม่สำเร็จ' }, { status: 500 });
  }
  await admin
    .from('fnb_payments')
    .update({ status: 'awaiting_verification', reject_reason: null, updated_at: new Date().toISOString() })
    .eq('id', payment.id)
    .eq('shop_id', shop.id)
    .in('status', Array.from(UPLOADABLE));

  const rel = payment.bookings as { queue_number?: string | null; resource_name?: string | null } | Array<{ queue_number?: string | null; resource_name?: string | null }> | null;
  const b = Array.isArray(rel) ? rel[0] : rel;
  const where = b?.resource_name || b?.queue_number || 'ลูกค้า';
  await safeCreateNotification(admin, {
    companyId: shop.company_id,
    shopId: shop.id,
    branchId: (payment.branch_id as string | null) ?? null,
    userId: null,
    type: 'booking_updated',
    category: 'billing',
    priority: 'high',
    title: `สลิปค่าอาหารรอตรวจ — ${where}`,
    message: `ลูกค้าส่งสลิปค่าอาหาร ${Number(payment.amount).toLocaleString('th-TH')} บาท — ตรวจแล้วกดยืนยันที่หน้าออเดอร์อาหาร`,
    relatedType: 'booking',
    relatedId: String(payment.booking_id),
    actionUrl: '/portal/fnb-orders',
    icon: 'ReceiptLong',
    color: '#ed6c02',
    metadata: { fnb_payment_id: payment.id },
    createdBy: null,
  });

  return NextResponse.json({ data: { status: 'awaiting_verification' } });
}
