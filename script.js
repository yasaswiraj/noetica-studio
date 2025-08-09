const upload = document.getElementById("upload");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const brightnessSlider = document.getElementById("brightness");
const contrastSlider = document.getElementById("contrast");
const grayscaleCheckbox = document.getElementById("grayscale");
const resetBtn = document.getElementById("resetBtn");

let originalImage = null; // acts as the working/base image the filters use
let preCropComposite = null; // full canvas (with filters) when entering crop mode
let activeNamedFilter = null; // currently selected named filter (sepia, vintage, etc.)
let initialFullImage = null; // immutable clone of first loaded image to allow undoing crops

upload.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = function (event) {
    const img = new Image();
    img.onload = function () {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      originalImage = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // deep clone for initial full image (so later structural edits don't mutate it)
      initialFullImage = new ImageData(new Uint8ClampedArray(originalImage.data), originalImage.width, originalImage.height);
      renderComposite();
    };
    img.src = event.target.result;
  };
  reader.readAsDataURL(file);
});

function renderComposite() {
  if (!originalImage) return;
  // Start from structural base (originalImage)
  const base = originalImage;
  const imageData = new ImageData(new Uint8ClampedArray(base.data), base.width, base.height);
  const data = imageData.data;

  // First apply named filter (single selection) if any
  if (activeNamedFilter) {
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i], g = data[i + 1], b = data[i + 2];
      [r, g, b] = applyNamedFilterToRGB(r, g, b, activeNamedFilter);
      data[i] = clamp(r); data[i + 1] = clamp(g); data[i + 2] = clamp(b);
    }
  }

  // Then apply adjustment sliders (brightness, contrast, grayscale) non-destructively
  const brightnessRaw = parseFloat(brightnessSlider.value); // 0..2
  const contrastRaw = parseFloat(contrastSlider.value);     // 0..2
  const brightnessOffset = (brightnessRaw - 1) * 128;
  const contrastFactor = contrastRaw;
  const grayscale = grayscaleCheckbox.checked;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]; let g = data[i + 1]; let b = data[i + 2];
    r = (r - 128) * contrastFactor + 128 + brightnessOffset;
    g = (g - 128) * contrastFactor + 128 + brightnessOffset;
    b = (b - 128) * contrastFactor + 128 + brightnessOffset;
    if (grayscale) { const avg = (r + g + b) / 3; r = g = b = avg; }
    data[i] = clamp(r); data[i + 1] = clamp(g); data[i + 2] = clamp(b);
  }
  ctx.putImageData(imageData, 0, 0);
}

function applyNamedFilterToRGB(r, g, b, type) {
  switch (type) {
    case 'sepia':
      return applySepia(r, g, b);
    case 'vintage':
      return applySepia(r * 0.9, g * 0.9, b * 0.9);
    case 'invert':
      return [255 - r, 255 - g, 255 - b];
    case 'highcontrast':
      const avg = (r + g + b) / 3; const bw = avg > 127 ? 255 : 0; return [bw, bw, bw];
    default:
      return [r, g, b];
  }
}

function applyNamedFilter(type) {
  if (!originalImage) return;
  activeNamedFilter = type; // set active filter only (no stacking)
  highlightActiveFilterButton();
  renderComposite();
}

function highlightActiveFilterButton() {
  const buttons = document.querySelectorAll('.filters button');
  buttons.forEach(btn => {
    const filter = btn.getAttribute('onclick');
    if (filter && activeNamedFilter && filter.includes(`'${activeNamedFilter}'`)) {
      btn.classList.add('active-filter');
    } else if (!filter || !filter.startsWith('applyNamedFilter')) {
      // skip non filter buttons like reset
    } else {
      btn.classList.remove('active-filter');
    }
  });
}

function applyFilters() { /* deprecated by renderComposite; kept for backward compatibility */ renderComposite(); }

function applySepia(r, g, b) {
  return [
    0.393 * r + 0.769 * g + 0.189 * b,
    0.349 * r + 0.686 * g + 0.168 * b,
    0.272 * r + 0.534 * g + 0.131 * b
  ];
}


function clamp(value) {
  return Math.min(255, Math.max(0, value));
}

// Event Listeners
brightnessSlider.addEventListener("input", renderComposite);
contrastSlider.addEventListener("input", renderComposite);
grayscaleCheckbox.addEventListener("change", renderComposite);
resetBtn.addEventListener("click", () => {
  if (!initialFullImage) return;
  // Restore original first-loaded image (undo all crops / rotations / filters)
  originalImage = new ImageData(new Uint8ClampedArray(initialFullImage.data), initialFullImage.width, initialFullImage.height);
  canvas.width = originalImage.width;
  canvas.height = originalImage.height;
  // Reset adjustments & filters
  brightnessSlider.value = 1;
  contrastSlider.value = 1;
  grayscaleCheckbox.checked = false;
  activeNamedFilter = null;
  highlightActiveFilterButton();
  // Clear any crop session state
  isCropMode = false;
  if (typeof cropModeBtn !== 'undefined') {
    cropModeBtn.textContent = 'Crop Mode';
  }
  applyCropBtn.disabled = true;
  preCropComposite = null;
  snapshotImageData = null;
  startX = startY = endX = endY = undefined;
  renderComposite();
});

// Add reset filter button behavior
const resetFilterBtn = document.getElementById('resetFilterBtn');
if (resetFilterBtn) {
  resetFilterBtn.addEventListener('click', () => {
    activeNamedFilter = null;
    highlightActiveFilterButton();
    renderComposite();
  });
}


const rotateLeftBtn = document.getElementById("rotateLeftBtn");
const rotateRightBtn = document.getElementById("rotateRightBtn");


rotateLeftBtn.addEventListener("click", () => rotateImageMatrix(-90));
rotateRightBtn.addEventListener("click", () => rotateImageMatrix(90));


function rotateImageMatrix(angleDegrees) {
  if (!originalImage) return;

  const angle = (angleDegrees * Math.PI) / 180;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const src = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const srcData = src.data;

  const w = canvas.width;
  const h = canvas.height;

  // New dimensions to fit rotated image
  const newW = Math.ceil(Math.abs(w * cosA) + Math.abs(h * sinA));
  const newH = Math.ceil(Math.abs(w * sinA) + Math.abs(h * cosA));

  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = newW;
  tempCanvas.height = newH;
  const tempCtx = tempCanvas.getContext("2d");
  const output = tempCtx.createImageData(newW, newH);

  const cx = w / 2;
  const cy = h / 2;
  const ncx = newW / 2;
  const ncy = newH / 2;

  for (let y = 0; y < newH; y++) {
    for (let x = 0; x < newW; x++) {
      // Translate to origin
      const xt = x - ncx;
      const yt = y - ncy;

      // Apply inverse rotation to find corresponding source pixel
      const srcX = Math.round(xt * cosA + yt * sinA + cx);
      const srcY = Math.round(-xt * sinA + yt * cosA + cy);

      if (srcX >= 0 && srcX < w && srcY >= 0 && srcY < h) {
        const srcIdx = (srcY * w + srcX) * 4;
        const dstIdx = (y * newW + x) * 4;
        output.data[dstIdx] = srcData[srcIdx];
        output.data[dstIdx + 1] = srcData[srcIdx + 1];
        output.data[dstIdx + 2] = srcData[srcIdx + 2];
        output.data[dstIdx + 3] = srcData[srcIdx + 3];
      }
    }
  }

  canvas.width = newW;
  canvas.height = newH;
  ctx.putImageData(output, 0, 0);
  originalImage = ctx.getImageData(0, 0, newW, newH); // structural base
  renderComposite();
}


const cropModeBtn = document.getElementById("cropModeBtn");
const applyCropBtn = document.getElementById("applyCropBtn");

let isCropMode = false;
let startX, startY, endX, endY;
let isDragging = false;
let snapshotImageData = null; // snapshot of canvas at crop start (without preview rectangle)

cropModeBtn.addEventListener("click", () => {
  isCropMode = !isCropMode;
  cropModeBtn.textContent = isCropMode ? "Cancel Crop" : "Crop Mode";
  applyCropBtn.disabled = !isCropMode;
  if (isCropMode) {
    // store current visible (filtered) composite so reset can restore it
    preCropComposite = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } else {
    if (preCropComposite) ctx.putImageData(preCropComposite, 0, 0);
    startX = startY = endX = endY = undefined;
    snapshotImageData = null;
    preCropComposite = null;
  }
});

canvas.addEventListener("mousedown", (e) => {
  if (!isCropMode || !originalImage) return;
  isDragging = true;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  startX = (e.clientX - rect.left) * scaleX;
  startY = (e.clientY - rect.top) * scaleY;
  endX = startX; // initialize
  endY = startY;
  snapshotImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
});

canvas.addEventListener("mousemove", (e) => {
  if (!isDragging || !isCropMode) return;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  endX = (e.clientX - rect.left) * scaleX;
  endY = (e.clientY - rect.top) * scaleY;

  if (snapshotImageData) ctx.putImageData(snapshotImageData, 0, 0);
  ctx.strokeStyle = "red";
  ctx.lineWidth = 1;
  const x = Math.min(startX, endX);
  const y = Math.min(startY, endY);
  const w = Math.abs(endX - startX);
  const h = Math.abs(endY - startY);
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
});

canvas.addEventListener("mouseup", (e) => {
  if (!isCropMode) return;
  isDragging = false;
  if (endX === undefined || endY === undefined) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    endX = (e.clientX - rect.left) * scaleX;
    endY = (e.clientY - rect.top) * scaleY;
  }
});

applyCropBtn.addEventListener("click", () => {
  if (!isCropMode || startX === undefined || endX === undefined) return;
  let x = Math.min(startX, endX);
  let y = Math.min(startY, endY);
  let width = Math.abs(endX - startX);
  let height = Math.abs(endY - startY);
  if (width < 1 || height < 1) { // nothing selected; just exit
    isCropMode = false;
    cropModeBtn.textContent = "Crop Mode";
    applyCropBtn.disabled = true;
    snapshotImageData = null;
    preCropComposite = null;
    startX = startY = endX = endY = undefined;
    return;
  }
  const startXi = Math.max(0, Math.min(canvas.width, Math.floor(x)));
  const startYi = Math.max(0, Math.min(canvas.height, Math.floor(y)));
  const endXi = Math.max(0, Math.min(canvas.width, Math.ceil(x + width)));
  const endYi = Math.max(0, Math.min(canvas.height, Math.ceil(y + height)));
  const finalW = Math.max(1, endXi - startXi);
  const finalH = Math.max(1, endYi - startYi);

  // Crop the base (originalImage) so future filter adjustments stay relative
  if (originalImage) {
    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = originalImage.width;
    baseCanvas.height = originalImage.height;
    const baseCtx = baseCanvas.getContext('2d');
    baseCtx.putImageData(originalImage, 0, 0);
    const baseCropped = baseCtx.getImageData(startXi, startYi, finalW, finalH);
    originalImage = baseCropped; // new structural base
  }
  canvas.width = finalW;
  canvas.height = finalH;
  renderComposite();

  isCropMode = false;
  cropModeBtn.textContent = "Crop Mode";
  applyCropBtn.disabled = true;
  snapshotImageData = null;
  preCropComposite = null;
  startX = startY = endX = endY = undefined;
});


