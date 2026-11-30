import { getTxTimestampMs } from "./utils.js";

export const state = {
  user: null,
  activeView: "dashboard",
  timeframeDays: 1,
  selectedProductId: null,
  selectedImageFile: null,
  previewObjectUrl: null,
  removeExistingImage: false,
  productsLoading: true,
  transactionsLoading: true,
  productsPage: 1,
  productsPageSize: 10,
  recentTxPage: 1,
  recentTxPageSize: 10,
  txPage: 1,
  txPageSize: 10,
  txFilter: "all",
  products: [],
  transactions: []
};

const listeners = new Set();

export function onStateChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(scope) {
  for (const fn of listeners) {
    fn(scope, state);
  }
}

export function sortProducts(items) {
  return [...items].sort((a, b) =>
    (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }) ||
    String(a.id || "").localeCompare(String(b.id || ""))
  );
}

export function sortTransactions(items) {
  return [...items].sort((a, b) => {
    const diff = getTxTimestampMs(b.occurredAt) - getTxTimestampMs(a.occurredAt);
    if (diff !== 0) return diff;
    return String(b.id || "").localeCompare(String(a.id || ""));
  });
}

export function setProducts(items) {
  state.products = sortProducts(items);
  state.productsLoading = false;
  emit("products");
}

export function setTransactions(items) {
  state.transactions = sortTransactions(items);
  state.transactionsLoading = false;
  emit("transactions");
}

export function setLoading(productsLoading, transactionsLoading) {
  state.productsLoading = productsLoading;
  state.transactionsLoading = transactionsLoading;
  emit("loading");
}

export function resetStore() {
  state.products = [];
  state.transactions = [];
  state.productsLoading = true;
  state.transactionsLoading = true;
  state.selectedProductId = null;
  state.productsPage = 1;
  state.recentTxPage = 1;
  state.txPage = 1;
  emit("reset");
}
