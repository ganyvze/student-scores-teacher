import QRCode from 'qrcode';

export interface QrRenderOptions {
  /** QR pixel/module width when rasterizing or rendering SVG. */
  width?: number;
  /** Quiet zone module count (minimum 4 recommended for reliable WeChat scanning). */
  margin?: number;
  /** Error correction level ('M' or 'H' recommended for print/screen scanning). */
  errorCorrectionLevel?: 'M' | 'H';
}

/**
 * Generates a crisp local SVG QR code as a safe UTF-8 data URL.
 * Rendered via <img src=...> to avoid raw HTML injection.
 */
export async function generateQrSvgDataUrl(
  value: string,
  options: QrRenderOptions = {},
): Promise<string> {
  const svg = await QRCode.toString(value, {
    type: 'svg',
    width: options.width ?? 320,
    margin: options.margin ?? 4,
    errorCorrectionLevel: options.errorCorrectionLevel ?? 'H',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Generates a high-resolution PNG card containing a clean white frame,
 * crisp QR code with ample quiet zone, student name, and scan caption.
 */
export async function generateQrCardPngDataUrl(
  value: string,
  studentName: string,
  options: QrRenderOptions = {},
): Promise<string> {
  const scale = 2;
  const cardWidth = 360 * scale;
  const cardHeight = 404 * scale;
  const qrSize = 276 * scale;
  const qrX = Math.round((cardWidth - qrSize) / 2);
  const qrY = 36 * scale;

  const canvas = document.createElement('canvas');
  canvas.width = cardWidth;
  canvas.height = cardHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持导出 PNG 图片');
  }

  // Crisp pure white background card
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cardWidth, cardHeight);

  // Subtle inner card border
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 2;
  ctx.strokeRect(12 * scale, 12 * scale, cardWidth - 24 * scale, cardHeight - 24 * scale);

  // Render QR code to an offscreen canvas with ample quiet zone
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, value, {
    width: qrSize,
    margin: options.margin ?? 4,
    errorCorrectionLevel: options.errorCorrectionLevel ?? 'H',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // Student name below QR code
  const trimmedName = studentName.trim() || '未命名学生';
  ctx.fillStyle = '#18181B';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let fontSize = 28 * scale;
  const maxTextWidth = cardWidth - 64 * scale;
  while (fontSize > 16 * scale) {
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
    if (ctx.measureText(trimmedName).width <= maxTextWidth) break;
    fontSize -= 2 * scale;
  }
  ctx.fillText(trimmedName, cardWidth / 2, qrY + qrSize + 44 * scale);

  return canvas.toDataURL('image/png');
}

/**
 * Sanitizes student name for a safe downloaded filename.
 */
export function buildQrPngFilename(studentName: string): string {
  const safeName = studentName
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '_')
    .slice(0, 48);
  return `${safeName || '学生'}_家长端登录二维码.png`;
}

/**
 * Triggers a local file download from a generated data URL.
 */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
