const TARGET_FORMATS = [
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

let cachedDetectorPromise = null;
let activeStream = null;
let scanTimer = null;
let activeVideoEl = null;

async function getBarcodeDetector() {
  if (!cachedDetectorPromise) {
    cachedDetectorPromise = (async () => {
      let DetectorClass = window.BarcodeDetector;
      if (!DetectorClass) {
        const mod = await import(
          "https://cdn.jsdelivr.net/npm/barcode-detector@2/dist/es/ponyfill.min.js"
        );
        DetectorClass = mod.BarcodeDetector || mod.default;
      }
      if (!DetectorClass) {
        throw new Error("BarcodeDetector unavailable.");
      }

      let supported = TARGET_FORMATS;
      if (typeof DetectorClass.getSupportedFormats === "function") {
        try {
          const available = await DetectorClass.getSupportedFormats();
          const filtered = TARGET_FORMATS.filter((f) => available.includes(f));
          if (filtered.length > 0) supported = filtered;
        } catch {
          // Use default TARGET_FORMATS
        }
      }
      return new DetectorClass({ formats: supported });
    })();
  }
  return cachedDetectorPromise;
}

export async function startScanner({ readerId, onDetected, onError }) {
  await stopScanner();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    onError("Live camera is unavailable here. Use Photo or type the code below.");
    return;
  }

  const container = document.getElementById(readerId);
  if (!container) return;

  try {
    const detectorPromise = getBarcodeDetector();

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });
    }

    activeStream = stream;
    container.innerHTML = "";
    const video = document.createElement("video");
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.muted = true;
    video.autoplay = true;
    video.style.width = "100%";
    video.style.maxHeight = "260px";
    video.style.objectFit = "cover";
    video.style.display = "block";
    video.srcObject = stream;
    container.appendChild(video);
    activeVideoEl = video;

    await video.play();
    const detector = await detectorPromise;

    const tick = async () => {
      if (!activeStream || activeVideoEl !== video) return;
      try {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          const results = await detector.detect(video);
          if (results && results.length > 0 && results[0].rawValue) {
            const code = results[0].rawValue.trim();
            if (code) {
              await stopScanner();
              onDetected(code);
              return;
            }
          }
        }
      } catch {
        // Ignore transient frame decode errors
      }
      if (activeStream && activeVideoEl === video) {
        scanTimer = setTimeout(tick, 120);
      }
    };

    scanTimer = setTimeout(tick, 150);
  } catch (err) {
    cachedDetectorPromise = null;
    await stopScanner();
    const msg =
      err && (err.name === "NotAllowedError" || err.name === "NotFoundError")
        ? "Camera permission denied or unavailable. Use Photo or type the code below."
        : "Unable to start camera scanner. Use Photo or type the code below.";
    onError(msg);
  }
}

async function renderPhotoToCanvas(file, rotate90 = false) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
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
    canvas.width = rotate90 ? h : w;
    canvas.height = rotate90 ? w : h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (rotate90) {
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      ctx.drawImage(img, 0, 0, w, h);
    }
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function scanBarcodeFromFile(_readerId, file) {
  await stopScanner();
  const detector = await getBarcodeDetector();

  const canvas1 = await renderPhotoToCanvas(file, false);
  const res1 = await detector.detect(canvas1);
  if (res1 && res1.length > 0 && res1[0].rawValue) {
    return res1[0].rawValue.trim();
  }

  const canvas2 = await renderPhotoToCanvas(file, true);
  const res2 = await detector.detect(canvas2);
  if (res2 && res2.length > 0 && res2[0].rawValue) {
    return res2[0].rawValue.trim();
  }

  return "";
}

export async function stopScanner() {
  if (scanTimer) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }
  if (activeVideoEl) {
    try {
      activeVideoEl.pause();
      activeVideoEl.srcObject = null;
      activeVideoEl.remove();
    } catch {
      // ignore
    }
    activeVideoEl = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
}
