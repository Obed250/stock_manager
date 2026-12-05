import {
  cycleZoom,
  preloadScanner,
  startScanner,
  stopScanner,
  toggleTorch
} from "./scanner.js";
import { $, notifyError } from "./utils.js";

const ALL_MODAL_IDS = [
  "product-modal",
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

const elements = {
  scannerModal: $("scanner-modal"),
  scannerControls: $("scanner-controls"),
  scannerTorchBtn: $("scanner-torch-btn"),
  scannerTorchLabel: $("scanner-torch-label"),
  scannerZoomBtn: $("scanner-zoom-btn"),
  scannerZoomLabel: $("scanner-zoom-label"),
  scannerErrorWrap: $("scanner-error-wrap"),
  scannerError: $("scanner-error"),
  scannerRetryBtn: $("scanner-retry-btn"),
  scannerManualForm: $("scanner-manual-form"),
  scannerManualInput: $("scanner-manual-input"),
  closeScannerBtn: $("close-scanner-btn"),
  confirmModal: $("confirm-modal"),
  confirmTitle: $("confirm-title"),
  confirmMessage: $("confirm-message"),
  confirmCancelBtn: $("confirm-cancel-btn"),
  confirmOkBtn: $("confirm-ok-btn"),
  imageModalTitle: $("image-modal-title"),
  imageModalImg: $("image-modal-img")
};

function isScannerModalOpen() {
  return Boolean(elements.scannerModal && !elements.scannerModal.classList.contains("hidden"));
}

function detachPermissionListener() {
  if (activePermissionStatus) {
    activePermissionStatus.onchange = null;
    activePermissionStatus = null;
  }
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
}

function resetScannerControls() {
  elements.scannerControls.classList.add("hidden");
  elements.scannerTorchBtn.classList.add("hidden");
  elements.scannerZoomBtn.classList.add("hidden");
  updateTorchUI(false);
  updateZoomUI(1);
}

function clearScannerError() {
  elements.scannerErrorWrap.classList.add("hidden");
  elements.scannerError.textContent = "";
  elements.scannerRetryBtn.classList.add("hidden");
}

function showScannerError(errInfo) {
  const message = typeof errInfo === "string" ? errInfo : errInfo?.message || "Unable to start camera scanner.";
  const canRetry = typeof errInfo === "object" && Boolean(errInfo?.canRetry);
  resetScannerControls();
  elements.scannerError.textContent = message;
  elements.scannerRetryBtn.classList.toggle("hidden", !canRetry);
  elements.scannerErrorWrap.classList.remove("hidden");
  if (!canRetry) {
    elements.scannerManualInput.focus();
  }
}

function launchCameraScanner() {
  if (!isScannerModalOpen()) return;
  clearScannerError();
  resetScannerControls();

  startScanner({
    readerId: "scanner-reader",
    onDetected: (code) => {
      const cb = activeScannerCallback;
      closeScannerModal();
      if (cb) cb(code);
    },
    onCapabilities: ({ torchSupported, torchOn, zoomSupported, zoomValue }) => {
      if (!isScannerModalOpen()) return;
      elements.scannerTorchBtn.classList.toggle("hidden", !torchSupported);
      elements.scannerZoomBtn.classList.toggle("hidden", !zoomSupported);
      elements.scannerControls.classList.toggle("hidden", !torchSupported && !zoomSupported);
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

export function closeModal(modalId) {
  markModalClean(modalId);
  if (modalId === "scanner-modal") {
    closeScannerModal();
    return;
  }
  const el = $(modalId);
  if (el) el.classList.add("hidden");
}

export function openConfirmModal({ title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", onConfirm }) {
  pendingConfirmHandler = onConfirm;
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
  detachPermissionListener();
  resetScannerControls();
  clearScannerError();
  stopScanner();
  elements.scannerModal.classList.add("hidden");
}

export function openImageModal(src, title = "Product Photo") {
  if (!src) return;
  elements.imageModalTitle.textContent = title;
  elements.imageModalImg.src = src;
  elements.imageModalImg.alt = title;
  openModal("image-modal");
}

export function openDeleteConfirm(product, onConfirm) {
  openConfirmModal({
    title: "Delete Product",
    message: `Delete "${product.name}"? Existing transaction history will remain.`,
    confirmLabel: "Delete",
    cancelLabel: "Cancel",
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
      resetScannerControls();
      stopScanner();
    } else {
      launchCameraScanner();
    }
  });

  elements.closeScannerBtn.addEventListener("click", closeScannerModal);

  elements.scannerRetryBtn.addEventListener("click", () => {
    launchCameraScanner();
  });

  elements.scannerTorchBtn.addEventListener("click", async () => {
    elements.scannerTorchBtn.disabled = true;
    try {
      const isOn = await toggleTorch();
      updateTorchUI(isOn);
    } finally {
      elements.scannerTorchBtn.disabled = false;
    }
  });

  elements.scannerZoomBtn.addEventListener("click", async () => {
    elements.scannerZoomBtn.disabled = true;
    try {
      const nextZoom = await cycleZoom();
      updateZoomUI(nextZoom);
    } finally {
      elements.scannerZoomBtn.disabled = false;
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

  elements.confirmCancelBtn.addEventListener("click", () => {
    pendingConfirmHandler = null;
    closeModal("confirm-modal");
  });

  elements.confirmOkBtn.addEventListener("click", async () => {
    if (!pendingConfirmHandler) return;
    const handler = pendingConfirmHandler;
    pendingConfirmHandler = null;
    elements.confirmOkBtn.disabled = true;
    try {
      await handler();
      closeModal("confirm-modal");
    } catch (err) {
      notifyError("Confirm action error", err, "Could not complete action.");
    } finally {
      elements.confirmOkBtn.disabled = false;
    }
  });
}
