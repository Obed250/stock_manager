let html5QrInstance = null;

async function loadHtml5Qrcode() {
  if (window.Html5Qrcode) return window.Html5Qrcode;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Could not load html5-qrcode library."));
    document.head.appendChild(script);
  });
  return window.Html5Qrcode;
}

export async function startScanner({ readerId, onDetected, onError }) {
  await stopScanner();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    onError("Camera access is unavailable here. Type the code below instead.");
    return;
  }

  try {
    const Html5Qrcode = await loadHtml5Qrcode();
    const formats = window.Html5QrcodeSupportedFormats
      ? [
          window.Html5QrcodeSupportedFormats.QR_CODE,
          window.Html5QrcodeSupportedFormats.EAN_13,
          window.Html5QrcodeSupportedFormats.EAN_8,
          window.Html5QrcodeSupportedFormats.UPC_A,
          window.Html5QrcodeSupportedFormats.UPC_E,
          window.Html5QrcodeSupportedFormats.CODE_128,
          window.Html5QrcodeSupportedFormats.CODE_39
        ]
      : undefined;

    html5QrInstance = new Html5Qrcode(readerId, formats ? { formatsToSupport: formats, verbose: false } : false);
    await html5QrInstance.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 170 } },
      (decodedText) => {
        const code = (decodedText || "").trim();
        if (code) {
          stopScanner().finally(() => onDetected(code));
        }
      },
      () => {}
    );
  } catch (err) {
    await stopScanner();
    const msg =
      err && (err.name === "NotAllowedError" || err.name === "NotFoundError")
        ? "Camera permission denied or no camera found. Type the code below instead."
        : "Unable to start camera scanner. Type the code below instead.";
    onError(msg);
  }
}

export async function stopScanner() {
  if (!html5QrInstance) return;
  const inst = html5QrInstance;
  html5QrInstance = null;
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
