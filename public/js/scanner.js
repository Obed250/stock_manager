const HTML5_QRCODE_CDN = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";

let html5QrInstance = null;
let loadScriptPromise = null;
let scannerSessionId = 0;
let tuningTimer = null;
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
  // Wide rectangle keeps 1D barcode quiet zones inside the crop and maximizes canvas pixels.
  const width = Math.min(maxW, Math.max(200, Math.floor(safeW * 0.9)));
  const height = Math.min(maxH, Math.max(110, Math.floor(Math.min(safeH * 0.62, width * 0.62))));
  return { width, height };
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

export async function startScanner({
  readerId,
  onDetected,
  onStarted,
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
    const handleSuccess = (decodedText) => {
      if (detected || mySession !== scannerSessionId) return;
      const code = (decodedText || "").trim();
      if (!code) return;
      detected = true;
      stopScanner().finally(() => onDetected(code));
    };

    const baseScanConfig = {
      fps: 15,
      qrbox: computeQrBox,
      // Rear camera never needs mirrored decoding; skipping the flip pass doubles scan throughput.
      disableFlip: true
    };

    const highResConfig = {
      ...baseScanConfig,
      videoConstraints: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    };

    try {
      await inst.start({ facingMode: "environment" }, highResConfig, handleSuccess, () => {});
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
      await inst.start({ facingMode: "environment" }, baseScanConfig, handleSuccess, () => {});
    }

    if (mySession !== scannerSessionId) {
      await safeStopInstance(inst);
      return;
    }

    if (onStarted) {
      onStarted();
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
    throw classifyImageScanError(err);
  } finally {
    try {
      fileInst.clear();
    } catch {
      // Ignore cleanup errors
    }
  }
}
