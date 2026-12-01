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
