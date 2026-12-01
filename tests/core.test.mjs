import test from "node:test";
import assert from "node:assert/strict";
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
