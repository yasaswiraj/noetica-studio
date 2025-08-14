const upload = document.getElementById("upload");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const brightnessSlider = document.getElementById("brightness");
const contrastSlider = document.getElementById("contrast");
const grayscaleCheckbox = document.getElementById("grayscale");
const resetBtn = document.getElementById("resetBtn");
// Re-added adjustment slider references
const exposureSlider = document.getElementById('exposure');
const saturationSlider = document.getElementById('saturation');
const temperatureSlider = document.getElementById('temperature');
const sharpnessSlider = document.getElementById('sharpness');

// New feature controls
const histStretchCheckbox = document.getElementById('histStretch');

// Blur radius control (for Blur filter)
const blurRadiusSlider = document.getElementById('blurRadius');

// Zoom state
let zoomScale = 1;
const zoomSlider = document.getElementById('zoomSlider');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomFitBtn = document.getElementById('zoomFitBtn');

let originalImage = null; // acts as the working/base image the filters use
let preCropComposite = null; // full canvas (with filters) when entering crop mode
let activeNamedFilter = null; // currently selected named filter (sepia, vintage, etc.)
let initialFullImage = null; // immutable clone of first loaded image to allow undoing crops
let currentRotationAngle = 0; // in degrees for arbitrary rotation (non-destructive now)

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
  const angle = currentRotationAngle;
  let workingImageData;
  if (angle !== 0) {
    workingImageData = getRotatedImageData(originalImage, angle);
  } else {
    const base = originalImage;
    workingImageData = new ImageData(new Uint8ClampedArray(base.data), base.width, base.height);
  }
  const data = workingImageData.data;
  // Apply named filter first
  if (activeNamedFilter) {
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i], g = data[i + 1], b = data[i + 2];
      [r, g, b] = applyNamedFilterToRGB(r, g, b, activeNamedFilter);
      data[i] = clamp(r); data[i + 1] = clamp(g); data[i + 2] = clamp(b);
    }
  }
  // Adjustments
  const brightnessRaw = parseFloat(brightnessSlider.value);
  const contrastRaw = parseFloat(contrastSlider.value);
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
  // Resize canvas if rotation changed dimensions WITHOUT forcing parent layout relayout
  if (canvas.width !== workingImageData.width || canvas.height !== workingImageData.height) {
    // Keep wrapper stable: only set canvas width/height attributes (bitmap size) and avoid parent size thrash
    canvas.width = workingImageData.width;
    canvas.height = workingImageData.height;
  }
  ctx.putImageData(workingImageData, 0, 0);
  // Reapply zoom transform to keep visual scaling consistent
  applyZoom();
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
    // Blur handled separately since it needs neighborhood; fallthrough to default for per-pixel path
    default:
      return [r, g, b];
  }
}

function applyBlurToImageData(imageData, radius = 2) {
  // Simple box blur; for speed, do separable blur
  const { width: w, height: h, data } = imageData;
  const src = new Uint8ClampedArray(data);
  const tmp = new Uint8ClampedArray(data.length);
  const r = Math.max(1, Math.floor(radius));
  const kernelSize = 2 * r + 1;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
    const row = y * w;
    // initialize window
    for (let x = -r; x <= r; x++) {
      const xi = Math.min(w - 1, Math.max(0, x));
      const idx = (row + xi) * 4;
      sumR += src[idx]; sumG += src[idx + 1]; sumB += src[idx + 2]; sumA += src[idx + 3];
    }
    for (let x = 0; x < w; x++) {
      const outIdx = (row + x) * 4;
      tmp[outIdx] = sumR / kernelSize;
      tmp[outIdx + 1] = sumG / kernelSize;
      tmp[outIdx + 2] = sumB / kernelSize;
      tmp[outIdx + 3] = sumA / kernelSize;
      // slide window
      const xOut = Math.max(0, x - r);
      const xIn = Math.min(w - 1, x + r + 1);
      const idxOut = (row + xOut) * 4;
      const idxIn = (row + xIn) * 4;
      sumR += src[idxIn] - src[idxOut];
      sumG += src[idxIn + 1] - src[idxOut + 1];
      sumB += src[idxIn + 2] - src[idxOut + 2];
      sumA += src[idxIn + 3] - src[idxOut + 3];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
    // initialize window
    for (let y = -r; y <= r; y++) {
      const yi = Math.min(h - 1, Math.max(0, y));
      const idx = (yi * w + x) * 4;
      sumR += tmp[idx]; sumG += tmp[idx + 1]; sumB += tmp[idx + 2]; sumA += tmp[idx + 3];
    }
    for (let y = 0; y < h; y++) {
      const outIdx = (y * w + x) * 4;
      data[outIdx] = sumR / kernelSize;
      data[outIdx + 1] = sumG / kernelSize;
      data[outIdx + 2] = sumB / kernelSize;
      data[outIdx + 3] = sumA / kernelSize;
      // slide window
      const yOut = Math.max(0, y - r);
      const yIn = Math.min(h - 1, y + r + 1);
      const idxOut = (yOut * w + x) * 4;
      const idxIn = (yIn * w + x) * 4;
      sumR += tmp[idxIn] - tmp[idxOut];
      sumG += tmp[idxIn + 1] - tmp[idxOut + 1];
      sumB += tmp[idxIn + 2] - tmp[idxOut + 2];
      sumA += tmp[idxIn + 3] - tmp[idxOut + 3];
    }
  }
  return imageData;
}

// Laplacian sharpen function
function applyLaplacianSharpen(imageData, amount=1){
  if(amount<=0) return imageData;
  const {width:w,height:h,data} = imageData;
  const src = new Uint8ClampedArray(data);
  const kernel = [0,-1,0,-1,4,-1,0,-1,0];
  for(let y=1;y<h-1;y++){
    for(let x=1;x<w-1;x++){
      let sumR=0,sumG=0,sumB=0,ki=0;
      for(let ky=-1;ky<=1;ky++){
        for(let kx=-1;kx<=1;kx++){
          const idx = ((y+ky)*w + (x+kx))*4;
            const k = kernel[ki++];
            sumR += src[idx]*k; sumG += src[idx+1]*k; sumB += src[idx+2]*k;
        }
      }
      const o = (y*w + x)*4;
      data[o]   = clamp(src[o]   + amount*sumR);
      data[o+1] = clamp(src[o+1] + amount*sumG);
      data[o+2] = clamp(src[o+2] + amount*sumB);
    }
  }
  return imageData;
}

// Update renderComposite to handle blur and new adjustments
const _renderCompositeCore = renderComposite;
renderComposite = function(){
  if (!originalImage) return;
  const angle = currentRotationAngle;
  let working = (angle !== 0) ? getRotatedImageData(originalImage, angle)
                              : new ImageData(new Uint8ClampedArray(originalImage.data), originalImage.width, originalImage.height);
  if (activeNamedFilter === 'blur') {
    const raw = blurRadiusSlider ? parseInt(blurRadiusSlider.value, 10) || 0 : 0;
    // Non-linear mapping: quadratic scale up to radius ~ (raw^2)/250 + raw/5 (cap to 150)
    let radius = raw <= 0 ? 0 : Math.min(150, Math.round(raw*0.2 + (raw*raw)/250));
    if (radius > 0) {
      working = applyBlurToImageData(working, radius);
    }
  } else if (activeNamedFilter) {
    const d = working.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      [r, g, b] = applyNamedFilterToRGB(r, g, b, activeNamedFilter);
      d[i] = clamp(r); d[i + 1] = clamp(g); d[i + 2] = clamp(b);
    }
  }

  // Apply adjustments (exposure, temperature, saturation, brightness, contrast, grayscale)
  const d2 = working.data;
  const exposure = parseFloat(exposureSlider?.value ?? 1) || 1; // scale multiply
  const sat = parseFloat(saturationSlider?.value ?? 1) || 1;    // 0..2
  const tempNorm = (parseFloat(temperatureSlider?.value ?? 0) || 0) / 100; // -1..1
  const brightnessRaw = parseFloat(brightnessSlider.value);
  const contrastRaw = parseFloat(contrastSlider.value);
  const brightnessOffset = (brightnessRaw - 1) * 128;
  const contrastFactor = contrastRaw;
  const grayscale = grayscaleCheckbox.checked;
  const rScale = 1 + 0.1 * tempNorm; // +/-10% on red
  const gScale = 1 + 0.02 * tempNorm; // subtle on green
  const bScale = 1 - 0.1 * tempNorm; // inverse on blue
  for (let i = 0; i < d2.length; i += 4) {
    let r = d2[i]; let g = d2[i + 1]; let b = d2[i + 2];
    // exposure
    r *= exposure; g *= exposure; b *= exposure;
    // temperature
    r *= rScale; g *= gScale; b *= bScale;
    // saturation via luma lerp
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = luma + (r - luma) * sat;
    g = luma + (g - luma) * sat;
    b = luma + (b - luma) * sat;
    // contrast + brightness centered at 128
    r = (r - 128) * contrastFactor + 128 + brightnessOffset;
    g = (g - 128) * contrastFactor + 128 + brightnessOffset;
    b = (b - 128) * contrastFactor + 128 + brightnessOffset;
    // grayscale last
    if (grayscale) { const avg = (r + g + b) / 3; r = g = b = avg; }
    d2[i] = clamp(r); d2[i + 1] = clamp(g); d2[i + 2] = clamp(b);
  }

  // Commit to canvas
  if (canvas.width !== working.width || canvas.height !== working.height) { canvas.width = working.width; canvas.height = working.height; }
  ctx.putImageData(working, 0, 0);
  applyZoom();
}

// Extend pipeline after definition of renderComposite with post passes
const __baseRender = renderComposite;
renderComposite = function(){
  __baseRender();
  if(!originalImage) return;
  // Post passes operate on current canvas pixels
  let imgData = ctx.getImageData(0,0,canvas.width,canvas.height);
  let changed=false;
  if(histStretchCheckbox?.checked){
    histogramStretchRGB(imgData); changed=true;
  }
  const sharpAmt = parseFloat(sharpnessSlider?.value||'0')||0;
  if(sharpAmt>0){ applyLaplacianSharpen(imgData, sharpAmt); changed=true; }
  if(changed){
    ctx.putImageData(imgData,0,0);
  }
  applyZoom();
}

function applyNamedFilter(type) {
  if (!originalImage) return;
  activeNamedFilter = type; // set active filter only (no stacking)
  // Enable blur radius control only for blur filter
  if (blurRadiusSlider) {
    blurRadiusSlider.disabled = type !== 'blur';
    if (type === 'blur' && (!blurRadiusSlider.value || parseInt(blurRadiusSlider.value,10) === 0)) {
      blurRadiusSlider.value = '8';
    }
  }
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
// New adjustment listeners
exposureSlider?.addEventListener('input', renderComposite);
saturationSlider?.addEventListener('input', renderComposite);
temperatureSlider?.addEventListener('input', renderComposite);
sharpnessSlider?.addEventListener('input', renderComposite);

grayscaleCheckbox.addEventListener("change", renderComposite);
resetBtn.addEventListener("click", () => {
  if (!initialFullImage) return;
  originalImage = new ImageData(new Uint8ClampedArray(initialFullImage.data), initialFullImage.width, initialFullImage.height);
  canvas.width = originalImage.width;
  canvas.height = originalImage.height;
  // reset adjustments
  exposureSlider && (exposureSlider.value = 1);
  brightnessSlider.value = 1;
  contrastSlider.value = 1;
  saturationSlider && (saturationSlider.value = 1);
  temperatureSlider && (temperatureSlider.value = 0);
  sharpnessSlider && (sharpnessSlider.value = 0);
  grayscaleCheckbox.checked = false;
  activeNamedFilter = null;
  // Reset and disable blur control
  if (blurRadiusSlider) { blurRadiusSlider.value = '8'; blurRadiusSlider.disabled = true; }
  currentRotationAngle = 0;
  rotationSlider && (rotationSlider.value = 0);
  rotationInput && (rotationInput.value = 0);
  highlightActiveFilterButton();
  isCropMode = false;
  if (typeof cropModeBtn !== 'undefined') { cropModeBtn.textContent = 'Crop Mode'; }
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
    if (blurRadiusSlider) blurRadiusSlider.disabled = true;
    highlightActiveFilterButton();
    renderComposite();
  });
}

// When adjusting blur radius, re-render if blur is active
blurRadiusSlider?.addEventListener('input', () => {
  if (activeNamedFilter === 'blur') {
    renderComposite();
  }
});


const rotateLeftBtn = document.getElementById("rotateLeftBtn");
const rotateRightBtn = document.getElementById("rotateRightBtn");


rotateLeftBtn.addEventListener("click", () => { currentRotationAngle -= 90; normalizeRotation(); renderComposite(); });
rotateRightBtn.addEventListener("click", () => { currentRotationAngle += 90; normalizeRotation(); renderComposite(); });
function normalizeRotation(){ currentRotationAngle = ((currentRotationAngle + 180) % 360 + 360) % 360 - 180; rotationSlider.value = currentRotationAngle; rotationInput.value = currentRotationAngle; }

function getRotatedImageData(srcImageData, angleDeg) {
  const angle = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const w = srcImageData.width, h = srcImageData.height;
  const newW = Math.ceil(Math.abs(w * cosA) + Math.abs(h * sinA));
  const newH = Math.ceil(Math.abs(w * sinA) + Math.abs(h * cosA));
  const offCanvas = document.createElement('canvas');
  offCanvas.width = newW; offCanvas.height = newH;
  const octx = offCanvas.getContext('2d');
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = w; tmpCanvas.height = h;
  tmpCanvas.getContext('2d').putImageData(srcImageData, 0, 0);
  octx.translate(newW / 2, newH / 2);
  octx.rotate(angle);
  octx.drawImage(tmpCanvas, -w / 2, -h / 2);
  return octx.getImageData(0, 0, newW, newH);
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
  // Before cropping, if rotation active, flatten rotation into base
  if (currentRotationAngle !== 0 && originalImage) {
    originalImage = getRotatedImageData(originalImage, currentRotationAngle);
    currentRotationAngle = 0;
    rotationSlider && (rotationSlider.value = 0);
    rotationInput && (rotationInput.value = 0);
  }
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

  // Crop the base (originalImage)
  if (originalImage) {
    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = originalImage.width;
    baseCanvas.height = originalImage.height;
    const baseCtx = baseCanvas.getContext('2d');
    baseCtx.putImageData(originalImage, 0, 0);
    const baseCropped = baseCtx.getImageData(startXi, startYi, finalW, finalH);
    originalImage = baseCropped;
  }
  canvas.width = finalW; canvas.height = finalH;
  renderComposite();

  isCropMode = false;
  cropModeBtn.textContent = "Crop Mode";
  applyCropBtn.disabled = true;
  snapshotImageData = null;
  preCropComposite = null;
  startX = startY = endX = endY = undefined;
});

rotationSlider?.addEventListener('input', (e) => {
  const val = parseInt(e.target.value,10);
  currentRotationAngle = val;
  rotationInput.value = val;
  renderComposite();
});
rotationInput?.addEventListener('input', (e) => {
  let val = parseInt(e.target.value,10);
  if (isNaN(val)) val = 0;
  val = Math.max(-180, Math.min(180, val));
  rotationSlider.value = val;
  currentRotationAngle = val;
  renderComposite();
});


const downloadBtn = document.getElementById('downloadBtn');
const exportFormatSelect = document.getElementById('exportFormat');
const exportQualitySlider = document.getElementById('exportQuality');
const qualityRow = document.getElementById('qualityRow');

// Histogram stretch and Laplacian sharpen functions
function histogramStretchRGB(imageData){
  const d = imageData.data;
  let rMin=255,gMin=255,bMin=255,rMax=0,gMax=0,bMax=0;
  for(let i=0;i<d.length;i+=4){
    const r=d[i],g=d[i+1],b=d[i+2];
    if(r<rMin)rMin=r; if(r>rMax)rMax=r;
    if(g<gMin)gMin=g; if(g>gMax)gMax=g;
    if(b<bMin)bMin=b; if(b>bMax)bMax=b;
  }
  const rRange = Math.max(1,rMax-rMin);
  const gRange = Math.max(1,gMax-gMin);
  const bRange = Math.max(1,bMax-bMin);
  for(let i=0;i<d.length;i+=4){
    d[i]   = ((d[i]-rMin)*255)/rRange;
    d[i+1] = ((d[i+1]-gMin)*255)/gRange;
    d[i+2] = ((d[i+2]-bMin)*255)/bRange;
  }
  return imageData;
}
function applyLaplacianSharpen(imageData, amount=1){
  if(amount<=0) return imageData;
  const {width:w,height:h,data} = imageData;
  const src = new Uint8ClampedArray(data);
  const kernel = [0,-1,0,-1,4,-1,0,-1,0];
  for(let y=1;y<h-1;y++){
    for(let x=1;x<w-1;x++){
      let sumR=0,sumG=0,sumB=0,ki=0;
      for(let ky=-1;ky<=1;ky++){
        for(let kx=-1;kx<=1;kx++){
          const idx = ((y+ky)*w + (x+kx))*4;
            const k = kernel[ki++];
            sumR += src[idx]*k; sumG += src[idx+1]*k; sumB += src[idx+2]*k;
        }
      }
      const o = (y*w + x)*4;
      data[o]   = clamp(src[o]   + amount*sumR);
      data[o+1] = clamp(src[o+1] + amount*sumG);
      data[o+2] = clamp(src[o+2] + amount*sumB);
    }
  }
  return imageData;
}

// Event listeners for new controls
histStretchCheckbox?.addEventListener('change', renderComposite);

if (downloadBtn) {
  downloadBtn.addEventListener('click', () => {
    renderComposite();
    const fmt = exportFormatSelect?.value || 'png';
    let mime = 'image/png';
    if(fmt==='jpeg') mime='image/jpeg';
    else if(fmt==='webp') mime='image/webp';
    const quality = (!exportQualitySlider?.disabled && exportQualitySlider?.value) ? parseFloat(exportQualitySlider.value) : 0.92;
    let dataURL;
    if(mime==='image/png') {
      dataURL = canvas.toDataURL(mime);
    } else {
      dataURL = canvas.toDataURL(mime, quality);
    }
    const link = document.createElement('a');
    link.download = `edited-image.${fmt}`;
    link.href = dataURL;
    link.click();
  });
}
exportFormatSelect?.addEventListener('change', ()=>{
  const fmt = exportFormatSelect.value;
  const lossy = (fmt==='jpeg'||fmt==='webp');
  exportQualitySlider.disabled = !lossy;
});

// Ensure zoom reapplied after each render (canvas size can change on rotation)
const _origRenderComposite = renderComposite;
renderComposite = function(){
  // call original pipeline
  try { _origRenderComposite(); } finally { applyZoom(); }
}

// Add (or restore) zoom helpers if missing
if (typeof applyZoom === 'undefined') {
  function applyZoom(){
    const wrap = document.querySelector('.canvas-wrap');
    if(!wrap) return;
    canvas.style.transformOrigin = 'center center';
    canvas.style.transform = `scale(${zoomScale})`;
  }
  function zoomTo(value){
    zoomScale = Math.max(0.1, Math.min(4, value));
    if(zoomSlider) zoomSlider.value = String(zoomScale);
    applyZoom();
  }
  // Event listeners
  zoomSlider?.addEventListener('input', e => zoomTo(parseFloat(e.target.value)));
  zoomInBtn?.addEventListener('click', () => zoomTo(zoomScale + 0.1));
  zoomOutBtn?.addEventListener('click', () => zoomTo(zoomScale - 0.1));
  zoomFitBtn?.addEventListener('click', () => {
    const wrap = document.querySelector('.canvas-wrap');
    if(!wrap || !canvas.width || !canvas.height) return;
    const availableW = wrap.clientWidth - 16;
    const availableH = wrap.clientHeight - 16;
    const scale = Math.min(4, Math.max(0.1, Math.min(availableW / canvas.width, availableH / canvas.height)));
    zoomTo(scale);
  });
  window.addEventListener('load', () => applyZoom());
}

// Initialize zoom at 1 on first load
window.addEventListener('load', () => { applyZoom(); drawHistogram(); });

function drawHistogram(){
  const hCanvas = document.getElementById('histogramCanvas');
  if(!hCanvas || !canvas.width || !canvas.height) return;
  const hctx = hCanvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const imgData = ctx.getImageData(0,0,w,h);
  const data = imgData.data;
  const binsR = new Uint32Array(256);
  const binsG = new Uint32Array(256);
  const binsB = new Uint32Array(256);
  for(let i=0;i<data.length;i+=4){
    binsR[data[i]]++;
    binsG[data[i+1]]++;
    binsB[data[i+2]]++;
  }
  // find max
  let maxCount = 0;
  for(let i=0;i<256;i++){
    if(binsR[i]>maxCount) maxCount=binsR[i];
    if(binsG[i]>maxCount) maxCount=binsG[i];
    if(binsB[i]>maxCount) maxCount=binsB[i];
  }
  hctx.clearRect(0,0,hCanvas.width,hCanvas.height);
  const scaleY = (hCanvas.height-4)/maxCount;
  for(let x=0;x<256;x++){
    const rH = binsR[x]*scaleY;
    const gH = binsG[x]*scaleY;
    const bH = binsB[x]*scaleY;
    // draw stacked or overlaid with transparency
    hctx.globalAlpha = 0.5; hctx.fillStyle = '#f44'; hctx.fillRect(x, hCanvas.height - rH, 1, rH);
    hctx.globalAlpha = 0.5; hctx.fillStyle = '#4f4'; hctx.fillRect(x, hCanvas.height - gH, 1, gH);
    hctx.globalAlpha = 0.5; hctx.fillStyle = '#44f'; hctx.fillRect(x, hCanvas.height - bH, 1, bH);
  }
  hctx.globalAlpha = 1;
}

// After any composite updates, also update histogram
const _renderWithHist = renderComposite;
renderComposite = function(){
  _renderWithHist();
  drawHistogram();
}


