const HTML5_QRCODE_CDN = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";
const ZBAR_POLYFILL_CDN =
  "https://cdn.jsdelivr.net/npm/@undecaf/barcode-detector-polyfill@0.9.24/+esm";
const NATIVE_BARCODE_FORMATS = [
  "qr_code",
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "code_93",
  "itf",
  "codabar"
];
const TRACK_INTERVAL_MS = 65;
const POLYFILL_TRACK_INTERVAL_MS = 110;
const POLYFILL_MAX_FRAME_DIM = 960;
const TRACK_LOST_MS = 280;
const LOCK_HOLD_MS = 240;

const FRONT_CAMERA_RE = /\b(front|user|selfie)\b|facing\s+front/i;
const REAR_CAMERA_RE = /\b(back|rear|environment)\b|facing\s+back/i;
const AUX_LENS_RE =
  /ultra[\s-]?wide|super[\s-]?macro|close[\s-]?up|0\.[56]x|macro|telephoto|periscope|\btele\b|\b(?:2|3|5|10)x\b|\bzoom\b|\bdepth\b|\btof\b|\baux(?:iliary)?\b|mono|infrared|\bir\b|wide[\s-]?angle/i;
const MAIN_CAMERA_RE = /\b(main|primary)\b|camera2?\s*0\b/i;

let html5QrInstance = null;
let loadScriptPromise = null;
let polyfillDetectorPromise = null;
let scannerSessionId = 0;
let tuningTimer = null;
let lockTimer = null;
let trackRafId = null;
let activeReaderId = null;
let torchState = false;
let torchSupportedState = false;
let focusModeContinuous = false;
let zoomPresets = [];
let zoomIndex = 0;
let currentZoomValue = null;
let userAdjustedZoom = false;

export function isIOSDevice(
  userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "",
  platform = typeof navigator !== "undefined" ? navigator.platform : "",
  maxTouchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0
) {
  if (/iPad|iPhone|iPod/i.test(userAgent)) return true;
  if (platform === "MacIntel" && maxTouchPoints > 1) return true;
  return false;
}

export function computeQrBox(viewfinderWidth, viewfinderHeight) {
  const safeW = Math.max(100, Math.floor(viewfinderWidth || 300));
  const safeH = Math.max(100, Math.floor(viewfinderHeight || 220));
  const maxW = Math.max(50, safeW - 12);
  const maxH = Math.max(50, safeH - 12);
  // Keep horizontal width generous for 1D barcodes while giving square QR codes enough vertical height in compact viewfinders.
  const width = Math.min(maxW, Math.max(200, Math.floor(safeW * 0.92)));
  const height = Math.min(maxH, Math.max(120, Math.floor(Math.min(safeH * 0.86, width * 0.78))));
  return { width, height };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeStageBox(left, top, right, bottom, stageWidth, stageHeight, pad = 8) {
  const safeW = Math.max(100, Number(stageWidth) || 0);
  const safeH = Math.max(80, Number(stageHeight) || 0);
  const edgePad = 8;
  const maxBoxW = Math.max(40, safeW - edgePad * 2);
  const maxBoxH = Math.max(36, safeH - edgePad * 2);
  const minW = Math.min(56, maxBoxW);
  const minH = Math.min(44, maxBoxH);

  let l = left - pad;
  let t = top - pad;
  let r = right + pad;
  let b = bottom + pad;

  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const w = clamp(r - l, minW, maxBoxW);
  const h = clamp(b - t, minH, maxBoxH);

  l = clamp(cx - w / 2, edgePad, safeW - edgePad - w);
  t = clamp(cy - h / 2, edgePad, safeH - edgePad - h);
  r = l + w;
  b = t + h;

  return { left: l, top: t, right: r, bottom: b, width: w, height: h };
}

export function mapVideoBoxToStage(detection, videoWidth, videoHeight, stageWidth, stageHeight) {
  if (
    !detection ||
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    !Number.isFinite(stageWidth) ||
    !Number.isFinite(stageHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    stageWidth <= 0 ||
    stageHeight <= 0
  ) {
    return null;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const pts = Array.isArray(detection.cornerPoints) ? detection.cornerPoints : [];
  let validPoints = 0;
  for (const pt of pts) {
    if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
      validPoints += 1;
    }
  }

  if (validPoints < 2 && detection.boundingBox) {
    const bb = detection.boundingBox;
    if (
      Number.isFinite(bb.x) &&
      Number.isFinite(bb.y) &&
      Number.isFinite(bb.width) &&
      Number.isFinite(bb.height)
    ) {
      minX = bb.x;
      minY = bb.y;
      maxX = bb.x + bb.width;
      maxY = bb.y + bb.height;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }

  // Account for object-fit: cover scaling and symmetric crop offsets.
  const scale = Math.max(stageWidth / videoWidth, stageHeight / videoHeight);
  const offsetX = (stageWidth - videoWidth * scale) / 2;
  const offsetY = (stageHeight - videoHeight * scale) / 2;

  const left = minX * scale + offsetX;
  const top = minY * scale + offsetY;
  const right = maxX * scale + offsetX;
  const bottom = maxY * scale + offsetY;

  if (right < 0 || bottom < 0 || left > stageWidth || top > stageHeight) {
    return null;
  }

  return normalizeStageBox(left, top, right, bottom, stageWidth, stageHeight, 8);
}

export function extractDecodedReticleBox(decodedResult, stageWidth, stageHeight, lastTrackedBox = null) {
  if (lastTrackedBox && Number.isFinite(lastTrackedBox.left) && Number.isFinite(lastTrackedBox.right)) {
    return lastTrackedBox;
  }
  if (!Number.isFinite(stageWidth) || !Number.isFinite(stageHeight) || stageWidth <= 0 || stageHeight <= 0) {
    return null;
  }

  const rawPoints = decodedResult?.result?.resultPoints;
  if (Array.isArray(rawPoints) && rawPoints.length >= 2) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const pt of rawPoints) {
      const px = Number(pt?.x);
      const py = Number(pt?.y);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
        count += 1;
      }
    }
    if (count >= 2 && maxX > minX) {
      const qrBox = computeQrBox(stageWidth, stageHeight);
      const cropLeft = (stageWidth - qrBox.width) / 2;
      const cropTop = (stageHeight - qrBox.height) / 2;
      return normalizeStageBox(
        cropLeft + minX,
        cropTop + minY,
        cropLeft + maxX,
        cropTop + maxY,
        stageWidth,
        stageHeight,
        10
      );
    }
  }

  const formatName = String(decodedResult?.result?.format?.formatName || "").toUpperCase();
  const isQr = formatName.includes("QR");
  const targetW = isQr ? Math.min(stageWidth, stageHeight) * 0.56 : stageWidth * 0.66;
  const targetH = isQr ? targetW : Math.max(52, stageHeight * 0.36);
  const left = (stageWidth - targetW) / 2;
  const top = (stageHeight - targetH) / 2;
  return normalizeStageBox(left, top, left + targetW, top + targetH, stageWidth, stageHeight, 0);
}

export function computeCornerTransforms(box, stageWidth, stageHeight) {
  if (
    !box ||
    !Number.isFinite(stageWidth) ||
    !Number.isFinite(stageHeight) ||
    stageWidth <= 0 ||
    stageHeight <= 0
  ) {
    return null;
  }
  return {
    tlX: Math.round(box.left),
    tlY: Math.round(box.top),
    trX: -Math.round(stageWidth - box.right),
    trY: Math.round(box.top),
    blX: Math.round(box.left),
    blY: -Math.round(stageHeight - box.bottom),
    brX: -Math.round(stageWidth - box.right),
    brY: -Math.round(stageHeight - box.bottom)
  };
}

export function computeZoomPresets(zoomCap) {
  if (!zoomCap || typeof zoomCap !== "object") return [];
  const min = Number(zoomCap.min);
  const max = Number(zoomCap.max);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];

  const candidates = [1, 1.5, 2, 2.5];
  const presets = [];
  for (const value of candidates) {
    if (value >= min && value <= max) {
      presets.push(Number(value.toFixed(1)));
    }
  }
  if (presets.length === 0) {
    presets.push(Number(min.toFixed(1)));
    if (max > min) presets.push(Number(Math.min(max, min + 1).toFixed(1)));
  } else if (presets.length === 1 && max > presets[0] + 0.15) {
    presets.push(Number(Math.min(max, presets[0] + 1).toFixed(1)));
  }
  return Array.from(new Set(presets));
}

export function pickInitialZoomIndex(presets, ios) {
  if (!Array.isArray(presets) || presets.length <= 1 || !ios) return 0;
  // Non-Pro iPhones (e.g. iPhone 12) lack macro focus; 2x zoom lets users hold 1D barcodes
  // at a crisp focal distance (15-20 cm) while keeping bar edges wide enough for ZXing.
  const idx2 = presets.findIndex((z) => z >= 2);
  if (idx2 > 0) return idx2;
  const idx15 = presets.findIndex((z) => z >= 1.5);
  return idx15 > 0 ? idx15 : 0;
}

export function selectPreferredAndroidCamera(cameras) {
  if (!Array.isArray(cameras) || cameras.length === 0) return null;
  const valid = cameras.filter((cam) => cam && typeof cam.id === "string" && cam.id.trim().length > 0);
  if (valid.length === 0) return null;

  const hasLabels = valid.some((cam) => typeof cam.label === "string" && cam.label.trim().length > 0);
  if (!hasLabels) return null;

  const nonFront = valid.filter((cam) => !FRONT_CAMERA_RE.test(cam.label || ""));
  if (nonFront.length === 0) return null;

  const explicitRear = nonFront.filter((cam) => REAR_CAMERA_RE.test(cam.label || ""));
  const rearPool = explicitRear.length > 0 ? explicitRear : nonFront;

  const primaryPool = rearPool.filter((cam) => !AUX_LENS_RE.test(cam.label || ""));
  const candidates = primaryPool.length > 0 ? primaryPool : rearPool;

  const explicitMain = candidates.find((cam) => MAIN_CAMERA_RE.test(cam.label || ""));
  if (explicitMain) return explicitMain;

  const indexed = candidates
    .map((cam) => {
      const m = String(cam.label || "").match(/camera2?\s*(\d+)/i);
      return { cam, idx: m ? Number(m[1]) : Infinity };
    })
    .filter((entry) => Number.isFinite(entry.idx));

  if (indexed.length > 0) {
    indexed.sort((a, b) => a.idx - b.idx);
    return indexed[0].cam;
  }

  return candidates[0];
}

export function classifyScannerError(err, ios = isIOSDevice()) {
  const name = err?.name || "";
  const rawMessage = typeof err === "string" ? err : err?.message || "";
  const combined = `${name} ${rawMessage}`.toLowerCase();

  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError" ||
    combined.includes("permission") ||
    combined.includes("notallowederror")
  ) {
    return {
      code: "permission-denied",
      title: "Camera Permission Blocked",
      canRetry: true,
      message: ios
        ? "Camera permission is blocked. Tap aA (or the settings icon) in the address bar → Website Settings → Camera → Allow, then tap Retry Camera."
        : "Camera permission is blocked. Tap the lock/settings icon in the address bar → Permissions → Camera → Allow, then tap Retry Camera."
    };
  }

  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    combined.includes("notfounderror") ||
    combined.includes("no camera")
  ) {
    return {
      code: "not-found",
      title: "Camera Not Found",
      canRetry: false,
      message: "No camera was found on this device. Choose an image from Gallery or type the code manually below."
    };
  }

  if (
    name === "NotReadableError" ||
    name === "TrackStartError" ||
    name === "AbortError" ||
    combined.includes("notreadableerror") ||
    combined.includes("in use")
  ) {
    return {
      code: "camera-busy",
      title: "Camera Unavailable",
      canRetry: true,
      message: "Camera is busy in another app or tab. Close other camera apps and tap Retry Camera."
    };
  }

  return {
    code: "start-failed",
    title: "Camera Error",
    canRetry: true,
    message: "Unable to start camera scanner. Tap Retry Camera, choose an image, or type the code below."
  };
}

export function classifyImageScanError(err) {
  const rawMessage = typeof err === "string" ? err : err?.message || "";
  const lower = rawMessage.toLowerCase();

  if (lower.includes("could not load html5-qrcode")) {
    return {
      code: "library-load-failed",
      title: "Scanner Library Unavailable",
      canRetry: true,
      message: "Could not load the barcode decoder. Check your internet connection and try again."
    };
  }

  return {
    code: "image-no-code",
    title: "No Code Found",
    canRetry: false,
    message: "No barcode or QR code could be read from that image. Try a sharper photo or enter the code manually."
  };
}

export function preloadScanner() {
  if (typeof document === "undefined") return Promise.resolve(null);
  // Warm up zbar-wasm polyfill on browsers without native BarcodeDetector (e.g. iOS Safari).
  if (typeof window !== "undefined" && typeof window.BarcodeDetector !== "function") {
    createBarcodeDetectorInstance().catch(() => {});
  }
  if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
  if (!loadScriptPromise) {
    loadScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = HTML5_QRCODE_CDN;
      script.async = true;
      script.onload = () => resolve(window.Html5Qrcode);
      script.onerror = () => {
        loadScriptPromise = null;
        reject(new Error("Could not load html5-qrcode library."));
      };
      document.head.appendChild(script);
    });
  }
  return loadScriptPromise;
}

export async function checkCameraPermission() {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return { state: "insecure", status: null };
  }
  if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return { state: "unsupported", status: null };
  }
  if (navigator.permissions && typeof navigator.permissions.query === "function") {
    try {
      const status = await navigator.permissions.query({ name: "camera" });
      return { state: status.state, status };
    } catch {
      // Safari/WebKit may reject "camera" in Permissions API; proceed to direct getUserMedia.
    }
  }
  return { state: "unknown", status: null };
}

function getSupportedFormats() {
  const F = window.Html5QrcodeSupportedFormats;
  if (!F) return undefined;
  const list = [
    F.QR_CODE,
    F.EAN_13,
    F.EAN_8,
    F.UPC_A,
    F.UPC_E,
    F.CODE_128,
    F.CODE_39,
    F.CODE_93,
    F.ITF,
    F.CODABAR
  ].filter((fmt) => fmt !== undefined);
  return list.length > 0 ? list : undefined;
}

function getRunningVideoTrack(readerId = activeReaderId) {
  if (!readerId || typeof document === "undefined") return null;
  const video = document.querySelector(`#${readerId} video`);
  const stream = video?.srcObject;
  if (!stream || typeof stream.getVideoTracks !== "function") return null;
  const tracks = stream.getVideoTracks();
  return tracks.length > 0 ? tracks[0] : null;
}

function readTrackCapabilities(inst) {
  let rawCaps = null;
  let rawSettings = null;
  let camCaps = null;

  try {
    rawCaps = inst.getRunningTrackCapabilities?.() || null;
  } catch {
    rawCaps = null;
  }
  try {
    rawSettings = inst.getRunningTrackSettings?.() || null;
  } catch {
    rawSettings = null;
  }
  try {
    camCaps = inst.getRunningTrackCameraCapabilities?.() || null;
  } catch {
    camCaps = null;
  }

  const track = getRunningVideoTrack();
  if (!rawCaps && track && typeof track.getCapabilities === "function") {
    try {
      rawCaps = track.getCapabilities();
    } catch {
      rawCaps = null;
    }
  }
  if (!rawSettings && track && typeof track.getSettings === "function") {
    try {
      rawSettings = track.getSettings();
    } catch {
      rawSettings = null;
    }
  }

  const torchFeature = camCaps?.torchFeature?.() || null;
  const zoomFeature = camCaps?.zoomFeature?.() || null;

  const torchSupported = Boolean(
    torchFeature?.isSupported?.() ||
      rawCaps?.torch === true ||
      (rawSettings && "torch" in rawSettings)
  );

  let zoomCap = null;
  if (zoomFeature?.isSupported?.()) {
    const min = zoomFeature.min?.();
    const max = zoomFeature.max?.();
    const step = zoomFeature.step?.();
    if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
      zoomCap = { min, max, step };
    }
  }
  if (!zoomCap && rawCaps?.zoom && typeof rawCaps.zoom === "object") {
    zoomCap = rawCaps.zoom;
  }

  const presets = computeZoomPresets(zoomCap);
  const focusModes = Array.isArray(rawCaps?.focusMode) ? rawCaps.focusMode : [];

  return {
    torchSupported,
    zoomSupported: presets.length > 1,
    zoomPresets: presets,
    supportsContinuousFocus: focusModes.includes("continuous")
  };
}

async function applyTrackConstraint(inst, constraint) {
  try {
    if (inst && typeof inst.applyVideoConstraints === "function") {
      await inst.applyVideoConstraints(constraint);
      return true;
    }
  } catch {
    // Fall through to direct MediaStreamTrack.applyConstraints
  }

  const track = getRunningVideoTrack();
  if (track && typeof track.applyConstraints === "function") {
    try {
      await track.applyConstraints(constraint);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function applyCombinedTrackState(inst, { torch, zoom, focusContinuous } = {}) {
  const advancedEntry = {};
  if (focusContinuous) advancedEntry.focusMode = "continuous";
  if (Number.isFinite(zoom)) advancedEntry.zoom = zoom;
  if (typeof torch === "boolean") advancedEntry.torch = torch;

  if (Object.keys(advancedEntry).length === 0) return true;
  return applyTrackConstraint(inst, { advanced: [advancedEntry] });
}

async function applyZoomValue(inst, value) {
  // Include active torch/focus so applyConstraints doesn't reset the flashlight.
  const combinedOk = await applyCombinedTrackState(inst, {
    zoom: value,
    torch: torchSupportedState ? torchState : undefined,
    focusContinuous: focusModeContinuous
  });
  if (combinedOk) {
    currentZoomValue = value;
    return true;
  }

  try {
    const zoomFeature = inst.getRunningTrackCameraCapabilities?.()?.zoomFeature?.();
    if (zoomFeature?.isSupported?.()) {
      await zoomFeature.apply(value);
      currentZoomValue = value;
      return true;
    }
  } catch {
    // Fall through to standalone constraints
  }

  if (await applyTrackConstraint(inst, { advanced: [{ zoom: value }] })) {
    currentZoomValue = value;
    return true;
  }
  if (await applyTrackConstraint(inst, { zoom: value })) {
    currentZoomValue = value;
    return true;
  }
  return false;
}

export async function setTorch(enabled) {
  if (!html5QrInstance) {
    torchState = false;
    return false;
  }
  const desired = Boolean(enabled);

  // Include active zoom/focus so toggling the flashlight doesn't reset iOS zoom.
  let applied = await applyCombinedTrackState(html5QrInstance, {
    torch: desired,
    zoom: currentZoomValue,
    focusContinuous: focusModeContinuous
  });

  if (!applied) {
    try {
      const torchFeature = html5QrInstance.getRunningTrackCameraCapabilities?.()?.torchFeature?.();
      if (torchFeature?.isSupported?.()) {
        await torchFeature.apply(desired);
        applied = true;
      }
    } catch {
      applied = false;
    }
  }

  if (!applied) {
    applied = await applyTrackConstraint(html5QrInstance, { advanced: [{ torch: desired }] });
  }
  if (!applied) {
    applied = await applyTrackConstraint(html5QrInstance, { torch: desired });
  }

  if (applied) {
    torchState = desired;
  }
  return torchState;
}

export async function toggleTorch() {
  return setTorch(!torchState);
}

export async function cycleZoom() {
  if (!html5QrInstance || zoomPresets.length <= 1) {
    return zoomPresets[zoomIndex] || 1;
  }
  userAdjustedZoom = true;
  const nextIndex = (zoomIndex + 1) % zoomPresets.length;
  const target = zoomPresets[nextIndex];
  const applied = await applyZoomValue(html5QrInstance, target);
  if (applied) {
    zoomIndex = nextIndex;
  }
  return zoomPresets[zoomIndex] || 1;
}

async function safeStopInstance(inst) {
  if (!inst) return;
  try {
    await inst.stop();
  } catch {
    // Scanner may not have been running
  }
  try {
    inst.clear();
  } catch {
    // Ignore cleanup errors
  }
}

function stopLiveTracker() {
  if (trackRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(trackRafId);
  }
  trackRafId = null;
}

async function createBarcodeDetectorInstance() {
  if (typeof window !== "undefined" && typeof window.BarcodeDetector === "function") {
    try {
      let formats = NATIVE_BARCODE_FORMATS;
      if (typeof window.BarcodeDetector.getSupportedFormats === "function") {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        if (Array.isArray(supported) && supported.length > 0) {
          formats = NATIVE_BARCODE_FORMATS.filter((fmt) => supported.includes(fmt));
        }
      }
      const detector =
        formats.length > 0
          ? new window.BarcodeDetector({ formats })
          : new window.BarcodeDetector();
      return { detector, isNative: true };
    } catch {
      // Fall through to zbar-wasm polyfill
    }
  }

  if (typeof window === "undefined") return null;
  if (!polyfillDetectorPromise) {
    polyfillDetectorPromise = (async () => {
      const mod = await import(ZBAR_POLYFILL_CDN);
      const PolyfillClass =
        mod.BarcodeDetectorPolyfill || mod.BarcodeDetector || mod.default;
      if (typeof PolyfillClass !== "function") return null;

      let formats = NATIVE_BARCODE_FORMATS;
      if (typeof PolyfillClass.getSupportedFormats === "function") {
        try {
          const supported = await PolyfillClass.getSupportedFormats();
          if (Array.isArray(supported) && supported.length > 0) {
            const filtered = NATIVE_BARCODE_FORMATS.filter((fmt) => supported.includes(fmt));
            if (filtered.length > 0) formats = filtered;
          }
        } catch {
          // Use default formats
        }
      }
      return { detector: new PolyfillClass({ formats }), isNative: false };
    })().catch(() => {
      polyfillDetectorPromise = null;
      return null;
    });
  }
  return polyfillDetectorPromise;
}

export async function startScanner({
  readerId,
  onDetected,
  onStarted,
  onTrack,
  onError,
  onCapabilities,
  onPermissionStatus
}) {
  const mySession = ++scannerSessionId;
  await stopScanner({ preserveSession: true });
  if (mySession !== scannerSessionId) return;

  activeReaderId = readerId;
  torchState = false;
  torchSupportedState = false;
  focusModeContinuous = false;
  zoomPresets = [];
  zoomIndex = 0;
  currentZoomValue = null;
  userAdjustedZoom = false;

  const ios = isIOSDevice();
  const perm = await checkCameraPermission();
  if (mySession !== scannerSessionId) return;

  if (perm.status && onPermissionStatus) {
    onPermissionStatus(perm.status);
  }

  if (perm.state === "insecure") {
    onError({
      code: "insecure",
      title: "HTTPS Required",
      canRetry: false,
      message: "Camera access requires HTTPS. Open this app over HTTPS, choose an image, or type the code below."
    });
    return;
  }

  if (perm.state === "unsupported") {
    onError({
      code: "unsupported",
      title: "Camera Unsupported",
      canRetry: false,
      message: "Camera access is unavailable in this browser. Choose an image from Gallery or type the code below."
    });
    return;
  }

  if (perm.state === "denied") {
    onError(classifyScannerError({ name: "NotAllowedError" }, ios));
    return;
  }

  let inst = null;
  try {
    const Html5Qrcode = await preloadScanner();
    if (mySession !== scannerSessionId) return;

    const formats = getSupportedFormats();
    const constructorConfig = {
      verbose: false,
      ...(formats ? { formatsToSupport: formats } : {}),
      // Android Chrome's native BarcodeDetector is fast and accurate; on iOS stick to ZXing.
      experimentalFeatures: { useBarCodeDetectorIfSupported: !ios }
    };

    inst = new Html5Qrcode(readerId, constructorConfig);
    html5QrInstance = inst;

    let detected = false;
    let lastTrackedBox = null;
    let lastTrackedAt = 0;

    const getStageDimensions = () => {
      const readerEl = typeof document !== "undefined" ? document.getElementById(readerId) : null;
      const stageEl = readerEl?.closest?.(".scanner-stage") || readerEl;
      const rect = stageEl?.getBoundingClientRect?.();
      return {
        stageWidth: rect?.width || 0,
        stageHeight: rect?.height || 0
      };
    };

    const handleSuccess = (decodedText, decodedResult, trackedBoxOverride = null) => {
      if (detected || mySession !== scannerSessionId) return;
      const code = (decodedText || "").trim();
      if (!code) return;
      detected = true;
      stopLiveTracker();

      const { stageWidth, stageHeight } = getStageDimensions();
      const freshTracked =
        trackedBoxOverride || (lastTrackedBox && Date.now() - lastTrackedAt <= TRACK_LOST_MS ? lastTrackedBox : null);
      const lockBox = extractDecodedReticleBox(decodedResult, stageWidth, stageHeight, freshTracked);

      if (onTrack && lockBox && stageWidth > 0 && stageHeight > 0) {
        onTrack({ box: lockBox, locked: true, stageWidth, stageHeight });
      }

      lockTimer = setTimeout(() => {
        lockTimer = null;
        if (mySession !== scannerSessionId) return;
        stopScanner().finally(() => onDetected(code));
      }, LOCK_HOLD_MS);
    };

    const baseScanConfig = {
      fps: 15,
      qrbox: computeQrBox,
      // Rear camera never needs mirrored decoding; skipping the flip pass doubles scan throughput.
      disableFlip: true
    };

    const buildHighResConfig = (deviceId = null) => ({
      ...baseScanConfig,
      videoConstraints: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
        // Keep iOS untouched at 1280x720; request sharp 1080p feed on Android main camera.
        width: { ideal: ios ? 1280 : 1920 },
        height: { ideal: ios ? 720 : 1080 }
      }
    });

    let chosenAndroidCam = null;
    if (!ios && typeof Html5Qrcode.getCameras === "function") {
      try {
        const cams = await Html5Qrcode.getCameras();
        if (mySession !== scannerSessionId) return;
        chosenAndroidCam = selectPreferredAndroidCamera(cams);
      } catch {
        chosenAndroidCam = null;
      }
    }

    const startWithTarget = async (deviceId) => {
      const cameraArg = deviceId || { facingMode: "environment" };
      await inst.start(cameraArg, buildHighResConfig(deviceId), handleSuccess, () => {});
    };

    try {
      await startWithTarget(chosenAndroidCam?.id || null);
    } catch (firstErr) {
      const classified = classifyScannerError(firstErr, ios);
      // Never re-prompt on permission/device errors; only fall back for constraint/start issues.
      if (classified.code === "permission-denied" || classified.code === "not-found") {
        throw firstErr;
      }
      await safeStopInstance(inst);
      if (mySession !== scannerSessionId) return;
      inst = new Html5Qrcode(readerId, constructorConfig);
      html5QrInstance = inst;
      chosenAndroidCam = null;
      await inst.start({ facingMode: "environment" }, baseScanConfig, handleSuccess, () => {});
    }

    if (mySession !== scannerSessionId) {
      await safeStopInstance(inst);
      return;
    }

    // On Android first-permission grants, labels only appear after the first getUserMedia call.
    // If Chrome opened an ultra-wide/macro/secondary lens, immediately switch to the main rear camera.
    if (!ios && !chosenAndroidCam && typeof Html5Qrcode.getCameras === "function") {
      try {
        const cams = await Html5Qrcode.getCameras();
        if (mySession !== scannerSessionId) {
          await safeStopInstance(inst);
          return;
        }
        const preferred = selectPreferredAndroidCamera(cams);
        const runningTrack = getRunningVideoTrack(readerId);
        const currentDeviceId = runningTrack?.getSettings?.()?.deviceId || "";
        if (preferred && currentDeviceId && preferred.id !== currentDeviceId) {
          await safeStopInstance(inst);
          if (mySession !== scannerSessionId) return;
          inst = new Html5Qrcode(readerId, constructorConfig);
          html5QrInstance = inst;
          try {
            await startWithTarget(preferred.id);
          } catch {
            await safeStopInstance(inst);
            if (mySession !== scannerSessionId) return;
            inst = new Html5Qrcode(readerId, constructorConfig);
            html5QrInstance = inst;
            await inst.start({ facingMode: "environment" }, baseScanConfig, handleSuccess, () => {});
          }
        }
      } catch {
        // Keep current stream if re-enumeration fails
      }
    }

    if (mySession !== scannerSessionId) {
      await safeStopInstance(inst);
      return;
    }

    if (onStarted) {
      onStarted();
    }

    // Start live corner tracking & un-squashed QR/barcode decoding.
    // Uses native BarcodeDetector on Android and zbar-wasm BarcodeDetectorPolyfill on iOS.
    if (typeof requestAnimationFrame === "function") {
      createBarcodeDetectorInstance().then((bundle) => {
        if (!bundle || !bundle.detector || detected || mySession !== scannerSessionId) return;
        const { detector, isNative } = bundle;
        const pollInterval = isNative ? TRACK_INTERVAL_MS : POLYFILL_TRACK_INTERVAL_MS;
        const frameCanvas = !isNative && typeof document !== "undefined" ? document.createElement("canvas") : null;
        const frameCtx = frameCanvas ? frameCanvas.getContext("2d", { willReadFrequently: true }) : null;
        let busy = false;
        let lastPoll = 0;
        let lastSeenValue = "";
        let lastSeenCount = 0;

        const tick = (now) => {
          if (detected || mySession !== scannerSessionId) {
            trackRafId = null;
            return;
          }
          trackRafId = requestAnimationFrame(tick);
          if (busy || now - lastPoll < pollInterval) return;
          lastPoll = now;

          const video = document.querySelector(`#${readerId} video`);
          if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
          const { stageWidth, stageHeight } = getStageDimensions();
          if (stageWidth <= 0 || stageHeight <= 0) return;

          let detectInput = video;
          let srcW = video.videoWidth;
          let srcH = video.videoHeight;

          if (!isNative && frameCanvas && frameCtx) {
            // Preserve the exact natural aspect ratio of the iOS camera stream so QR codes are never squashed.
            const maxDim = Math.max(srcW, srcH);
            const scale = maxDim > POLYFILL_MAX_FRAME_DIM ? POLYFILL_MAX_FRAME_DIM / maxDim : 1;
            const cw = Math.max(1, Math.round(srcW * scale));
            const ch = Math.max(1, Math.round(srcH * scale));
            if (frameCanvas.width !== cw || frameCanvas.height !== ch) {
              frameCanvas.width = cw;
              frameCanvas.height = ch;
            }
            frameCtx.drawImage(video, 0, 0, cw, ch);
            detectInput = frameCtx.getImageData(0, 0, cw, ch);
            srcW = cw;
            srcH = ch;
          }

          busy = true;
          detector
            .detect(detectInput)
            .then((items) => {
              if (detected || mySession !== scannerSessionId) return;
              const mapped = (Array.isArray(items) ? items : [])
                .map((item) => ({
                  item,
                  box: mapVideoBoxToStage(item, srcW, srcH, stageWidth, stageHeight)
                }))
                .filter((entry) => entry.box);

              if (mapped.length === 0) {
                lastSeenValue = "";
                lastSeenCount = 0;
                if (lastTrackedBox && Date.now() - lastTrackedAt > TRACK_LOST_MS) {
                  lastTrackedBox = null;
                  if (onTrack) onTrack(null);
                }
                return;
              }

              // Prefer the barcode/QR closest to the viewfinder center.
              const cx = stageWidth / 2;
              const cy = stageHeight / 2;
              mapped.sort((a, b) => {
                const da = Math.hypot((a.box.left + a.box.right) / 2 - cx, (a.box.top + a.box.bottom) / 2 - cy);
                const db = Math.hypot((b.box.left + b.box.right) / 2 - cx, (b.box.top + b.box.bottom) / 2 - cy);
                return da - db;
              });

              const best = mapped[0];
              lastTrackedBox = best.box;
              lastTrackedAt = Date.now();
              if (onTrack) {
                onTrack({ box: best.box, locked: false, stageWidth, stageHeight });
              }

              const rawValue = String(best.item.rawValue || "").trim();
              if (rawValue) {
                const isQr = String(best.item.format || "").toLowerCase() === "qr_code";
                if (rawValue === lastSeenValue) {
                  lastSeenCount += 1;
                } else {
                  lastSeenValue = rawValue;
                  lastSeenCount = 1;
                }
                // QR codes have built-in error correction; require 2 consecutive matching reads for 1D barcodes.
                if (isQr || lastSeenCount >= 2) {
                  handleSuccess(rawValue, null, best.box);
                }
              }
            })
            .catch(() => {})
            .finally(() => {
              busy = false;
            });
        };

        trackRafId = requestAnimationFrame(tick);
      });
    }

    let initialTuningDone = false;
    const reportCaps = async (allowTuning) => {
      if (mySession !== scannerSessionId || html5QrInstance !== inst) return;
      const caps = readTrackCapabilities(inst);
      torchSupportedState = caps.torchSupported;
      focusModeContinuous = caps.supportsContinuousFocus;
      zoomPresets = caps.zoomPresets;

      if (allowTuning && !initialTuningDone) {
        initialTuningDone = true;
        if (focusModeContinuous) {
          await applyTrackConstraint(inst, { advanced: [{ focusMode: "continuous" }] });
        }
        if (ios && !userAdjustedZoom && zoomPresets.length > 1) {
          const targetIdx = pickInitialZoomIndex(zoomPresets, true);
          if (targetIdx > 0) {
            const ok = await applyZoomValue(inst, zoomPresets[targetIdx]);
            if (ok) zoomIndex = targetIdx;
          }
        }
      }

      if (mySession !== scannerSessionId || html5QrInstance !== inst) return;
      if (onCapabilities) {
        onCapabilities({
          torchSupported: torchSupportedState,
          torchOn: torchState,
          zoomSupported: zoomPresets.length > 1,
          zoomValue: zoomPresets[zoomIndex] || 1
        });
      }
    };

    await reportCaps(false);
    // Safari often populates MediaTrackCapabilities ~200-400ms after the stream starts.
    tuningTimer = setTimeout(() => {
      tuningTimer = null;
      reportCaps(true).catch(() => {});
    }, 350);
  } catch (err) {
    if (mySession !== scannerSessionId) {
      await safeStopInstance(inst);
      return;
    }

    if (onStarted) {
      onStarted();
    }
    await stopScanner();
    onError(classifyScannerError(err, ios));
  }
}

export async function stopScanner({ preserveSession = false } = {}) {
  if (!preserveSession) {
    scannerSessionId += 1;
  }
  stopLiveTracker();
  if (lockTimer) {
    clearTimeout(lockTimer);
    lockTimer = null;
  }
  if (tuningTimer) {
    clearTimeout(tuningTimer);
    tuningTimer = null;
  }
  const inst = html5QrInstance;
  if (inst && torchState) {
    await setTorch(false).catch(() => {});
  }
  html5QrInstance = null;
  activeReaderId = null;
  torchState = false;
  torchSupportedState = false;
  focusModeContinuous = false;
  zoomPresets = [];
  zoomIndex = 0;
  currentZoomValue = null;
  userAdjustedZoom = false;

  await safeStopInstance(inst);
}

async function detectImageFileWithPolyfill(file) {
  const bundle = await createBarcodeDetectorInstance();
  if (!bundle || !bundle.detector || typeof document === "undefined" || typeof URL === "undefined") {
    return "";
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const maxDim = 1280;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const input = bundle.isNative ? canvas : ctx.getImageData(0, 0, w, h);
    const results = await bundle.detector.detect(input);
    const code = String(results?.[0]?.rawValue || "").trim();
    return code;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function scanImageFile(file, fileReaderId = "scanner-file-reader") {
  if (!file) {
    throw classifyImageScanError(new Error("No file selected"));
  }
  const Html5Qrcode = await preloadScanner();
  if (!Html5Qrcode) {
    throw classifyImageScanError(new Error("Could not load html5-qrcode library."));
  }

  const ios = isIOSDevice();
  const formats = getSupportedFormats();
  const constructorConfig = {
    verbose: false,
    ...(formats ? { formatsToSupport: formats } : {}),
    experimentalFeatures: { useBarCodeDetectorIfSupported: !ios }
  };

  const fileInst = new Html5Qrcode(fileReaderId, constructorConfig);
  try {
    const decodedText = await fileInst.scanFile(file, false);
    const code = (decodedText || "").trim();
    if (!code) {
      throw new Error("Empty barcode result");
    }
    return code;
  } catch (err) {
    try {
      const fallbackCode = await detectImageFileWithPolyfill(file);
      if (fallbackCode) return fallbackCode;
    } catch {
      // Fall through to classified error
    }
    throw classifyImageScanError(err);
  } finally {
    try {
      fileInst.clear();
    } catch {
      // Ignore cleanup errors
    }
  }
}
