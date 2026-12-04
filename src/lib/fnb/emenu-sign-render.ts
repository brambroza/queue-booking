/**
 * Browser-only canvas drawing of the e-menu table sign: the shop's logo and
 * name on a colour band, "สแกนดูเมนู", the QR of the e-menu link and three
 * short steps. Sizes and colour rules come from `emenu-sign.ts`.
 * Nothing here may be imported from a server route.
 */
import { EMENU_SIGN_SIZE, emenuSignUsesWhiteText } from './emenu-sign';

const INK = '#1b1f24';
const INK_SOFT = '#5b6470';
const PAPER = '#ffffff';

export type EmenuSignInput = {
  shopName: string;
  /** QR of the e-menu link, already loaded. */
  qr: CanvasImageSource;
  /** Shop logo, or null to print the sign without one. */
  logo: CanvasImageSource | null;
  /** Theme colour (`emenuSignColor`). */
  color: string;
  /** Page font stack (Kanit), already loaded for canvas use. */
  fontStack: string;
};

/** Steps printed under the QR, in the order the customer does them. */
export const EMENU_SIGN_STEPS = ['เปิดกล้องหรือ LINE แล้วสแกน QR', 'ดูเมนู รูป และราคาได้ทันที', 'จองโต๊ะแล้วสั่งอาหารจากหน้านี้ได้เลย'] as const;

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function sourceSize(img: CanvasImageSource): { width: number; height: number } {
  if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
  const sized = img as { width?: number; height?: number };
  return { width: Number(sized.width) || 1, height: Number(sized.height) || 1 };
}

/** Largest size (down to `min`) at which `value` fits `maxWidth` on one line; sets `ctx.font`. */
function fitText(ctx: CanvasRenderingContext2D, value: string, weight: number, size: number, min: number, maxWidth: number, fontStack: string): number {
  let s = size;
  for (; s > min; s -= 2) {
    ctx.font = `${weight} ${s}px ${fontStack}`;
    if (ctx.measureText(value).width <= maxWidth) return s;
  }
  ctx.font = `${weight} ${min}px ${fontStack}`;
  return min;
}

/**
 * Paint the sign onto `canvas` (resized to `EMENU_SIGN_SIZE`).
 *
 * @param canvas - Target canvas; its size is set here.
 * @param input - Shop name, QR, optional logo, colour and font.
 */
export function drawEmenuSign(canvas: HTMLCanvasElement, input: EmenuSignInput): void {
  const { width: W, height: H } = EMENU_SIGN_SIZE;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('เบราว์เซอร์ไม่รองรับ canvas');
  const { color, fontStack } = input;
  const onColor = emenuSignUsesWhiteText(color) ? '#ffffff' : INK;
  ctx.textBaseline = 'alphabetic';

  // Paper, then the colour band with the shop's identity.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  const bandH = 560;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, bandH);

  let nameY = 250;
  if (input.logo) {
    const r = 118;
    const cx = W / 2;
    const cy = 190;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 10, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    const { width: iw, height: ih } = sourceSize(input.logo);
    const scale = Math.max((r * 2) / iw, (r * 2) / ih);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(input.logo, cx - (iw * scale) / 2, cy - (ih * scale) / 2, iw * scale, ih * scale);
    ctx.restore();
    nameY = 410;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = onColor;
  fitText(ctx, input.shopName, 700, input.logo ? 84 : 104, 44, W - 160, fontStack);
  ctx.fillText(input.shopName, W / 2, nameY);
  ctx.font = `500 44px ${fontStack}`;
  ctx.globalAlpha = 0.85;
  ctx.fillText('เมนูอาหารและเครื่องดื่ม', W / 2, nameY + 74);
  ctx.globalAlpha = 1;

  // Headline.
  ctx.fillStyle = INK;
  ctx.font = `700 128px ${fontStack}`;
  ctx.fillText('สแกนดูเมนู', W / 2, bandH + 170);

  // QR on a framed card.
  const qrSide = 540;
  const pad = 36;
  const cardX = (W - qrSide - pad * 2) / 2;
  const cardY = bandH + 220;
  roundedRect(ctx, cardX, cardY, qrSide + pad * 2, qrSide + pad * 2, 40);
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(input.qr, cardX + pad, cardY + pad, qrSide, qrSide);
  ctx.imageSmoothingEnabled = true;

  // Three numbered steps.
  const stepsTop = cardY + qrSide + pad * 2 + 82;
  const lineH = 74;
  ctx.font = `500 42px ${fontStack}`;
  const widest = Math.max(...EMENU_SIGN_STEPS.map((s) => ctx.measureText(s).width));
  const left = (W - (widest + 84)) / 2;
  EMENU_SIGN_STEPS.forEach((step, i) => {
    const y = stepsTop + i * lineH;
    ctx.beginPath();
    ctx.arc(left + 28, y - 15, 28, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = onColor;
    ctx.textAlign = 'center';
    ctx.font = `700 34px ${fontStack}`;
    ctx.fillText(String(i + 1), left + 28, y - 3);
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.font = `500 42px ${fontStack}`;
    ctx.fillText(step, left + 84, y);
  });

  // Footer line.
  ctx.textAlign = 'center';
  ctx.fillStyle = INK_SOFT;
  ctx.font = `400 34px ${fontStack}`;
  ctx.fillText('ไม่ต้องโหลดแอป ใช้ LINE ที่มีอยู่', W / 2, H - 48);
}
