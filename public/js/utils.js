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

export function showToast(message, isError = false) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.className = isError ? "toast error" : "toast";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 3500);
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
}

export async function setSubmitting(formEl, submitBtn, asyncFn) {
  if (submitBtn.dataset.submitting === "true") return;
  submitBtn.dataset.submitting = "true";
  const controls = formEl ? Array.from(formEl.querySelectorAll("input, select, button")) : [submitBtn];
  controls.forEach((el) => { el.disabled = true; });
  try {
    return await asyncFn();
  } finally {
    controls.forEach((el) => { el.disabled = false; });
    delete submitBtn.dataset.submitting;
  }
}
