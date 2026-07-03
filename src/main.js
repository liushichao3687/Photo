import Cropper from 'cropperjs';
import 'cropperjs/dist/cropper.css';
import {
  PHOTO_SIZES,
  PAPER_SIZES,
  DPI,
  getPhotoPx,
  getPaperPx,
  calcLayout,
} from './constants.js';
import { downloadCanvasPng } from './pngDpi.js';
import {
  applyBackgroundColor,
  resetBackgroundCache,
  hasForegroundCache,
} from './background.js';

// ── State ──
let cropper = null;
let currentSizeKey = '1inch';
let bgColor = '#ffffff';
let croppedCanvas = null;
let layoutOrientation = 'portrait';
let originalImageSrc = null;
let bgApplyToken = 0;

// ── DOM refs ──
const fileInput = document.getElementById('file-input');
const uploadZone = document.getElementById('upload-zone');
const uploadPlaceholder = document.getElementById('upload-placeholder');
const cropContainer = document.getElementById('crop-container');
const cropImage = document.getElementById('crop-image');
const cropControls = document.getElementById('crop-controls');
const layoutEmpty = document.getElementById('layout-empty');
const layoutWorkspace = document.getElementById('layout-workspace');
const paperSelect = document.getElementById('paper-size');
const layoutCanvas = document.getElementById('layout-canvas');
const layoutInfo = document.getElementById('layout-info');
const spacingInput = document.getElementById('spacing');
const marginInput = document.getElementById('margin');
const spacingValue = document.getElementById('spacing-value');
const marginValue = document.getElementById('margin-value');
const bgProcessingEl = document.getElementById('bg-processing');
const bgProcessingText = document.getElementById('bg-processing-text');

// ── Init paper select ──
function initPaperSelect() {
  paperSelect.innerHTML = Object.entries(PAPER_SIZES)
    .map(([key, s]) => `<option value="${key}">${s.label}</option>`)
    .join('');
}

// ── Upload ──
function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  resetBackgroundCache();
  originalImageSrc = null;
  const reader = new FileReader();
  reader.onload = (e) => {
    originalImageSrc = e.target.result;
    cropImage.src = originalImageSrc;
    uploadPlaceholder.hidden = true;
    cropContainer.hidden = false;
    cropControls.hidden = false;
    setBgProcessing(false);
    initCropper();
  };
  reader.readAsDataURL(file);
}

function initCropper() {
  if (cropper) cropper.destroy();
  const size = PHOTO_SIZES[currentSizeKey];
  const aspect = size.width / size.height;

  cropper = new Cropper(cropImage, {
    aspectRatio: aspect,
    viewMode: 1,
    dragMode: 'move',
    autoCropArea: 0.9,
    responsive: true,
    background: false,
  });
}

function destroyCropper() {
  if (cropper) {
    cropper.destroy();
    cropper = null;
  }
}

function resetUpload() {
  destroyCropper();
  resetBackgroundCache();
  originalImageSrc = null;
  bgApplyToken++;
  setBgProcessing(false);
  cropImage.src = '';
  uploadPlaceholder.hidden = false;
  cropContainer.hidden = true;
  cropControls.hidden = true;
  fileInput.value = '';
  croppedCanvas = null;
  layoutEmpty.hidden = false;
  layoutWorkspace.hidden = true;
}

function setBgProcessing(visible, text = '正在处理背景…') {
  bgProcessingEl.classList.toggle('is-active', visible);
  bgProcessingText.textContent = text;
  document.querySelectorAll('.color-btn, #custom-bg-color').forEach((el) => {
    el.disabled = visible;
  });
}

async function updatePhotoBackground(color) {
  if (!originalImageSrc || !cropper || bgProcessingEl.classList.contains('is-active')) return;

  bgColor = color;
  const token = ++bgApplyToken;
  const isFirstTime = !hasForegroundCache();

  setBgProcessing(true, isFirstTime ? '正在下载模型并抠图，请稍候…' : '正在更换背景色…');

  try {
    const result = await applyBackgroundColor(originalImageSrc, color, (stage, key, current, total) => {
      if (token !== bgApplyToken) return;
      if (stage === 'download' && total > 0) {
        const pct = Math.round((current / total) * 100);
        setBgProcessing(true, `正在下载 AI 模型… ${pct}%`);
      }
    });

    if (token !== bgApplyToken) return;

    cropper.replace(result.dataUrl, true);

    if (result.mode === 'fallback') {
      setBgProcessing(true, '已使用简易模式替换背景');
      await new Promise((r) => setTimeout(r, 1200));
    }
  } catch (err) {
    console.error('Background replacement failed:', err);
    if (token === bgApplyToken) {
      alert(`背景替换失败：${err.message || '未知错误'}\n\n请检查网络，或尝试换一张背景较简单的照片。`);
    }
  }

  if (token === bgApplyToken) {
    setBgProcessing(false);
  }
}

function selectBgColor(color, activeBtn = null) {
  document.querySelectorAll('.color-btn').forEach((b) => b.classList.remove('active'));
  if (activeBtn) {
    activeBtn.classList.add('active');
  }
  document.getElementById('custom-bg-color').value = color;
  updatePhotoBackground(color);
}

// ── Confirm crop ──
function confirmCrop() {
  if (!cropper) return;

  const { width, height } = getPhotoPx(currentSizeKey);
  const canvas = cropper.getCroppedCanvas({
    width,
    height,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
  });

  // 填充背景色
  const final = document.createElement('canvas');
  final.width = width;
  final.height = height;
  const ctx = final.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(canvas, 0, 0);

  croppedCanvas = final;
  layoutEmpty.hidden = true;
  layoutWorkspace.hidden = false;
  renderLayout();
  document.getElementById('step-layout').scrollIntoView({ behavior: 'smooth' });
}

// ── Layout rendering ──
function renderLayout() {
  if (!croppedCanvas) return;

  const paperKey = paperSelect.value;
  const landscape = layoutOrientation === 'landscape';
  const paper = getPaperPx(paperKey, landscape);
  const photo = getPhotoPx(currentSizeKey);
  const spacing = parseFloat(spacingInput.value);
  const margin = parseFloat(marginInput.value);

  const layout = calcLayout(
    paper.width,
    paper.height,
    photo.width,
    photo.height,
    spacing,
    margin
  );

  layoutCanvas.width = paper.width;
  layoutCanvas.height = paper.height;
  const ctx = layoutCanvas.getContext('2d');

  // 白色相纸背景
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, paper.width, paper.height);

  // 绘制裁剪线（浅色虚线参考）
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  for (const pos of layout.positions) {
    ctx.strokeRect(pos.x, pos.y, photo.width, photo.height);
  }

  // 绘制证件照
  for (const pos of layout.positions) {
    ctx.drawImage(croppedCanvas, pos.x, pos.y, photo.width, photo.height);
  }

  const paperLabel = PAPER_SIZES[paperKey].label;
  const photoLabel = PHOTO_SIZES[currentSizeKey].label;
  layoutInfo.innerHTML = `
    <div class="info-item"><strong>相纸</strong> ${paperLabel}</div>
    <div class="info-item"><strong>规格</strong> ${photoLabel}</div>
    <div class="info-item"><strong>排版</strong> ${layout.cols} 列 × ${layout.rows} 行 = ${layout.count} 张</div>
    <div class="info-item"><strong>分辨率</strong> ${paper.width} × ${paper.height} px (300 DPI)</div>
  `;
}

function downloadLayout() {
  if (!croppedCanvas) return;
  const paperKey = paperSelect.value;
  const paperLabel = PAPER_SIZES[paperKey].label.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '_');
  const photoLabel = PHOTO_SIZES[currentSizeKey].label;
  downloadCanvasPng(layoutCanvas, `证件照排版_${photoLabel}_${paperLabel}.png`, DPI);
}

function downloadSingle() {
  if (!croppedCanvas) return;
  const photo = PHOTO_SIZES[currentSizeKey];
  const photoLabel = photo.label.replace(/\s/g, '');
  downloadCanvasPng(
    croppedCanvas,
    `证件照_${photoLabel}_${photo.width}x${photo.height}mm.png`,
    DPI
  );
}

// ── Event listeners ──
uploadPlaceholder.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.click();
});

document.getElementById('crop-controls').addEventListener('click', (e) => {
  e.stopPropagation();
});

document.getElementById('btn-cancel-bg').addEventListener('click', () => {
  bgApplyToken++;
  resetBackgroundCache();
  setBgProcessing(false);
});

uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('drag-over');
});

uploadZone.addEventListener('dragleave', () => {
  uploadZone.classList.remove('drag-over');
});

uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  handleFile(e.dataTransfer.files[0]);
});

fileInput.addEventListener('change', (e) => {
  handleFile(e.target.files[0]);
});

// Size buttons
document.querySelectorAll('[data-size]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-size]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentSizeKey = btn.dataset.size;
    if (cropper) initCropper();
  });
});

// Background color
document.querySelectorAll('.color-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectBgColor(btn.dataset.color, btn);
  });
});

document.getElementById('custom-bg-color').addEventListener('change', (e) => {
  document.querySelectorAll('.color-btn').forEach((b) => b.classList.remove('active'));
  updatePhotoBackground(e.target.value);
});

document.getElementById('btn-reupload').addEventListener('click', resetUpload);
document.getElementById('btn-confirm-crop').addEventListener('click', confirmCrop);
document.getElementById('btn-back-crop').addEventListener('click', () => {
  document.getElementById('step-crop').scrollIntoView({ behavior: 'smooth' });
});
document.getElementById('btn-download').addEventListener('click', downloadLayout);
document.getElementById('btn-download-single').addEventListener('click', downloadSingle);

// Orientation
document.querySelectorAll('[data-orient]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-orient]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    layoutOrientation = btn.dataset.orient;
    renderLayout();
  });
});

paperSelect.addEventListener('change', renderLayout);

spacingInput.addEventListener('input', () => {
  spacingValue.textContent = `${spacingInput.value} mm`;
  renderLayout();
});

marginInput.addEventListener('input', () => {
  marginValue.textContent = `${marginInput.value} mm`;
  renderLayout();
});

initPaperSelect();
