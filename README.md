# Stock Manager

A real-time inventory and store management web application built with **HTML, CSS, and vanilla JavaScript**, backed by **Firebase Authentication**, **Cloud Firestore**, **Firebase Storage**, and **Firebase Hosting**.

Every stock change, sale, supplier purchase, and store expense is recorded as an immutable transaction in an append-only ledger so your inventory levels and profit numbers stay auditable.

## Features

- **Store Overview (Home):**
  - Real-time KPI cards for **Sales**, **Expenses**, **Net Profit** (Revenue − COGS − Expenses), and **Low Stock Alerts**.
  - Custom timeframe selector (**24h**, **3D**, **7D**, **30D**, **1Y**) with inline smooth dual-curve comparison graphs (current vs. previous period) and `%` trend indicators.
  - Live **Low Stock Alerts** list with one-click restock, plus paginated **Recent Transactions**.
- **Products & Product Details:**
  - Compact modal to add/edit products with **Name**, **Serial / Barcode / SKU**, **Cost Price**, **Selling Price**, and **Initial Stock** (plus collapsible **More details** for Category, Unit `pcs`/`kg`/`L`, Low Stock Alert threshold, and optional Photo).
  - Automatic client-side image resizing/compression (`600px` main + `140px` thumbnail) uploaded to Firebase Storage, with SVG placeholders when skipped and automatic Storage cleanup on removal/deletion.
  - Tapping any product opens a **Product Details** view showing stock left, prices, alert level, quick actions, and its **last 5 movements**.
- **Dual-Entry Lookup & Optional Scanning:**
  - Type product names/SKUs manually, use a USB/Bluetooth barcode scanner, or tap **Scan** to use your camera via `html5-qrcode` (with a built-in manual code fallback).
- **Dedicated Action Modals & Immutable Ledger:**
  - Separate single-purpose modals for **Record Sale** (quantity, selling price, payment method: Cash / Mobile Money / Bank Transfer / Credit, optional customer), **Record Stock In**, and **Record Expense** (Rent, Electricity, Transport, Salaries, Other with mandatory reason).
  - Atomic Firestore `runTransaction` updates prevent negative stock on sales.
  - Full **Transactions Ledger** with type filters, search, and configurable pagination (`5`, `10`, `20`, `50`, `100` per page, defaulting to `10`).
- **Admin-Managed Authentication:**
  - Email/Password and Google Sign-In restricted to pre-registered Firebase Auth users, with friendly error handling and blurred modal backdrops.
- **Currency:** Formatted in **Rwandan Francs (`RWF`)**.

## Project Structure

```text
├── public/
│   ├── index.html             # App shell, views, and modals
│   ├── css/styles.css         # Responsive UI, mobile bottom nav, and animations
│   └── js/
│       ├── firebase-config.js # Firebase App, Auth, Firestore, and Storage init
│       ├── auth.js            # Email/Password & Google Sign-In helpers
│       ├── db.js              # Firestore real-time listeners & atomic transactions
│       ├── storage.js         # Browser image compression, upload, and cleanup
│       ├── scanner.js         # Optional html5-qrcode barcode/QR scanner
│       └── app.js             # UI state, rendering, pagination, and event handlers
├── firestore.rules            # Owner-scoped rules & immutable transaction ledger
├── firestore.indexes.json     # Composite indexes for products & transactions
├── storage.rules              # Owner-scoped image upload rules (< 2 MB, image/*)
├── firebase.json              # Firebase Hosting, Firestore, Storage & Auth config
├── server.js                  # Zero-dependency local Node static dev server
└── package.json               # npm scripts
```

## Firestore Data Model

- **`products/{productId}`**: `ownerId`, `name`, `sku`, `category`, `unit`, `costPrice`, `sellingPrice`, `currentStock`, `lowStockThreshold`, `imageUrl`, `thumbUrl`, `createdAt`, `updatedAt`.
- **`transactions/{txId}`** *(append-only)*: `ownerId`, `type` (`stock_in` | `sale` | `expense`), `productId`, `productName`, `quantity`, `unitPrice`, `costPriceAtSale`, `totalAmount`, `paymentMethod` (`cash` | `mobile_money` | `bank_transfer` | `credit`), `partyName`, `expenseCategory` (`rent` | `electricity` | `transport` | `salaries` | `other`), `note`, `occurredAt`, `createdAt`.

## Local Development

Prerequisites: **Node.js** (v18+ recommended) and a configured Firebase project (`stock-manager-obed250` in `.firebaserc`).

Start the local static dev server on `http://localhost:5000`:

```bash
npm run dev
```

Or run the Firebase Hosting emulator:

```bash
npm run firebase:dev
```

## Deploying to Firebase

Deploy Firestore rules/indexes, Storage rules, Auth config, and Hosting:

```bash
npx -y firebase-tools@latest deploy
```

> **Note:** Since user self-registration is disabled in the UI, create store user accounts in **Firebase Console → Authentication → Users** (and optionally disable **Enable create (sign-up)** under **Authentication → Settings → User actions**).
