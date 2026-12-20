import { prefersReducedMotion, triggerErrorShake } from "./motion.js";

export const $ = (id) => document.getElementById(id);

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatMoney(num) {
  const n = Number(num);
  const safe = Number.isFinite(n) ? n : 0;
  return `${safe.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })} RWF`;
}

export function formatDateTime(ts) {
  if (!ts) return "Just now";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return "Just now";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function getTxTimestampMs(ts) {
  if (!ts) return Date.now();
  if (typeof ts.toDate === "function") return ts.toDate().getTime();
  const ms = new Date(ts).getTime();
  return Number.isFinite(ms) ? ms : Date.now();
}

export function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : "";
}

export function formatPayment(method) {
  const map = {
    cash: "Cash",
    mobile_money: "Mobile Money",
    bank_transfer: "Bank Transfer",
    credit: "Credit"
  };
  return map[method] || method || "Cash";
}

const VALID_UNITS = new Set(["pcs", "kg", "L"]);

export function normalizeUnit(unit) {
  const u = String(unit || "").trim();
  return VALID_UNITS.has(u) ? u : "pcs";
}

export function parsePositiveNumber(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`${label} must be greater than zero.`);
  }
  return n;
}

export function parseNonNegativeNumber(value, label) {
  const n = Number(value === "" || value === null || value === undefined ? 0 : value);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} must be 0 or greater.`);
  }
  return n;
}

export function requireNonEmptyString(value, label, maxLen = 120) {
  const s = String(value || "").trim();
  if (!s) throw new Error(`${label} is required.`);
  return s.slice(0, maxLen);
}

let toastTimer = null;
let toastHideTimer = null;

export function showToast(message, isError = false) {
  const toast = $("toast");
  if (!toast) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);

  const iconSvg = isError
    ? `<span class="toast-icon" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="7" x2="12" y2="13"></line><circle cx="12" cy="17" r="1"></circle></svg></span>`
    : `<span class="toast-icon" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline class="toast-check-path" points="20 6 9 17 4 12"></polyline></svg></span>`;

  toast.className = "toast hidden";
  toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  void toast.offsetWidth;
  toast.className = isError ? "toast error" : "toast";

  toastTimer = setTimeout(() => {
    if (prefersReducedMotion()) {
      toast.classList.add("hidden");
      return;
    }
    toast.classList.add("toast-closing");
    toastHideTimer = setTimeout(() => {
      toast.classList.add("hidden");
      toast.classList.remove("toast-closing");
    }, 220);
  }, 3400);
}

const FIREBASE_ERROR_MAP = {
  "auth/user-not-found": "No such user was found. Please contact the admin for support.",
  "auth/invalid-credential": "No such user was found. Please contact the admin for support.",
  "auth/invalid-login-credentials": "No such user was found. Please contact the admin for support.",
  "auth/wrong-password": "No such user was found. Please contact the admin for support.",
  "auth/user-disabled": "This account has been disabled. Please contact the admin for support.",
  "auth/too-many-requests": "Too many failed attempts. Please wait a moment and try again.",
  "auth/popup-closed-by-user": "Sign-in was cancelled.",
  "auth/cancelled-popup-request": "Sign-in was cancelled.",
  "auth/popup-blocked": "Sign-in popup was blocked. Please allow popups and try again.",
  "auth/unauthorized-domain": "This domain is not authorized for sign-in. Please contact the admin.",
  "auth/network-request-failed": "Network error. Please check your internet connection.",
  "auth/admin-restricted-operation": "Account creation is disabled. Please contact the admin for support.",
  "permission-denied": "You do not have permission to perform this action.",
  "unavailable": "Service temporarily unavailable. Please check your connection and try again.",
  "deadline-exceeded": "Request timed out. Please try again.",
  "not-found": "The requested item could not be found.",
  "already-exists": "This record already exists.",
  "resource-exhausted": "Service limit reached. Please try again later.",
  "failed-precondition": "Unable to complete this action right now. Please try again.",
  "storage/unauthorized": "You do not have permission to upload or remove product photos.",
  "storage/canceled": "Photo upload was cancelled.",
  "storage/retry-limit-exceeded": "Photo upload timed out. Please check your connection.",
  "storage/quota-exceeded": "Storage limit reached. Please contact the admin."
};

export function getFriendlyError(err, fallback = "Something went wrong. Please try again.") {
  const code = err?.code || "";
  if (code && FIREBASE_ERROR_MAP[code]) {
    return FIREBASE_ERROR_MAP[code];
  }
  const msg = typeof err?.message === "string" ? err.message : "";
  if (!code && msg && !msg.startsWith("Firebase")) {
    return msg;
  }
  return fallback;
}

export function notifyError(context, err, fallback) {
  console.error(`${context}:`, err);
  showToast(getFriendlyError(err, fallback), true);
  if (typeof document !== "undefined") {
    const activeModalCard = document.querySelector(".modal-backdrop:not(.hidden) .modal-card");
    if (activeModalCard) triggerErrorShake(activeModalCard);
  }
}

const activeTasks = new Set();

function emitTaskCount() {
  if (typeof document !== "undefined") {
    document.dispatchEvent(new CustomEvent("hc:tasks-change", { detail: { count: activeTasks.size } }));
  }
}

export function getActiveTaskCount() {
  return activeTasks.size;
}

export function setButtonLoading(btn, isLoading, loadingLabel = "") {
  if (!btn) return;
  if (isLoading) {
    if (!btn.dataset.hcOrigBtnHtml) {
      btn.dataset.hcOrigBtnHtml = btn.innerHTML;
    }
    btn.classList.add("is-loading");
    btn.setAttribute("aria-busy", "true");
    btn.disabled = true;
    const text = loadingLabel || btn.textContent.trim() || "Working…";
    btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span class="btn-loading-label">${escapeHtml(text)}</span>`;
  } else {
    btn.classList.remove("is-loading");
    btn.removeAttribute("aria-busy");
    btn.disabled = false;
    if (btn.dataset.hcOrigBtnHtml !== undefined) {
      btn.innerHTML = btn.dataset.hcOrigBtnHtml;
      delete btn.dataset.hcOrigBtnHtml;
    }
  }
}

export function startBackgroundTask(initialLabel, { detail = "" } = {}) {
  const token = Symbol("bg-task");
  activeTasks.add(token);
  emitTaskCount();

  let el = null;
  let labelEl = null;
  let detailEl = null;
  let iconEl = null;
  let finished = false;

  if (typeof document !== "undefined") {
    const stack = $("activity-stack");
    if (stack) {
      el = document.createElement("div");
      el.className = "activity-pill";
      el.innerHTML = `
        <span class="activity-icon" aria-hidden="true"><span class="btn-spinner"></span></span>
        <span class="activity-copy">
          <span class="activity-label">${escapeHtml(initialLabel)}</span>
          <span class="activity-detail${detail ? "" : " hidden"}">${escapeHtml(detail)}</span>
        </span>`;
      labelEl = el.querySelector(".activity-label");
      detailEl = el.querySelector(".activity-detail");
      iconEl = el.querySelector(".activity-icon");
      stack.appendChild(el);
    }
  }

  const removePillAfter = (delayMs) => {
    if (!el) return;
    window.setTimeout(() => {
      if (prefersReducedMotion()) {
        el?.remove();
        return;
      }
      el.classList.add("is-leaving");
      window.setTimeout(() => el?.remove(), 220);
    }, delayMs);
  };

  return {
    update(nextLabel, nextDetail) {
      if (finished) return;
      if (labelEl && nextLabel) labelEl.textContent = nextLabel;
      if (detailEl && nextDetail !== undefined) {
        detailEl.textContent = nextDetail;
        detailEl.classList.toggle("hidden", !nextDetail);
      }
    },
    complete(doneLabel) {
      if (finished) return;
      finished = true;
      activeTasks.delete(token);
      emitTaskCount();
      if (el) {
        el.classList.add("is-done");
        if (labelEl && doneLabel) labelEl.textContent = doneLabel;
        if (iconEl) {
          iconEl.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline class="toast-check-path" points="20 6 9 17 4 12"></polyline></svg>`;
        }
        removePillAfter(1800);
      }
    },
    fail(errorLabel) {
      if (finished) return;
      finished = true;
      activeTasks.delete(token);
      emitTaskCount();
      if (el) {
        el.classList.add("is-error");
        if (labelEl && errorLabel) labelEl.textContent = errorLabel;
        if (iconEl) {
          iconEl.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="7" x2="12" y2="13"></line><circle cx="12" cy="17" r="1"></circle></svg>`;
        }
        removePillAfter(3200);
      }
    }
  };
}

export async function setSubmitting(formEl, submitBtn, asyncFn, loadingLabel = "") {
  if (!submitBtn || submitBtn.dataset.submitting === "true") return;
  submitBtn.dataset.submitting = "true";
  const controls = formEl ? Array.from(formEl.querySelectorAll("input, select, button")) : [submitBtn];
  controls.forEach((el) => { el.disabled = true; });
  if (formEl) formEl.setAttribute("aria-busy", "true");
  setButtonLoading(submitBtn, true, loadingLabel);
  try {
    return await asyncFn();
  } finally {
    setButtonLoading(submitBtn, false);
    controls.forEach((el) => { el.disabled = false; });
    if (formEl) formEl.removeAttribute("aria-busy");
    delete submitBtn.dataset.submitting;
  }
}
