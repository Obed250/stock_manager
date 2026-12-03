import { scanBarcodeFromFile, startScanner, stopScanner } from "./scanner.js";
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

const dirtyModals = new Set();
let activeScannerCallback = null;
let pendingConfirmHandler = null;

const elements = {
  scannerModal: $("scanner-modal"),
  scannerError: $("scanner-error"),
  scannerManualForm: $("scanner-manual-form"),
  scannerManualInput: $("scanner-manual-input"),
  scannerPhotoBtn: $("scanner-photo-btn"),
  scannerPhotoInput: $("scanner-photo-input"),
  closeScannerBtn: $("close-scanner-btn"),
  confirmModal: $("confirm-modal"),
  confirmTitle: $("confirm-title"),
  confirmMessage: $("confirm-message"),
  confirmCancelBtn: $("confirm-cancel-btn"),
  confirmOkBtn: $("confirm-ok-btn"),
  imageModalTitle: $("image-modal-title"),
  imageModalImg: $("image-modal-img")
};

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
  elements.scannerError.classList.add("hidden");
  elements.scannerError.textContent = "";
  elements.scannerManualInput.value = "";
  openModal("scanner-modal");

  startScanner({
    readerId: "scanner-reader",
    onDetected: (code) => {
      const cb = activeScannerCallback;
      closeScannerModal();
      if (cb) cb(code);
    },
    onError: (msg) => {
      elements.scannerError.textContent = msg;
      elements.scannerError.classList.remove("hidden");
      elements.scannerManualInput.focus();
    }
  });
}

export function closeScannerModal() {
  activeScannerCallback = null;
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

  elements.closeScannerBtn.addEventListener("click", closeScannerModal);

  elements.scannerManualForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = elements.scannerManualInput.value.trim();
    if (!code) return;
    const cb = activeScannerCallback;
    closeScannerModal();
    if (cb) cb(code);
  });

  elements.scannerPhotoBtn.addEventListener("click", () => {
    elements.scannerPhotoInput.click();
  });

  elements.scannerPhotoInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    elements.scannerPhotoInput.value = "";
    if (!file) return;
    try {
      const code = await scanBarcodeFromFile("scanner-reader", file);
      if (code) {
        const cb = activeScannerCallback;
        closeScannerModal();
        if (cb) cb(code);
      } else {
        elements.scannerError.textContent = "No barcode or QR code detected in that photo.";
        elements.scannerError.classList.remove("hidden");
      }
    } catch {
      elements.scannerError.textContent = "Could not read a barcode or QR code from that photo.";
      elements.scannerError.classList.remove("hidden");
    }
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
