import {
  computeCornerTransforms,
  cycleZoom,
  preloadScanner,
  scanImageFile,
  startScanner,
  stopScanner,
  toggleTorch
} from "./scanner.js?v=12";
import { $, notifyError, setButtonLoading } from "./utils.js";

const ALL_MODAL_IDS = [
  "product-modal",
  "category-modal",
  "sale-modal",
  "stockin-modal",
  "expense-modal",
  "scanner-modal",
  "image-modal",
  "confirm-modal"
];

const GUARDED_FORM_MODALS = new Set([
  "product-modal",
  "sale-modal",
  "stockin-modal",
  "expense-modal"
]);

const SCANNER_HOST_MODALS = new Set([
  "product-modal",
  "sale-modal",
  "stockin-modal"
]);

const dirtyModals = new Set();
let activeScannerCallback = null;
let activePermissionStatus = null;
let pendingConfirmHandler = null;
let pendingDoubleConfirm = null;
let pendingConfirmLoadingLabel = "Working…";
let isScanningGalleryImage = false;
let scannerCameraActive = false;

const elements = {
  scannerModal: $("scanner-modal"),
  scannerStage: $("scanner-stage"),
  scannerOverlay: $("scanner-overlay"),
  scannerStatusPill: $("scanner-status-pill"),
  scannerStatusText: $("scanner-status-text"),
  scannerControls: $("scanner-controls"),
  scannerTorchBtn: $("scanner-torch-btn"),
  scannerTorchLabel: $("scanner-torch-label"),
  scannerZoomBtn: $("scanner-zoom-btn"),
  scannerZoomLabel: $("scanner-zoom-label"),
  scannerGalleryBtn: $("scanner-gallery-btn"),
  scannerGalleryLabel: $("scanner-gallery-label"),
  scannerGalleryInput: $("scanner-gallery-input"),
  scannerErrorWrap: $("scanner-error-wrap"),
  scannerErrorTitle: $("scanner-error-title"),
  scannerError: $("scanner-error"),
  scannerRetryBtn: $("scanner-retry-btn"),
  scannerErrorGalleryBtn: $("scanner-error-gallery-btn"),
  scannerManualForm: $("scanner-manual-form"),
  scannerManualInput: $("scanner-manual-input"),
  closeScannerBtn: $("close-scanner-btn"),
  confirmModal: $("confirm-modal"),
  confirmTitle: $("confirm-title"),
  confirmMessage: $("confirm-message"),
  confirmDoubleWrap: $("confirm-double-wrap"),
  confirmDoubleCheck: $("confirm-double-check"),
  confirmDoubleLabel: $("confirm-double-label"),
  confirmCancelBtn: $("confirm-cancel-btn"),
  confirmOkBtn: $("confirm-ok-btn"),
  imageModalTitle: $("image-modal-title"),
  imageModalStage: $("image-modal-stage"),
  imageModalLoader: $("image-modal-loader"),
  imageModalError: $("image-modal-error"),
  imageModalRetry: $("image-modal-retry"),
  imageModalImg: $("image-modal-img")
};

let activeImageModalSrc = "";
let activeImageModalReqId = 0;

function isScannerModalOpen() {
  return Boolean(elements.scannerModal && !elements.scannerModal.classList.contains("hidden"));
}

function detachPermissionListener() {
  if (activePermissionStatus) {
    activePermissionStatus.onchange = null;
    activePermissionStatus = null;
  }
}

function setScannerStatus(message) {
  if (!message) {
    elements.scannerStatusPill.classList.add("hidden");
    return;
  }
  elements.scannerStatusText.textContent = message;
  elements.scannerStatusPill.classList.remove("hidden");
}

function updateTorchUI(isOn) {
  elements.scannerTorchBtn.classList.toggle("active", Boolean(isOn));
  elements.scannerTorchBtn.setAttribute("aria-pressed", isOn ? "true" : "false");
  elements.scannerTorchLabel.textContent = isOn ? "Flash On" : "Flash";
}

function updateZoomUI(value) {
  const numeric = Number(value) || 1;
  const formatted = Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(1);
  elements.scannerZoomLabel.textContent = `${formatted}x`;
  elements.scannerZoomBtn.classList.toggle("is-zoomed", !elements.scannerZoomBtn.disabled && numeric > 1.05);
}

function resetReticleCorners() {
  elements.scannerStage.classList.remove("is-locked");
  if (!elements.scannerOverlay) return;
  for (const prop of [
    "--tl-x",
    "--tl-y",
    "--tr-x",
    "--tr-y",
    "--bl-x",
    "--bl-y",
    "--br-x",
    "--br-y"
  ]) {
    elements.scannerOverlay.style.removeProperty(prop);
  }
}

function updateReticleCorners(trackState) {
  if (!trackState || !trackState.box || !elements.scannerOverlay) {
    resetReticleCorners();
    return;
  }
  const t = computeCornerTransforms(trackState.box, trackState.stageWidth, trackState.stageHeight);
  if (!t) {
    resetReticleCorners();
    return;
  }
  const style = elements.scannerOverlay.style;
  style.setProperty("--tl-x", `${t.tlX}px`);
  style.setProperty("--tl-y", `${t.tlY}px`);
  style.setProperty("--tr-x", `${t.trX}px`);
  style.setProperty("--tr-y", `${t.trY}px`);
  style.setProperty("--bl-x", `${t.blX}px`);
  style.setProperty("--bl-y", `${t.blY}px`);
  style.setProperty("--br-x", `${t.brX}px`);
  style.setProperty("--br-y", `${t.brY}px`);
  elements.scannerStage.classList.toggle("is-locked", Boolean(trackState.locked));
}

function resetScannerControls() {
  scannerCameraActive = false;
  elements.scannerStage.classList.remove("is-scanning");
  resetReticleCorners();
  elements.scannerTorchBtn.disabled = true;
  elements.scannerTorchBtn.title = "Flashlight unavailable on this camera";
  elements.scannerZoomBtn.disabled = true;
  elements.scannerZoomBtn.title = "Zoom unavailable on this camera";
  updateTorchUI(false);
  updateZoomUI(1);
}

function clearScannerError() {
  elements.scannerErrorWrap.classList.add("hidden");
  elements.scannerErrorTitle.textContent = "";
  elements.scannerError.textContent = "";
  elements.scannerRetryBtn.classList.add("hidden");
  elements.scannerStage.classList.remove("has-error");
}

function showScannerError(errInfo, { keepCameraRunning = false } = {}) {
  const title = (typeof errInfo === "object" && errInfo?.title) || "Camera Unavailable";
  const message = typeof errInfo === "string" ? errInfo : errInfo?.message || "Unable to start camera scanner.";
  const canRetry = typeof errInfo === "object" && Boolean(errInfo?.canRetry);

  setScannerStatus("");
  if (!keepCameraRunning) {
    resetScannerControls();
    elements.scannerStage.classList.add("has-error");
  }
  elements.scannerErrorTitle.textContent = title;
  elements.scannerError.textContent = message;
  elements.scannerRetryBtn.classList.toggle("hidden", !canRetry);
  elements.scannerErrorWrap.classList.remove("hidden");
  if (!canRetry && !keepCameraRunning) {
    elements.scannerManualInput.focus();
  }
}

function launchCameraScanner() {
  if (!isScannerModalOpen()) return;
  clearScannerError();
  resetScannerControls();
  setScannerStatus("Starting camera…");

  startScanner({
    readerId: "scanner-reader",
    onStarted: () => {
      if (!isScannerModalOpen()) return;
      scannerCameraActive = true;
      elements.scannerStage.classList.remove("has-error");
      elements.scannerStage.classList.add("is-scanning");
      if (!isScanningGalleryImage) {
        setScannerStatus("");
      }
    },
    onTrack: (trackState) => {
      if (!isScannerModalOpen()) return;
      updateReticleCorners(trackState);
    },
    onDetected: (code) => {
      const cb = activeScannerCallback;
      closeScannerModal();
      if (cb) cb(code);
    },
    onCapabilities: ({ torchSupported, torchOn, zoomSupported, zoomValue }) => {
      if (!isScannerModalOpen()) return;
      elements.scannerTorchBtn.disabled = !torchSupported;
      elements.scannerTorchBtn.title = torchSupported
        ? "Toggle flashlight"
        : "Flashlight unavailable on this camera";
      elements.scannerZoomBtn.disabled = !zoomSupported;
      elements.scannerZoomBtn.title = zoomSupported
        ? "Adjust camera zoom"
        : "Zoom unavailable on this camera";
      updateTorchUI(torchOn);
      updateZoomUI(zoomValue);
    },
    onPermissionStatus: (status) => {
      detachPermissionListener();
      activePermissionStatus = status;
      status.onchange = () => {
        if (!isScannerModalOpen()) return;
        if (status.state === "granted" && !elements.scannerErrorWrap.classList.contains("hidden")) {
          launchCameraScanner();
        }
      };
    },
    onError: (errInfo) => {
      if (!isScannerModalOpen()) return;
      showScannerError(errInfo);
    }
  });
}

function triggerGalleryPicker() {
  if (isScanningGalleryImage || !elements.scannerGalleryInput) return;
  elements.scannerGalleryInput.value = "";
  elements.scannerGalleryInput.click();
}

async function handleGalleryFileSelection(file) {
  if (!file || isScanningGalleryImage || !isScannerModalOpen()) return;
  isScanningGalleryImage = true;
  elements.scannerGalleryBtn.disabled = true;
  elements.scannerGalleryLabel.textContent = "Scanning…";
  clearScannerError();
  setScannerStatus("Scanning image…");

  try {
    const code = await scanImageFile(file);
    if (!isScannerModalOpen()) return;
    const cb = activeScannerCallback;
    closeScannerModal();
    if (cb) cb(code);
  } catch (errInfo) {
    if (!isScannerModalOpen()) return;
    const normalizedErr =
      errInfo && typeof errInfo === "object" && "message" in errInfo
        ? { ...errInfo, canRetry: !scannerCameraActive }
        : {
            code: "image-no-code",
            title: "No Code Found",
            canRetry: !scannerCameraActive,
            message: "No barcode or QR code could be read from that image. Try a sharper photo or enter the code manually."
          };
    showScannerError(normalizedErr, { keepCameraRunning: scannerCameraActive });
  } finally {
    isScanningGalleryImage = false;
    elements.scannerGalleryBtn.disabled = false;
    elements.scannerGalleryLabel.textContent = "Gallery";
    if (elements.scannerGalleryInput) {
      elements.scannerGalleryInput.value = "";
    }
    if (isScannerModalOpen() && scannerCameraActive) {
      setScannerStatus("");
    }
  }
}

export function markModalClean(modalId) {
  dirtyModals.delete(modalId);
}

export function hasUnsavedChanges() {
  return dirtyModals.size > 0;
}

export function openModal(modalId) {
  markModalClean(modalId);
  const el = $(modalId);
  if (el) el.classList.remove("hidden");
  if (SCANNER_HOST_MODALS.has(modalId)) {
    // Preload html5-qrcode ahead of tapping Scan so iOS keeps the user gesture for getUserMedia.
    preloadScanner().catch(() => {});
  }
}

function resetConfirmModalState() {
  pendingDoubleConfirm = null;
  pendingConfirmLoadingLabel = "Working…";
  if (elements.confirmDoubleWrap) {
    elements.confirmDoubleWrap.classList.add("hidden");
  }
  if (elements.confirmDoubleCheck) {
    elements.confirmDoubleCheck.checked = false;
  }
  if (elements.confirmOkBtn) {
    setButtonLoading(elements.confirmOkBtn, false);
  }
  if (elements.confirmCancelBtn) {
    elements.confirmCancelBtn.disabled = false;
  }
}

export function closeModal(modalId) {
  markModalClean(modalId);
  if (modalId === "scanner-modal") {
    closeScannerModal();
    return;
  }
  if (modalId === "confirm-modal") {
    pendingConfirmHandler = null;
    resetConfirmModalState();
  }
  const el = $(modalId);
  if (el) el.classList.add("hidden");
}

export function openConfirmModal({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  loadingLabel = "Working…",
  onConfirm,
  doubleConfirm = null
}) {
  resetConfirmModalState();
  pendingConfirmHandler = onConfirm;
  pendingDoubleConfirm = doubleConfirm;
  pendingConfirmLoadingLabel = loadingLabel;
  elements.confirmTitle.textContent = title;
  elements.confirmMessage.textContent = message;
  elements.confirmOkBtn.textContent = confirmLabel;
  elements.confirmCancelBtn.textContent = cancelLabel;
  openModal("confirm-modal");
}

export function requestCloseModal(modalId) {
  if (!GUARDED_FORM_MODALS.has(modalId) || !dirtyModals.has(modalId)) {
    closeModal(modalId);
    return;
  }
  openConfirmModal({
    title: "Discard changes?",
    message: "You have unsaved entries. Close without saving?",
    confirmLabel: "Discard",
    cancelLabel: "Keep Editing",
    onConfirm: () => closeModal(modalId)
  });
}

export function closeAllModals() {
  closeScannerModal();
  pendingConfirmHandler = null;
  dirtyModals.clear();
  ALL_MODAL_IDS.forEach((id) => {
    const el = $(id);
    if (el) el.classList.add("hidden");
  });
}

export function openScannerModal(onCode) {
  activeScannerCallback = onCode;
  elements.scannerManualInput.value = "";
  openModal("scanner-modal");
  launchCameraScanner();
}

export function closeScannerModal() {
  activeScannerCallback = null;
  isScanningGalleryImage = false;
  detachPermissionListener();
  setScannerStatus("");
  resetScannerControls();
  clearScannerError();
  elements.scannerGalleryBtn.disabled = false;
  elements.scannerGalleryLabel.textContent = "Gallery";
  if (elements.scannerGalleryInput) {
    elements.scannerGalleryInput.value = "";
  }
  stopScanner();
  elements.scannerModal.classList.add("hidden");
}

function loadImageModalSrc(src, title) {
  const reqId = ++activeImageModalReqId;
  activeImageModalSrc = src;

  const img = elements.imageModalImg;
  const stage = elements.imageModalStage;
  const loader = elements.imageModalLoader;
  const errBox = elements.imageModalError;

  img.alt = title;
  img.classList.remove("is-img-loaded");
  if (errBox) errBox.classList.add("hidden");
  if (stage) stage.classList.add("is-img-loading");
  if (loader) loader.classList.remove("hidden");

  img.onload = () => {
    if (reqId !== activeImageModalReqId) return;
    if (stage) stage.classList.remove("is-img-loading");
    if (loader) loader.classList.add("hidden");
    img.classList.add("is-img-loaded");
  };

  img.onerror = () => {
    if (reqId !== activeImageModalReqId) return;
    if (stage) stage.classList.remove("is-img-loading");
    if (loader) loader.classList.add("hidden");
    img.classList.remove("is-img-loaded");
    if (errBox) errBox.classList.remove("hidden");
  };

  img.src = src;
  if (img.complete && img.naturalWidth > 0) {
    img.onload();
  }
}

export function openImageModal(src, title = "Product Photo") {
  if (!src) return;
  elements.imageModalTitle.textContent = title;
  openModal("image-modal");
  loadImageModalSrc(src, title);
}

export function openDeleteConfirm(product, onConfirm) {
  openConfirmModal({
    title: "Delete Product",
    message: `Delete "${product.name}"? Existing transaction history will remain.`,
    confirmLabel: "Delete",
    cancelLabel: "Cancel",
    loadingLabel: "Deleting product…",
    onConfirm
  });
}

export function initModals() {
  const trackDirty = (e) => {
    const modal = e.target.closest(".modal-backdrop");
    if (modal && GUARDED_FORM_MODALS.has(modal.id)) {
      dirtyModals.add(modal.id);
    }
  };
  document.addEventListener("input", trackDirty);
  document.addEventListener("change", trackDirty);

  document.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      requestCloseModal(closeBtn.dataset.closeModal);
      return;
    }
    const backdrop = e.target.closest(".modal-backdrop");
    if (backdrop && e.target === backdrop) {
      requestCloseModal(backdrop.id);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!elements.confirmModal.classList.contains("hidden")) {
      pendingConfirmHandler = null;
      closeModal("confirm-modal");
      return;
    }
    const openModalEl = ALL_MODAL_IDS.map((id) => $(id)).find(
      (el) => el && !el.classList.contains("hidden")
    );
    if (openModalEl) {
      requestCloseModal(openModalEl.id);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!isScannerModalOpen()) return;
    if (document.hidden) {
      setScannerStatus("");
      resetScannerControls();
      stopScanner();
    } else if (!isScanningGalleryImage) {
      launchCameraScanner();
    }
  });

  elements.scannerRetryBtn.addEventListener("click", () => {
    launchCameraScanner();
  });

  elements.scannerGalleryBtn.addEventListener("click", triggerGalleryPicker);
  elements.scannerErrorGalleryBtn.addEventListener("click", triggerGalleryPicker);
  elements.scannerGalleryInput.addEventListener("change", () => {
    const file = elements.scannerGalleryInput.files?.[0];
    if (file) {
      handleGalleryFileSelection(file);
    }
  });

  elements.scannerTorchBtn.addEventListener("click", async () => {
    if (elements.scannerTorchBtn.disabled) return;
    elements.scannerTorchBtn.disabled = true;
    try {
      const isOn = await toggleTorch();
      updateTorchUI(isOn);
    } finally {
      if (isScannerModalOpen() && scannerCameraActive) {
        elements.scannerTorchBtn.disabled = false;
      }
    }
  });

  elements.scannerZoomBtn.addEventListener("click", async () => {
    if (elements.scannerZoomBtn.disabled) return;
    elements.scannerZoomBtn.disabled = true;
    try {
      const nextZoom = await cycleZoom();
      updateZoomUI(nextZoom);
    } finally {
      if (isScannerModalOpen() && scannerCameraActive) {
        elements.scannerZoomBtn.disabled = false;
      }
    }
  });

  elements.scannerManualForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = elements.scannerManualInput.value.trim();
    if (!code) return;
    const cb = activeScannerCallback;
    closeScannerModal();
    if (cb) cb(code);
  });

  if (elements.confirmDoubleCheck) {
    elements.confirmDoubleCheck.addEventListener("change", () => {
      if (!elements.confirmDoubleWrap.classList.contains("hidden")) {
        elements.confirmOkBtn.disabled = !elements.confirmDoubleCheck.checked;
      }
    });
  }

  if (elements.imageModalRetry) {
    elements.imageModalRetry.addEventListener("click", () => {
      if (!activeImageModalSrc) return;
      const sep = activeImageModalSrc.includes("?") ? "&" : "?";
      const retryUrl = activeImageModalSrc.startsWith("data:") || activeImageModalSrc.startsWith("blob:")
        ? activeImageModalSrc
        : `${activeImageModalSrc}${sep}retry=${Date.now()}`;
      loadImageModalSrc(retryUrl, elements.imageModalTitle.textContent || "Product Photo");
    });
  }

  elements.confirmCancelBtn.addEventListener("click", () => {
    pendingConfirmHandler = null;
    resetConfirmModalState();
    closeModal("confirm-modal");
  });

  elements.confirmOkBtn.addEventListener("click", async () => {
    if (!pendingConfirmHandler) return;

    // Step 1 -> Step 2 transition for double-confirmed destructive actions
    if (pendingDoubleConfirm) {
      const step2 = pendingDoubleConfirm;
      pendingDoubleConfirm = null;
      elements.confirmTitle.textContent = step2.title || "Final Confirmation";
      elements.confirmMessage.textContent =
        step2.message || "Please confirm that you want to permanently delete this record.";
      elements.confirmOkBtn.textContent = step2.confirmLabel || "Permanently Delete";
      if (elements.confirmDoubleLabel) {
        elements.confirmDoubleLabel.textContent =
          step2.checkLabel || "I understand this cannot be undone.";
      }
      if (elements.confirmDoubleCheck && elements.confirmDoubleWrap) {
        elements.confirmDoubleCheck.checked = false;
        elements.confirmDoubleWrap.classList.remove("hidden");
        elements.confirmOkBtn.disabled = true;
      }
      return;
    }

    const handler = pendingConfirmHandler;
    const loadingText = pendingConfirmLoadingLabel || "Working…";
    pendingConfirmHandler = null;
    setButtonLoading(elements.confirmOkBtn, true, loadingText);
    if (elements.confirmCancelBtn) elements.confirmCancelBtn.disabled = true;
    try {
      await handler();
      resetConfirmModalState();
      closeModal("confirm-modal");
    } catch (err) {
      notifyError("Confirm action error", err, "Could not complete action.");
    } finally {
      setButtonLoading(elements.confirmOkBtn, false);
      if (elements.confirmCancelBtn) elements.confirmCancelBtn.disabled = false;
      if (elements.confirmDoubleWrap && !elements.confirmDoubleWrap.classList.contains("hidden")) {
        elements.confirmOkBtn.disabled = !elements.confirmDoubleCheck?.checked;
      }
    }
  });
}
