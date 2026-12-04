'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import PrintRoundedIcon from '@mui/icons-material/PrintRounded';
import { useToast } from '@/components/ui/toast';
import { downloadBlob, ensureFontsLoaded, resolveFontStack } from '@/lib/line/rich-menu/canvas';
import { EMENU_SIGN_DEFAULT_COLOR, emenuSignFileName } from '@/lib/fnb/emenu-sign';
import { drawEmenuSign } from '@/lib/fnb/emenu-sign-render';

/** What the table sign prints besides the QR, from `/api/fnb-settings`. */
export type EmenuSignInfo = {
  shop_key: string | null;
  shop_name: string;
  /** Shop logo (https), or null. */
  logo_url: string | null;
  /** Theme colour of the sign (6-digit hex). */
  color: string;
};

/**
 * Load an image for canvas use. A remote logo needs CORS (`crossOrigin`) or
 * the canvas becomes tainted and cannot be exported.
 *
 * @param src - Data URL or https URL.
 * @param remote - True for a URL on another origin.
 */
function loadImage(src: string, remote: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (remote) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('load image failed'));
    img.src = src;
  });
}

type Props = {
  /** F&B itself is on (plan allows and the main switch is on). The card is hidden otherwise. */
  masterOn: boolean;
  /** Link to the e-menu page, from `/api/fnb-settings`; null when it cannot be built. */
  url: string | null;
  /** False = a plain web link because the shop has no LIFF ID yet. */
  isLiff: boolean;
  /** Shop name, logo and colour for the printable table sign; null on an older API. */
  sign: EmenuSignInfo | null;
};

/** Side of the downloaded QR in pixels: large enough to print on a table card. */
const QR_SIZE = 1024;

/**
 * Portal: the shop's e-menu link, to copy into a post or a rich menu button,
 * and the same link as a QR to print for the tables. The page shows the menu
 * to anyone and lets a customer with a queue order from it.
 *
 * The QR is drawn in the browser from the link, so nothing is stored and it
 * always matches the link shown above it.
 */
export function FnbEmenuLinkCard({ masterOn, url, isLiff, sign }: Props) {
  const { push } = useToast();
  const [qr, setQr] = useState('');
  const [makingSign, setMakingSign] = useState(false);

  useEffect(() => {
    if (!masterOn || !url) {
      setQr('');
      return;
    }
    let cancelled = false;
    // Loaded on demand: the QR library is only needed on this card.
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(url, { width: QR_SIZE, margin: 2, errorCorrectionLevel: 'M' }))
      .then((dataUrl) => {
        if (!cancelled) setQr(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQr('');
      });
    return () => {
      cancelled = true;
    };
  }, [masterOn, url]);

  /**
   * Draw the table sign (logo + shop name + "สแกนดูเมนู" + QR) and download it
   * as an A6 PNG. A logo that cannot be loaded is left out, not a failure.
   */
  async function downloadSign() {
    if (!qr || makingSign) return;
    setMakingSign(true);
    try {
      const fontStack = resolveFontStack();
      await ensureFontsLoaded(fontStack);
      const qrImage = await loadImage(qr, false);
      let logo: HTMLImageElement | null = null;
      if (sign?.logo_url) {
        try {
          logo = await loadImage(sign.logo_url, true);
        } catch {
          logo = null;
          push('โหลดโลโก้ร้านไม่ได้ ป้ายนี้จึงไม่มีโลโก้', 'info');
        }
      }
      const canvas = document.createElement('canvas');
      drawEmenuSign(canvas, { shopName: sign?.shop_name || 'เมนูของร้าน', qr: qrImage, logo, color: sign?.color || EMENU_SIGN_DEFAULT_COLOR, fontStack });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('encode failed');
      downloadBlob(blob, emenuSignFileName(sign?.shop_key));
    } catch {
      push('สร้างป้ายไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', 'error');
    } finally {
      setMakingSign(false);
    }
  }

  if (!masterOn) return null;

  /** Copy the link; when the browser refuses, the field is selectable by hand. */
  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      push('คัดลอกลิงก์เมนูแล้ว', 'success');
    } catch {
      push('คัดลอกไม่สำเร็จ กรุณาเลือกลิงก์แล้วคัดลอกเอง', 'error');
    }
  }

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" fontWeight={600}>ลิงก์เมนูอาหาร (e-menu)</Typography>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
          ลูกค้าเปิดดูเมนูได้โดยไม่ต้องมีคิว ถ้ามีคิวที่สั่งได้จะสั่งจากหน้านี้ได้เลย ใช้แปะในโพสต์ พิมพ์ QR ตั้งโต๊ะ หรือเลือกปุ่ม “ดูเมนูอาหาร e-menu” ที่หน้า Rich Menu
        </Typography>
        {url ? (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            <TextField
              size="small"
              fullWidth
              label="ลิงก์"
              value={url}
              slotProps={{ htmlInput: { readOnly: true, 'aria-label': 'ลิงก์เมนูอาหาร' } }}
              onFocus={(e) => e.target.select()}
            />
            <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={() => void copy()} sx={{ flexShrink: 0, minHeight: 40 }}>
              คัดลอกลิงก์
            </Button>
          </Stack>
        ) : (
          <Alert severity="info">ยังสร้างลิงก์ไม่ได้ ตั้งค่า LIFF ID ที่หน้า LINE Settings ก่อน</Alert>
        )}
        {url && qr ? (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'flex-start', sm: 'center' }} sx={{ mt: 2 }}>
            <Box
              component="img"
              src={qr}
              alt="QR ของลิงก์เมนูอาหาร"
              sx={{ width: 168, height: 168, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: '#fff', flexShrink: 0 }}
            />
            <Stack spacing={1} alignItems="flex-start">
              <Typography variant="body2" color="text.secondary">
                QR ของลิงก์ด้านบน พิมพ์ตั้งโต๊ะหรือแปะหน้าร้านได้ ลูกค้าสแกนด้วยกล้องหรือ LINE แล้วเปิดเมนูทันที
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <Button variant="contained" startIcon={<PrintRoundedIcon />} disabled={makingSign} onClick={() => void downloadSign()} sx={{ minHeight: 40 }}>
                  {makingSign ? 'กำลังสร้างป้าย…' : 'ดาวน์โหลดป้ายตั้งโต๊ะ'}
                </Button>
                <Button component="a" href={qr} download="emenu-qr.png" variant="outlined" startIcon={<DownloadRoundedIcon />} sx={{ minHeight: 40 }}>
                  ดาวน์โหลด QR อย่างเดียว
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                ป้ายตั้งโต๊ะ: โลโก้และชื่อร้าน คำว่า “สแกนดูเมนู” และ QR ขนาด A6 (105 × 148 มม.) ใช้สีธีมของร้าน
              </Typography>
            </Stack>
          </Stack>
        ) : null}
        {url && !isLiff ? (
          <Alert severity="warning" sx={{ mt: 1.5 }}>
            ร้านยังไม่ได้ตั้ง LIFF ID ลิงก์นี้เปิดเป็นหน้าเว็บธรรมดา ลูกค้าดูเมนูได้แต่สั่งไม่ได้ ตั้งค่า LIFF ID ที่หน้า LINE Settings แล้วลิงก์จะเปลี่ยนเป็นลิงก์ LINE
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}
