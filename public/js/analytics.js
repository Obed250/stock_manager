export function summarizePeriod(txs) {
  let salesTotal = 0;
  let salesCount = 0;
  let cogsTotal = 0;
  let expensesTotal = 0;
  let expensesCount = 0;

  for (const tx of txs) {
    if (tx.type === "sale") {
      salesTotal += Number(tx.totalAmount) || 0;
      cogsTotal += (Number(tx.quantity) || 0) * (Number(tx.costPriceAtSale) || 0);
      salesCount += 1;
    } else if (tx.type === "expense") {
      expensesTotal += Number(tx.totalAmount) || 0;
      expensesCount += 1;
    }
  }

  const grossProfit = salesTotal - cogsTotal;
  const netProfit = grossProfit - expensesTotal;
  return { salesTotal, salesCount, expensesTotal, expensesCount, grossProfit, netProfit };
}

export function getTxMetricValue(tx, metric) {
  if (metric === "sales") return tx.type === "sale" ? Number(tx.totalAmount) || 0 : 0;
  if (metric === "expenses") return tx.type === "expense" ? Number(tx.totalAmount) || 0 : 0;
  if (tx.type === "sale") {
    const rev = Number(tx.totalAmount) || 0;
    const cogs = (Number(tx.quantity) || 0) * (Number(tx.costPriceAtSale) || 0);
    return rev - cogs;
  }
  if (tx.type === "expense") return -(Number(tx.totalAmount) || 0);
  return 0;
}

export function computeLowStockItems(products) {
  return products
    .filter((p) => (Number(p.currentStock) || 0) <= (Number(p.lowStockThreshold) || 0))
    .sort((a, b) => (Number(a.currentStock) || 0) - (Number(b.currentStock) || 0));
}

export function normalizeCategoryName(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 60);
}

const VALID_UNITS = new Set(["pcs", "kg", "L"]);

function safeUnit(raw) {
  return VALID_UNITS.has(raw) ? raw : "pcs";
}

function safeThreshold(raw, fallback = 3) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function summarizeCategories(products = [], categories = []) {
  const byKey = new Map();

  for (const cat of categories) {
    const name = normalizeCategoryName(cat?.name);
    if (!name) continue;
    const key = name.toLowerCase();
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: cat.id || null,
        name,
        nameLower: key,
        unit: safeUnit(cat.unit),
        lowStockThreshold: safeThreshold(cat.lowStockThreshold, 3),
        productCount: 0,
        inStockCount: 0,
        stockCount: 0,
        totalStock: 0
      });
    }
  }

  for (const p of products) {
    const name = normalizeCategoryName(p?.category);
    if (!name) continue;
    const key = name.toLowerCase();
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        id: null,
        name,
        nameLower: key,
        unit: safeUnit(p?.unit),
        lowStockThreshold: safeThreshold(p?.lowStockThreshold, 3),
        productCount: 0,
        inStockCount: 0,
        stockCount: 0,
        totalStock: 0
      };
      byKey.set(key, entry);
    }
    const stock = Number(p.currentStock) || 0;
    entry.productCount += 1;
    if (stock > 0) {
      entry.inStockCount += 1;
      entry.stockCount += 1;
    }
    entry.totalStock += stock;
  }

  return Array.from(byKey.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  );
}

export function computeLowStockCategories(products = [], categories = []) {
  return summarizeCategories(products, categories)
    .filter((cat) => cat.inStockCount <= cat.lowStockThreshold)
    .sort((a, b) => a.inStockCount - b.inStockCount || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export function findDuplicateSkuProduct(products = [], rawSku, excludeProductId = null) {
  const normalized = String(rawSku || "").trim().toLowerCase();
  if (!normalized) return null;
  return (
    products.find(
      (p) =>
        p.id !== excludeProductId &&
        String(p.sku || "").trim().toLowerCase() === normalized
    ) || null
  );
}

export function isSellingPriceValid(costPrice, sellingPrice) {
  const cost = Number(costPrice);
  const sell = Number(sellingPrice);
  if (!Number.isFinite(cost) || !Number.isFinite(sell)) return false;
  if (cost < 0 || sell < 0) return false;
  return sell >= cost;
}

export function escapeCsvCell(raw) {
  let str = raw === null || raw === undefined ? "" : String(raw);
  // Neutralize spreadsheet formula injection when opened in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTransactionsCsv(transactions = [], formatDateFn = (v) => String(v || "")) {
  const headers = [
    "Date",
    "Type",
    "Item / Category",
    "Quantity",
    "Unit Price",
    "Total Amount",
    "Payment Method",
    "Party",
    "Note"
  ];
  const rows = [headers.map(escapeCsvCell).join(",")];

  for (const tx of transactions) {
    const typeLabel =
      tx.type === "sale" ? "Sale" : tx.type === "stock_in" ? "Stock In" : "Expense";
    const itemLabel =
      tx.type === "expense" ? tx.expenseCategory || "other" : tx.productName || "Product";
    const qty = tx.type === "expense" ? "" : Number(tx.quantity) || 0;
    const unitPrice = tx.type === "expense" ? "" : Number(tx.unitPrice) || 0;
    const total = Number(tx.totalAmount) || 0;
    rows.push(
      [
        formatDateFn(tx.occurredAt),
        typeLabel,
        itemLabel,
        qty,
        unitPrice,
        total,
        tx.paymentMethod || "",
        tx.partyName || "",
        tx.note || ""
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  return `\uFEFF${rows.join("\r\n")}`;
}
