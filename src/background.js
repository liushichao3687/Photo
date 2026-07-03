import { removeBackground } from '@imgly/background-removal';

let foregroundBlob = null;
let originalImageSrc = null;
let processingSrc = null;

const BG_CONFIG = {
  model: 'isnet_quint8',
  device: 'cpu',
  output: { format: 'image/png', type: 'foreground' },
};

const PROCESS_TIMEOUT_MS = 90000;
const MAX_PROCESS_SIZE = 1200;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const normalized = value.length === 3
    ? value.split('').map((c) => c + c).join('')
    : value;
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

/** 缩小大图，加快抠图速度 */
async function resizeForProcessing(imageSrc) {
  const img = await loadImage(imageSrc);
  const { naturalWidth: w, naturalHeight: h } = img;
  if (Math.max(w, h) <= MAX_PROCESS_SIZE) return imageSrc;

  const scale = MAX_PROCESS_SIZE / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * 简易背景替换（适用于白/浅色背景），作为 AI 抠图失败时的备用方案
 */
export async function simpleBackgroundReplace(imageSrc, bgColor, threshold = 42) {
  const img = await loadImage(imageSrc);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const sample = (x, y) => {
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const corners = [
    sample(0, 0),
    sample(width - 1, 0),
    sample(0, height - 1),
    sample(width - 1, height - 1),
  ];
  const bgSample = corners.reduce(
    (acc, [r, g, b]) => [acc[0] + r, acc[1] + g, acc[2] + b],
    [0, 0, 0]
  ).map((v) => v / corners.length);

  const [nr, ng, nb] = hexToRgb(bgColor);

  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - bgSample[0];
    const dg = data[i + 1] - bgSample[1];
    const db = data[i + 2] - bgSample[2];
    if (Math.sqrt(dr * dr + dg * dg + db * db) < threshold) {
      data[i] = nr;
      data[i + 1] = ng;
      data[i + 2] = nb;
    }
  }

  ctx.putImageData(new ImageData(data, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

export async function compositeWithBackground(foreground, bgColor) {
  const url = URL.createObjectURL(foreground);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function ensureForeground(imageSrc, onProgress) {
  if (foregroundBlob && originalImageSrc === imageSrc) {
    return { blob: foregroundBlob, mode: 'ai' };
  }

  originalImageSrc = imageSrc;
  processingSrc = await resizeForProcessing(imageSrc);

  try {
    foregroundBlob = await withTimeout(
      removeBackground(processingSrc, {
        ...BG_CONFIG,
        progress: (key, current, total) => {
          if (onProgress) onProgress('download', key, current, total);
        },
      }),
      PROCESS_TIMEOUT_MS,
      '智能抠图超时，请检查网络连接'
    );
    return { blob: foregroundBlob, mode: 'ai' };
  } catch (aiError) {
    console.warn('AI background removal failed, using fallback:', aiError);
    const fallbackUrl = await simpleBackgroundReplace(processingSrc, '#ffffff');
    const blob = await fetch(fallbackUrl).then((r) => r.blob());
    foregroundBlob = blob;
    return { blob, mode: 'fallback' };
  }
}

export function resetBackgroundCache() {
  foregroundBlob = null;
  originalImageSrc = null;
  processingSrc = null;
}

export function hasForegroundCache() {
  return foregroundBlob !== null;
}

export async function applyBackgroundColor(imageSrc, bgColor, onProgress) {
  const { blob, mode } = await ensureForeground(imageSrc, onProgress);

  if (mode === 'fallback') {
    return {
      dataUrl: await simpleBackgroundReplace(processingSrc || imageSrc, bgColor),
      mode: 'fallback',
    };
  }

  return {
    dataUrl: await compositeWithBackground(blob, bgColor),
    mode: 'ai',
  };
}
