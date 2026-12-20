import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeLowStockItems,
  getTxMetricValue,
  summarizePeriod
} from "../public/js/analytics.js";
import { paginateItems } from "../public/js/pagination.js";
import {
  resetStore,
  setProducts,
  setTransactions,
  sortProducts,
  sortTransactions,
  state
} from "../public/js/state.js";
import {
  classifyImageScanError,
  classifyScannerError,
  computeCornerTransforms,
  computeQrBox,
  computeZoomPresets,
  extractDecodedReticleBox,
  isIOSDevice,
  mapVideoBoxToStage,
  pickInitialZoomIndex,
  selectPreferredAndroidCamera
} from "../public/js/scanner.js";
import {
  escapeHtml,
  formatMoney,
  getFriendlyError,
  getTxTimestampMs,
  normalizeUnit,
  parseNonNegativeNumber,
  parsePositiveNumber,
  requireNonEmptyString
} from "../public/js/utils.js";

test("validation helpers enforce boundaries at UI layer", () => {
  assert.equal(requireNonEmptyString("  Milk  ", "Product Name"), "Milk");
  assert.throws(() => requireNonEmptyString("   ", "Product Name"), /required/);

  assert.equal(parsePositiveNumber("5", "Quantity"), 5);
  assert.throws(() => parsePositiveNumber("0", "Quantity"), /greater than zero/);
  assert.throws(() => parsePositiveNumber("-3", "Quantity"), /greater than zero/);
  assert.throws(() => parsePositiveNumber("abc", "Quantity"), /greater than zero/);

  assert.equal(parseNonNegativeNumber("", "Alert"), 0);
  assert.equal(parseNonNegativeNumber("0", "Cost"), 0);
  assert.throws(() => parseNonNegativeNumber("-1", "Cost"), /0 or greater/);

  assert.equal(normalizeUnit("kg"), "kg");
  assert.equal(normalizeUnit("L"), "L");
  assert.equal(normalizeUnit("invalid"), "pcs");
});

test("formatMoney formats RWF and escapeHtml prevents XSS", () => {
  assert.equal(formatMoney(12500), "12,500 RWF");
  assert.equal(formatMoney(Number.NaN), "0 RWF");
  assert.equal(
    escapeHtml('<script>alert("x")</script>'),
    "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
  );
});

test("getFriendlyError hides raw Firebase error strings", () => {
  assert.equal(
    getFriendlyError({ code: "auth/user-not-found", message: "Firebase: Error (auth/user-not-found)." }),
    "No such user was found. Please contact the admin for support."
  );
  assert.equal(
    getFriendlyError({ code: "permission-denied", message: "FirebaseError: Missing permissions" }),
    "You do not have permission to perform this action."
  );
  assert.equal(
    getFriendlyError(new Error("Insufficient stock for Water.")),
    "Insufficient stock for Water."
  );
  assert.equal(
    getFriendlyError(new Error("Firebase: internal error"), "Safe fallback"),
    "Safe fallback"
  );
});

test("transaction timestamp parsing handles Firestore Timestamp, Date, and null", () => {
  assert.equal(getTxTimestampMs({ toDate: () => new Date(1700000000000) }), 1700000000000);
  assert.equal(getTxTimestampMs(new Date(1700000005000)), 1700000005000);
  const now = Date.now();
  const pending = getTxTimestampMs(null);
  assert.ok(pending >= now - 50 && pending <= now + 1000);
});

test("store sorts products by name and transactions by occurredAt desc", () => {
  resetStore();
  setProducts([
    { id: "2", name: "Zebra" },
    { id: "1", name: "Apple" }
  ]);
  assert.deepEqual(
    state.products.map((p) => p.name),
    ["Apple", "Zebra"]
  );
  assert.equal(state.productsLoading, false);

  setTransactions([
    { id: "a", occurredAt: new Date(1000) },
    { id: "b", occurredAt: { toDate: () => new Date(3000) } },
    { id: "c", occurredAt: new Date(2000) }
  ]);
  assert.deepEqual(
    state.transactions.map((t) => t.id),
    ["b", "c", "a"]
  );
  assert.equal(state.transactionsLoading, false);

  const sortedP = sortProducts([{ id: "b", name: "Tea" }, { id: "a", name: "Tea" }]);
  assert.deepEqual(sortedP.map((p) => p.id), ["a", "b"]);

  const sortedT = sortTransactions([{ id: "1", occurredAt: new Date(500) }, { id: "2", occurredAt: new Date(500) }]);
  assert.deepEqual(sortedT.map((t) => t.id), ["2", "1"]);
});

test("paginateItems clamps invalid pages and page sizes cleanly", () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  const p1 = paginateItems(items, 1, 10);
  assert.equal(p1.safePage, 1);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.pageItems.length, 10);
  assert.equal(p1.start, 1);
  assert.equal(p1.end, 10);

  const clamped = paginateItems(items, 99, 10);
  assert.equal(clamped.safePage, 3);
  assert.deepEqual(clamped.pageItems, [21, 22, 23]);

  const invalidSize = paginateItems(items, 0, 999);
  assert.equal(invalidSize.safeSize, 10);
  assert.equal(invalidSize.safePage, 1);

  const empty = paginateItems([], 2, 5);
  assert.equal(empty.start, 0);
  assert.equal(empty.end, 0);
  assert.equal(empty.totalPages, 1);
});

test("summarizePeriod and getTxMetricValue compute sales, COGS, expenses, and net profit", () => {
  const txs = [
    { type: "stock_in", totalAmount: 5000, quantity: 1, unitPrice: 5000 },
    { type: "sale", totalAmount: 7000, quantity: 1, costPriceAtSale: 5000 },
    { type: "expense", totalAmount: 1000 }
  ];
  const summary = summarizePeriod(txs);
  assert.equal(summary.salesTotal, 7000);
  assert.equal(summary.salesCount, 1);
  assert.equal(summary.expensesTotal, 1000);
  assert.equal(summary.expensesCount, 1);
  assert.equal(summary.grossProfit, 2000);
  assert.equal(summary.netProfit, 1000);

  assert.equal(getTxMetricValue(txs[1], "sales"), 7000);
  assert.equal(getTxMetricValue(txs[1], "profit"), 2000);
  assert.equal(getTxMetricValue(txs[2], "expenses"), 1000);
  assert.equal(getTxMetricValue(txs[2], "profit"), -1000);
});

test("computeLowStockItems flags items at or below threshold sorted lowest first", () => {
  const products = [
    { id: "a", name: "Item A", currentStock: 10, lowStockThreshold: 3 },
    { id: "b", name: "Item B", currentStock: 3, lowStockThreshold: 3 },
    { id: "c", name: "Item C", currentStock: 0, lowStockThreshold: 2 }
  ];
  const low = computeLowStockItems(products);
  assert.deepEqual(
    low.map((p) => p.id),
    ["c", "b"]
  );
});

test("scanner helpers detect iOS, size wide 1D qrbox, compute zoom presets, and classify errors", () => {
  assert.equal(isIOSDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X)", "iPhone", 5), true);
  assert.equal(isIOSDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5), true);
  assert.equal(isIOSDevice("Mozilla/5.0 (Linux; Android 15; Pixel 8)", "Linux armv8l", 5), false);

  const box = computeQrBox(340, 260);
  assert.ok(box.width >= 290 && box.width <= 328);
  assert.ok(box.height >= 120 && box.height <= 248);
  assert.ok(box.width > box.height);

  // Compact mobile viewfinder (e.g. iOS 16:10 stage) must retain enough vertical height for square QR codes
  const compactIosBox = computeQrBox(320, 190);
  assert.ok(compactIosBox.height >= 150 && compactIosBox.height <= 178);
  assert.ok(compactIosBox.width > compactIosBox.height);

  const tinyBox = computeQrBox(120, 120);
  assert.ok(tinyBox.width >= 50 && tinyBox.width <= 108);
  assert.ok(tinyBox.height >= 50 && tinyBox.height <= 108);

  const presets = computeZoomPresets({ min: 1, max: 5, step: 0.1 });
  assert.deepEqual(presets, [1, 1.5, 2, 2.5]);
  assert.equal(pickInitialZoomIndex(presets, true), 2);
  assert.equal(pickInitialZoomIndex(presets, false), 0);
  assert.deepEqual(computeZoomPresets({ min: 1, max: 1 }), []);

  // Android multi-camera selection should pick the main 1x rear sensor over ultra-wide/macro
  const androidCameras = [
    { id: "cam-front", label: "camera2 1, facing front" },
    { id: "cam-macro", label: "camera2 3, facing back (macro)" },
    { id: "cam-ultra", label: "camera2 2, facing back (ultra wide)" },
    { id: "cam-main", label: "camera2 0, facing back" }
  ];
  assert.equal(selectPreferredAndroidCamera(androidCameras)?.id, "cam-main");

  const samsungCameras = [
    { id: "s-front", label: "Front Camera" },
    { id: "s-uw", label: "Back Ultra Wide Camera" },
    { id: "s-macro", label: "Back Macro Camera" },
    { id: "s-tele", label: "Back Telephoto 3x Camera" },
    { id: "s-main", label: "Back Camera" }
  ];
  assert.equal(selectPreferredAndroidCamera(samsungCameras)?.id, "s-main");

  const multiZoomCameras = [
    { id: "m-periscope", label: "camera2 4, facing back periscope 5x zoom" },
    { id: "m-supermacro", label: "camera2 3, facing back super macro" },
    { id: "m-uw", label: "camera2 2, facing back 0.6x" },
    { id: "m-aux", label: "camera2 5, facing back auxiliary" },
    { id: "m-main", label: "camera2 0, facing back" }
  ];
  assert.equal(selectPreferredAndroidCamera(multiZoomCameras)?.id, "m-main");

  // Unlabeled cameras (before permission grant) return null so facingMode fallback is used
  assert.equal(selectPreferredAndroidCamera([{ id: "c1", label: "" }, { id: "c2", label: "" }]), null);

  const iosPermErr = classifyScannerError({ name: "NotAllowedError" }, true);
  assert.equal(iosPermErr.code, "permission-denied");
  assert.equal(iosPermErr.canRetry, true);
  assert.match(iosPermErr.message, /Website Settings/);

  const androidPermErr = classifyScannerError({ name: "NotAllowedError" }, false);
  assert.equal(androidPermErr.code, "permission-denied");
  assert.equal(androidPermErr.canRetry, true);
  assert.match(androidPermErr.message, /Permissions/);

  const busyErr = classifyScannerError({ name: "NotReadableError" }, true);
  assert.equal(busyErr.code, "camera-busy");
  assert.equal(busyErr.canRetry, true);

  const noCamErr = classifyScannerError({ name: "NotFoundError" }, true);
  assert.equal(noCamErr.code, "not-found");
  assert.equal(noCamErr.title, "Camera Not Found");
  assert.equal(noCamErr.canRetry, false);

  const imgErr = classifyImageScanError(new Error("QR code parse error"));
  assert.equal(imgErr.code, "image-no-code");
  assert.equal(imgErr.title, "No Code Found");
  assert.equal(imgErr.canRetry, false);

  const libErr = classifyImageScanError(new Error("Could not load html5-qrcode library."));
  assert.equal(libErr.code, "library-load-failed");
  assert.equal(libErr.canRetry, true);
});

test("scanner modal matches Add Product modal shell and caching prevents stale CSS/JS regressions", () => {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const html = fs.readFileSync(path.join(rootDir, "public/index.html"), "utf8");
  const css = fs.readFileSync(path.join(rootDir, "public/css/styles.css"), "utf8");
  const sw = fs.readFileSync(path.join(rootDir, "public/sw.js"), "utf8");
  const firebaseConfig = JSON.parse(fs.readFileSync(path.join(rootDir, "firebase.json"), "utf8"));

  // Balanced CSS braces (prevents silent rule truncation)
  let depth = 0;
  for (const ch of css) {
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    assert.ok(depth >= 0, "Unexpected closing brace in styles.css");
  }
  assert.equal(depth, 0, "Unclosed brace in styles.css");

  // Scanner modal uses standard .modal-card sizing/glass background (no mobile full-screen override)
  assert.match(html, /<div id="scanner-modal" class="modal-backdrop scanner-backdrop hidden"/);
  assert.match(html, /<div class="modal-card scanner-modal-card">/);
  assert.doesNotMatch(css, /\.scanner-modal-card\s*\{[^}]*max-width:\s*472px/);
  assert.doesNotMatch(css, /#scanner-modal\s*\{[^}]*padding:\s*0/);
  assert.match(css, /#scanner-reader\s+#qr-shaded-region\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // Required scanner DOM hooks remain intact (4 separate L-corners, no swaying laser)
  assert.doesNotMatch(html, /scanner-laser/);
  assert.doesNotMatch(css, /scannerLaserSweep|\.scanner-laser/);
  assert.doesNotMatch(css, /box-shadow:\s*0 0 0 9999px/);
  for (const cornerClass of ["corner-tl", "corner-tr", "corner-bl", "corner-br"]) {
    assert.ok(html.includes(cornerClass), `Missing reticle corner class ${cornerClass}`);
  }
  for (const id of [
    "scanner-back-btn",
    "close-scanner-btn",
    "scanner-stage",
    "scanner-overlay",
    "scanner-reader",
    "scanner-file-reader",
    "scanner-torch-btn",
    "scanner-zoom-btn",
    "scanner-gallery-btn",
    "scanner-gallery-input",
    "scanner-error-wrap",
    "scanner-retry-btn",
    "scanner-error-gallery-btn",
    "scanner-manual-form",
    "scanner-manual-input"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing scanner element id="${id}"`);
  }

  // Firebase Hosting revalidates HTML, SW, CSS, and JS so deploys never mix new HTML with old CSS
  const headerMap = new Map(
    (firebaseConfig.hosting?.headers || []).map((entry) => [
      entry.source,
      entry.headers.find((h) => h.key.toLowerCase() === "cache-control")?.value
    ])
  );
  assert.equal(headerMap.get("/"), "no-cache");
  assert.equal(headerMap.get("/@(index.html|sw.js|manifest.webmanifest)"), "no-cache");
  assert.equal(headerMap.get("/@(css|js)/**"), "no-cache");

  // Service worker cache version matches index.html and versioned JS module imports
  const swVersionMatch = sw.match(/CACHE_NAME\s*=\s*"stock-manager-v(\d+)"/);
  assert.ok(swVersionMatch, "Missing versioned CACHE_NAME in sw.js");
  const v = swVersionMatch[1];
  assert.ok(html.includes(`css/styles.css?v=${v}`), "index.html stylesheet version must match sw.js");
  assert.ok(html.includes(`js/app.js?v=${v}`), "index.html app.js version must match sw.js");
  assert.ok(sw.includes(`/css/styles.css?v=${v}`), "sw.js APP_SHELL stylesheet version must match CACHE_NAME");

  for (const relPath of ["public/js/app.js", "public/js/products.js", "public/js/transactions.js"]) {
    const src = fs.readFileSync(path.join(rootDir, relPath), "utf8");
    assert.ok(src.includes(`./modals.js?v=${v}`), `${relPath} must import ./modals.js?v=${v}`);
  }
  const modalsSrc = fs.readFileSync(path.join(rootDir, "public/js/modals.js"), "utf8");
  assert.ok(modalsSrc.includes(`./scanner.js?v=${v}`), `modals.js must import ./scanner.js?v=${v}`);
});

test("auto-snapping reticle maps QR codes and 1D barcodes to 4-corner transforms", () => {
  // 16:9 video (1280x720) rendered with object-fit: cover in 314x196 stage
  const qrBox = mapVideoBoxToStage(
    {
      cornerPoints: [
        { x: 520, y: 240 },
        { x: 760, y: 240 },
        { x: 760, y: 480 },
        { x: 520, y: 480 }
      ]
    },
    1280,
    720,
    314,
    196
  );
  assert.ok(qrBox);
  assert.ok(Math.abs((qrBox.left + qrBox.right) / 2 - 157) < 2);
  assert.ok(Math.abs((qrBox.top + qrBox.bottom) / 2 - 98) < 2);
  assert.ok(Math.abs(qrBox.width - qrBox.height) < 2);

  // Thin 1D barcode scanline expands vertically so corners never collapse
  const barcodeBox = mapVideoBoxToStage(
    { boundingBox: { x: 340, y: 355, width: 600, height: 10 } },
    1280,
    720,
    314,
    196
  );
  assert.ok(barcodeBox);
  assert.ok(barcodeBox.width > barcodeBox.height);
  assert.ok(barcodeBox.height >= 44);
  assert.ok(barcodeBox.left >= 8 && barcodeBox.right <= 306);

  // Out-of-frame detection returns null
  assert.equal(
    mapVideoBoxToStage({ boundingBox: { x: 1400, y: 100, width: 100, height: 100 } }, 1280, 720, 314, 196),
    null
  );

  // Fallback extraction handles ZXing resultPoints and format-aware shapes
  const zxing1d = extractDecodedReticleBox(
    { result: { resultPoints: [{ x: 30, y: 55 }, { x: 220, y: 55 }] } },
    314,
    196
  );
  assert.ok(zxing1d && zxing1d.width > zxing1d.height && zxing1d.height >= 44);

  const fallbackQr = extractDecodedReticleBox(
    { result: { format: { formatName: "QR_CODE" } } },
    314,
    196
  );
  assert.ok(fallbackQr && Math.abs(fallbackQr.width - fallbackQr.height) < 2);

  const fallback1d = extractDecodedReticleBox(
    { result: { format: { formatName: "EAN_13" } } },
    314,
    196
  );
  assert.ok(fallback1d && fallback1d.width > fallback1d.height);

  // Corner translate3d offsets align all 4 edge-anchored markers precisely
  const transforms = computeCornerTransforms({ left: 80, top: 40, right: 234, bottom: 156 }, 314, 196);
  assert.deepEqual(transforms, {
    tlX: 80,
    tlY: 40,
    trX: -80,
    trY: 40,
    blX: 80,
    blY: -40,
    brX: -80,
    brY: -40
  });
});

