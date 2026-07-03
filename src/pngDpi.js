/** 300 DPI 对应的每米像素数 */
export function dpiToPpm(dpi) {
  return Math.round(dpi / 0.0254);
}

function readUint32(bytes, offset) {
  return (
    (bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  ) >>> 0;
}

function writeUint32(bytes, offset, value) {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

/** PNG chunk CRC32 */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createPhysChunk(dpi) {
  const ppm = dpiToPpm(dpi);
  const data = new Uint8Array(9);
  writeUint32(data, 0, ppm);
  writeUint32(data, 4, ppm);
  data[8] = 1; // 单位：米

  const type = new TextEncoder().encode('pHYs');
  const chunk = new Uint8Array(12 + data.length);
  writeUint32(chunk, 0, data.length);
  chunk.set(type, 4);
  chunk.set(data, 8);
  writeUint32(chunk, 8 + data.length, crc32(chunk.slice(4, 8 + data.length)));
  return chunk;
}

/**
 * 在 PNG 中写入或替换 pHYs 块（DPI 元数据），插入在 IHDR 之后
 */
export function setPngDpi(pngBytes, dpi = 300) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    if (pngBytes[i] !== signature[i]) {
      throw new Error('Invalid PNG file');
    }
  }

  const physChunk = createPhysChunk(dpi);
  const parts = [pngBytes.slice(0, 8)];

  let offset = 8;
  while (offset < pngBytes.length) {
    const length = readUint32(pngBytes, offset);
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    const chunkEnd = offset + 12 + length;
    const chunkBytes = pngBytes.slice(offset, chunkEnd);

    if (type !== 'pHYs') {
      parts.push(chunkBytes);
      if (type === 'IHDR') {
        parts.push(physChunk);
      }
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}

export async function canvasToPngBlob(canvas, dpi = 300) {
  const blob = await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png');
  });
  const buffer = await blob.arrayBuffer();
  const withDpi = setPngDpi(new Uint8Array(buffer), dpi);
  return new Blob([withDpi], { type: 'image/png' });
}

export async function downloadCanvasPng(canvas, filename, dpi = 300) {
  const blob = await canvasToPngBlob(canvas, dpi);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.click();
  URL.revokeObjectURL(url);
}
