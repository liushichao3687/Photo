/** 300 DPI 下 mm 转像素 */
export const mmToPx = (mm) => Math.round((mm / 25.4) * 300);

/** 证件照规格 (mm) */
export const PHOTO_SIZES = {
  '1inch': { label: '1 寸', width: 25, height: 35 },
  '2inch': { label: '2 寸', width: 35, height: 49 },
};

/** 相纸型号 (mm) */
export const PAPER_SIZES = {
  '5inch': { label: '5 寸 (89×127mm)', width: 89, height: 127 },
  '6inch': { label: '6 寸 (102×152mm)', width: 102, height: 152 },
  '7inch': { label: '7 寸 (127×178mm)', width: 127, height: 178 },
  '8inch': { label: '8 寸 (152×203mm)', width: 152, height: 203 },
  'a4': { label: 'A4 (210×297mm)', width: 210, height: 297 },
  'a5': { label: 'A5 (148×210mm)', width: 148, height: 210 },
};

export const DPI = 300;

export function getPhotoPx(sizeKey) {
  const s = PHOTO_SIZES[sizeKey];
  return { width: mmToPx(s.width), height: mmToPx(s.height) };
}

export function getPaperPx(paperKey, landscape = false) {
  const s = PAPER_SIZES[paperKey];
  const w = mmToPx(s.width);
  const h = mmToPx(s.height);
  return landscape ? { width: h, height: w } : { width: w, height: h };
}

/**
 * 计算相纸上能排多少张证件照
 */
export function calcLayout(paperW, paperH, photoW, photoH, spacingMm, marginMm) {
  const spacing = mmToPx(spacingMm);
  const margin = mmToPx(marginMm);
  const availW = paperW - margin * 2;
  const availH = paperH - margin * 2;

  const cols = Math.max(1, Math.floor((availW + spacing) / (photoW + spacing)));
  const rows = Math.max(1, Math.floor((availH + spacing) / (photoH + spacing)));
  const count = cols * rows;

  const gridW = cols * photoW + (cols - 1) * spacing;
  const gridH = rows * photoH + (rows - 1) * spacing;
  const offsetX = margin + (availW - gridW) / 2;
  const offsetY = margin + (availH - gridH) / 2;

  const positions = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      positions.push({
        x: offsetX + c * (photoW + spacing),
        y: offsetY + r * (photoH + spacing),
      });
    }
  }

  return { cols, rows, count, positions };
}
