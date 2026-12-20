import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase-config.js";

const productsCol = collection(db, "products");
const transactionsCol = collection(db, "transactions");
const categoriesCol = collection(db, "categories");

export function subscribeProducts(onData, onError) {
  const q = query(productsCol, orderBy("name", "asc"));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(items);
    },
    onError
  );
}

export function subscribeTransactions(onData, onError, maxItems = 250) {
  const q = query(transactionsCol, orderBy("occurredAt", "desc"), limit(maxItems));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(items);
    },
    onError
  );
}

export function subscribeCategories(onData, onError) {
  const q = query(categoriesCol, orderBy("name", "asc"));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(items);
    },
    onError
  );
}

export async function createCategory(uid, payload) {
  const rawName = typeof payload === "string" ? payload : payload?.name;
  const name = String(rawName || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) throw new Error("Category name is required.");
  const nameLower = name.toLowerCase();
  const unit = ["pcs", "kg", "L"].includes(payload?.unit) ? payload.unit : "pcs";
  const rawThreshold = typeof payload === "object" ? payload?.lowStockThreshold : 3;
  const lowStockThreshold =
    Number.isFinite(Number(rawThreshold)) && Number(rawThreshold) >= 0 ? Number(rawThreshold) : 3;

  const docRef = await addDoc(categoriesCol, {
    ownerId: uid,
    name,
    nameLower,
    unit,
    lowStockThreshold,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return { id: docRef.id, name, nameLower, unit, lowStockThreshold };
}

export async function updateCategory(categoryId, payload, matchingProductIds = [], uid = null) {
  const name = String(payload?.name || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) throw new Error("Category name is required.");
  const nameLower = name.toLowerCase();
  const unit = ["pcs", "kg", "L"].includes(payload?.unit) ? payload.unit : "pcs";
  const lowStockThreshold =
    Number.isFinite(Number(payload?.lowStockThreshold)) && Number(payload.lowStockThreshold) >= 0
      ? Number(payload.lowStockThreshold)
      : 3;
  const batch = writeBatch(db);

  if (categoryId) {
    batch.update(doc(db, "categories", categoryId), {
      name,
      nameLower,
      unit,
      lowStockThreshold,
      updatedAt: serverTimestamp()
    });
  } else if (uid) {
    const newCatRef = doc(categoriesCol);
    batch.set(newCatRef, {
      ownerId: uid,
      name,
      nameLower,
      unit,
      lowStockThreshold,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }

  for (const productId of matchingProductIds) {
    batch.update(doc(db, "products", productId), {
      category: name,
      unit,
      lowStockThreshold,
      updatedAt: serverTimestamp()
    });
  }

  await batch.commit();
  return { name, nameLower, unit, lowStockThreshold };
}

export async function removeCategory(categoryId, matchingProductIds = []) {
  const batch = writeBatch(db);
  if (categoryId) {
    batch.delete(doc(db, "categories", categoryId));
  }
  for (const productId of matchingProductIds) {
    batch.update(doc(db, "products", productId), {
      category: "",
      updatedAt: serverTimestamp()
    });
  }
  await batch.commit();
}

export async function registerProduct(uid, data) {
  const initialStock = Number(data.initialStock) || 0;
  const costPrice = Number(data.costPrice) || 0;
  const sellingPrice = Number(data.sellingPrice) || 0;
  const lowStockThreshold = Number(data.lowStockThreshold) || 0;
  if (sellingPrice < costPrice) {
    throw new Error("Selling price cannot be lower than cost price.");
  }

  const productRef = doc(productsCol);
  const batch = writeBatch(db);

  batch.set(productRef, {
    ownerId: uid,
    name: data.name.trim(),
    sku: (data.sku || "").trim(),
    category: (data.category || "").trim(),
    unit: (data.unit || "pcs").trim(),
    costPrice,
    sellingPrice,
    currentStock: initialStock,
    lowStockThreshold,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  if (initialStock > 0) {
    const txRef = doc(transactionsCol);
    batch.set(txRef, {
      ownerId: uid,
      type: "stock_in",
      productId: productRef.id,
      productName: data.name.trim(),
      quantity: initialStock,
      unitPrice: costPrice,
      costPriceAtSale: null,
      totalAmount: Number((initialStock * costPrice).toFixed(2)),
      paymentMethod: "cash",
      partyName: "Opening Stock",
      expenseCategory: null,
      note: "Initial stock on product registration",
      occurredAt: serverTimestamp(),
      createdAt: serverTimestamp()
    });
  }

  await batch.commit();
  return productRef.id;
}

export async function updateProduct(productId, data) {
  const costPrice = Number(data.costPrice) || 0;
  const sellingPrice = Number(data.sellingPrice) || 0;
  if (sellingPrice < costPrice) {
    throw new Error("Selling price cannot be lower than cost price.");
  }
  const productRef = doc(db, "products", productId);
  await updateDoc(productRef, {
    name: data.name.trim(),
    sku: (data.sku || "").trim(),
    category: (data.category || "").trim(),
    unit: (data.unit || "pcs").trim(),
    costPrice,
    sellingPrice,
    lowStockThreshold: Number(data.lowStockThreshold) || 0,
    updatedAt: serverTimestamp()
  });
}

export async function updateProductImages(productId, imageUrl, thumbUrl) {
  const productRef = doc(db, "products", productId);
  await updateDoc(productRef, {
    imageUrl: imageUrl || null,
    thumbUrl: thumbUrl || null,
    updatedAt: serverTimestamp()
  });
}

export async function removeProduct(productId) {
  await deleteDoc(doc(db, "products", productId));
}

export async function recordStockIn(uid, payload) {
  const quantity = Number(payload.quantity);
  const unitPrice = Number(payload.unitPrice);
  if (!payload.productId) throw new Error("Please select a product.");
  if (!(quantity > 0)) throw new Error("Quantity must be greater than 0.");
  if (unitPrice < 0 || Number.isNaN(unitPrice)) throw new Error("Unit cost must be 0 or more.");

  const productRef = doc(db, "products", payload.productId);
  const txRef = doc(transactionsCol);

  await runTransaction(db, async (tx) => {
    const productSnap = await tx.get(productRef);
    if (!productSnap.exists()) {
      throw new Error("Selected product no longer exists.");
    }
    const product = productSnap.data();
    const newStock = (Number(product.currentStock) || 0) + quantity;

    tx.update(productRef, {
      currentStock: newStock,
      costPrice: unitPrice > 0 ? unitPrice : Number(product.costPrice) || 0,
      updatedAt: serverTimestamp()
    });

    tx.set(txRef, {
      ownerId: uid,
      type: "stock_in",
      productId: productSnap.id,
      productName: product.name,
      quantity,
      unitPrice,
      costPriceAtSale: null,
      totalAmount: Number((quantity * unitPrice).toFixed(2)),
      paymentMethod: payload.paymentMethod || "cash",
      partyName: (payload.partyName || "").trim(),
      expenseCategory: null,
      note: (payload.note || "").trim(),
      occurredAt: serverTimestamp(),
      createdAt: serverTimestamp()
    });
  });
}

export async function recordSale(uid, payload) {
  const quantity = Number(payload.quantity);
  const unitPrice = Number(payload.unitPrice);
  if (!payload.productId) throw new Error("Please select a product.");
  if (!(quantity > 0)) throw new Error("Quantity must be greater than 0.");
  if (unitPrice < 0 || Number.isNaN(unitPrice)) throw new Error("Selling price must be 0 or more.");

  const productRef = doc(db, "products", payload.productId);
  const txRef = doc(transactionsCol);

  await runTransaction(db, async (tx) => {
    const productSnap = await tx.get(productRef);
    if (!productSnap.exists()) {
      throw new Error("Selected product no longer exists.");
    }
    const product = productSnap.data();
    const available = Number(product.currentStock) || 0;
    if (available < quantity) {
      throw new Error(`Insufficient stock for ${product.name}. Available: ${available} ${product.unit || "pcs"}.`);
    }

    const costPriceAtSale = Number(product.costPrice) || 0;
    if (unitPrice < costPriceAtSale) {
      throw new Error(
        `Selling price cannot be lower than cost price (${costPriceAtSale.toLocaleString()} RWF).`
      );
    }
    tx.update(productRef, {
      currentStock: available - quantity,
      updatedAt: serverTimestamp()
    });

    tx.set(txRef, {
      ownerId: uid,
      type: "sale",
      productId: productSnap.id,
      productName: product.name,
      quantity,
      unitPrice,
      costPriceAtSale,
      totalAmount: Number((quantity * unitPrice).toFixed(2)),
      paymentMethod: payload.paymentMethod || "cash",
      partyName: (payload.partyName || "").trim(),
      expenseCategory: null,
      note: (payload.note || "").trim(),
      occurredAt: serverTimestamp(),
      createdAt: serverTimestamp()
    });
  });
}

export async function recordExpense(uid, payload) {
  const totalAmount = Number(payload.totalAmount);
  if (!(totalAmount > 0)) throw new Error("Expense amount must be greater than 0.");

  await addDoc(transactionsCol, {
    ownerId: uid,
    type: "expense",
    productId: null,
    productName: null,
    quantity: null,
    unitPrice: null,
    costPriceAtSale: null,
    totalAmount: Number(totalAmount.toFixed(2)),
    paymentMethod: payload.paymentMethod || "cash",
    partyName: (payload.partyName || "").trim(),
    expenseCategory: payload.expenseCategory || "other",
    note: (payload.note || "").trim(),
    occurredAt: serverTimestamp(),
    createdAt: serverTimestamp()
  });
}

export async function removeTransaction(txId) {
  if (!txId) throw new Error("Transaction ID is required.");
  const txRef = doc(db, "transactions", txId);

  await runTransaction(db, async (tx) => {
    const txSnap = await tx.get(txRef);
    if (!txSnap.exists()) {
      throw new Error("Transaction no longer exists.");
    }
    const txData = txSnap.data();
    const qty = Number(txData.quantity) || 0;

    if ((txData.type === "sale" || txData.type === "stock_in") && txData.productId && qty > 0) {
      const productRef = doc(db, "products", txData.productId);
      const productSnap = await tx.get(productRef);
      if (productSnap.exists()) {
        const currentStock = Number(productSnap.data().currentStock) || 0;
        const adjustedStock =
          txData.type === "sale" ? currentStock + qty : Math.max(0, currentStock - qty);
        tx.update(productRef, {
          currentStock: adjustedStock,
          updatedAt: serverTimestamp()
        });
      }
    }

    tx.delete(txRef);
  });
}

export function subscribeUserPreferences(uid, onData, onError) {
  if (!uid) return () => {};
  const prefRef = doc(db, "userPreferences", uid);
  return onSnapshot(
    prefRef,
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    (err) => {
      if (typeof onError === "function") onError(err);
    }
  );
}

export async function saveUserThemePreference(uid, theme) {
  if (!uid) return;
  const normalized = theme === "auto" || theme === "light" || theme === "dark" ? theme : "auto";
  const prefRef = doc(db, "userPreferences", uid);
  await setDoc(prefRef, {
    theme: normalized,
    updatedAt: serverTimestamp()
  });
}
