import type { AiImageAttachment } from '../types/gradebook';

export const AI_MAX_IMAGES = 4;
export const AI_MAX_IMAGE_EDGE = 1600;
export const AI_IMAGE_JPEG_QUALITY = 0.82;
export const AI_MAX_COMPRESSED_BYTES = 3.5 * 1024 * 1024;
export const AI_ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('读取图片失败'));
      }
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码图片，请尝试 JPEG 或 PNG 格式'));
    img.src = src;
  });
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export async function compressImageFile(file: File): Promise<AiImageAttachment> {
  const rawType = file.type.toLowerCase();
  if (!rawType.startsWith('image/') && !AI_ACCEPTED_MIME_TYPES.has(rawType)) {
    throw new Error('仅支持上传图片文件');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('单张图片不能超过 20 MB');
  }

  const sourceDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(sourceDataUrl);

  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('图片尺寸无效');
  }

  const scale = Math.min(1, AI_MAX_IMAGE_EDGE / Math.max(srcWidth, srcHeight));
  let targetWidth = Math.max(1, Math.round(srcWidth * scale));
  let targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器不支持图片压缩');
  }

  const drawAndEncode = (width: number, height: number, quality: number): string => {
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  };

  let quality = AI_IMAGE_JPEG_QUALITY;
  let dataUrl = drawAndEncode(targetWidth, targetHeight, quality);
  let base64Data = dataUrl.split(',')[1] ?? '';
  let compressedSize = estimateBase64Bytes(base64Data);

  // Progressively shrink if still over limit
  let attempts = 0;
  while (compressedSize > AI_MAX_COMPRESSED_BYTES && attempts < 4) {
    attempts += 1;
    quality = Math.max(0.5, quality - 0.12);
    targetWidth = Math.max(400, Math.round(targetWidth * 0.8));
    targetHeight = Math.max(400, Math.round(targetHeight * 0.8));
    dataUrl = drawAndEncode(targetWidth, targetHeight, quality);
    base64Data = dataUrl.split(',')[1] ?? '';
    compressedSize = estimateBase64Bytes(base64Data);
  }

  if (compressedSize > AI_MAX_COMPRESSED_BYTES) {
    throw new Error('图片压缩后仍过大，请裁剪后再上传');
  }

  const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    name: file.name || '截图.jpg',
    mimeType: 'image/jpeg',
    base64Data,
    dataUrl,
    originalSize: file.size,
    compressedSize,
    width: targetWidth,
    height: targetHeight,
  };
}
