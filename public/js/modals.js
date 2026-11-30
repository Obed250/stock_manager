import { startScanner, stopScanner } from "./scanner.js";
import { $, notifyError } from "./utils.js";

const ALL_MODAL_IDS = [
  "product-modal",
  "sale-modal",
  "stockin-modal",
  "expense-modal",
  "scanner-modal",
  "confirm-modal"
];

let activeScannerCallback = null;
let pendingDeleteHandler = null;

const elements = {
  scannerModal: $("scanner-modal"),
  scannerError: $("scanner-error"),
  scannerManualForm: $("scanner-manual-form"),
  scannerManualInput: $("scanner-manual-input"),
  closeScannerBtn: $("close-scanner-btn"),
  confirmModal: $("confirm-modal"),
  confirmMessage: $("confirm-message"),
  confirmCancelBtn: $("confirm-cancel-btn"),
  confirmOkBtn: $("confirm-ok-btn")
};

export function openModal(modalId) {
  const el = $(modalId);
  if (el) el.classList.remove("hidden");
}

export function closeModal(modalId) {
  if (modalId === "scanner-modal") {
    closeScannerModal();
    return;
  }
  const el = $(modalId);
  if (el) el.classList.add("hidden");
}

export function closeAllModals() {
  closeScannerModal();
  pendingDeleteHandler = null;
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

export function openDeleteConfirm(product, onConfirm) {
  pendingDeleteHandler = onConfirm;
  elements.confirmMessage.textContent = `Delete "${product.name}"? Existing transaction history will remain.`;
  openModal("confirm-modal");
}

export function initModals() {
  document.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }
    const backdrop = e.target.closest(".modal-backdrop");
    if (backdrop && e.target === backdrop) {
      closeModal(backdrop.id);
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

  elements.confirmCancelBtn.addEventListener("click", () => {
    pendingDeleteHandler = null;
    closeModal("confirm-modal");
  });

  elements.confirmOkBtn.addEventListener("click", async () => {
    if (!pendingDeleteHandler) return;
    const handler = pendingDeleteHandler;
    pendingDeleteHandler = null;
    elements.confirmOkBtn.disabled = true;
    try {
      await handler();
      closeModal("confirm-modal");
    } catch (err) {
      notifyError("Delete confirm error", err, "Could not complete deletion.");
    } finally {
      elements.confirmOkBtn.disabled = false;
    }
  });
}
