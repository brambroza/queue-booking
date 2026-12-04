import { LiffBookingClient } from '@/components/line/liff-booking-client';

/**
 * E-menu (`/liff/{shopKey}/menu`, or `?tab=menu` on the shop's LIFF link): the
 * shop's menu for anyone, with or without a queue. A customer who can order on
 * a queue gets the order screen here, exactly as on `/order`.
 */
export default async function LiffMenuPage({ params }: { params: Promise<{ shopKey: string }> }) {
  const { shopKey } = await params;
  return <LiffBookingClient shopKey={shopKey} initialTab="menu" />;
}
