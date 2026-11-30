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
  updateDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase-config.js";

const productsCol = collection(db, "products");
const transactionsCol = collection(db, "transactions");

export function subscribeProducts(uid, onData, onError) {
  const q = query(
    productsCol,
    where("ownerId", "==", uid),
    orderBy("name", "asc")
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(items);
    },
    onError
  );
}

export function subscribeTransactions(uid, onData, onError, maxItems = 250) {
  const q = query(
    transactionsCol,
    where("ownerId", "==", uid),
    orderBy("occurredAt", "desc"),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(items);
    },
    onError
  );
}

export async function registerProduct(uid, data) {
  const initialStock = Number(data.initialStock) || 0;
  const costPrice = Number(data.costPrice) || 0;
  const sellingPrice = Number(data.sellingPrice) || 0;
  const lowStockThreshold = Number(data.lowStockThreshold) || 0;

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
  const productRef = doc(db, "products", productId);
  await updateDoc(productRef, {
    name: data.name.trim(),
    sku: (data.sku || "").trim(),
    category: (data.category || "").trim(),
    unit: (data.unit || "pcs").trim(),
    costPrice: Number(data.costPrice) || 0,
    sellingPrice: Number(data.sellingPrice) || 0,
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
