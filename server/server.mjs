// Servidor de Caja y Ventas: API JSON + archivos de la app.
// Sin dependencias externas: usa node:http y la base SQLite integrada en Node 22.13+.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || "data");
const STATIC_DIR = path.resolve(process.env.STATIC_DIR || "dist");
const IMG_DIR = path.join(DATA_DIR, "imagenes");
const SEED = (process.env.SEED_DEMO ?? "true") !== "false";

fs.mkdirSync(IMG_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, "caja.db");
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
    price REAL NOT NULL, cost REAL NOT NULL, stock INTEGER NOT NULL, min_stock INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY, at INTEGER NOT NULL, discount_pct REAL NOT NULL, total REAL NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('efectivo','transferencia','tarjeta','fiado')), customer TEXT
  );
  CREATE TABLE IF NOT EXISTS sale_lines (
    sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL, name TEXT NOT NULL, qty INTEGER NOT NULL, price REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY, at INTEGER NOT NULL, concept TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY, at INTEGER NOT NULL, customer TEXT NOT NULL, amount REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS stock_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, product_id TEXT NOT NULL,
    delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT
  );
  CREATE TABLE IF NOT EXISTS cash_sessions (
    id TEXT PRIMARY KEY, opened_at INTEGER NOT NULL, opening REAL NOT NULL,
    closed_at INTEGER, expected REAL, counted REAL, note TEXT
  );
  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT, notes TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT, notes TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_sales_at ON sales(at);
  CREATE INDEX IF NOT EXISTS idx_lines_sale ON sale_lines(sale_id);
`);

// Migraciones suaves para bases creadas con versiones anteriores
const hasCol = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((r) => r.name === c);
if (!hasCol("products", "barcode")) db.exec("ALTER TABLE products ADD COLUMN barcode TEXT");
if (!hasCol("products", "image_ver")) db.exec("ALTER TABLE products ADD COLUMN image_ver INTEGER NOT NULL DEFAULT 0");
if (!hasCol("sale_lines", "cost")) db.exec("ALTER TABLE sale_lines ADD COLUMN cost REAL");
if (!hasCol("sales", "number")) db.exec("ALTER TABLE sales ADD COLUMN number INTEGER");
if (!hasCol("expenses", "supplier")) db.exec("ALTER TABLE expenses ADD COLUMN supplier TEXT");
db.exec("CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)");

const uid = () => crypto.randomUUID();
const now = () => Date.now();

function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { db.exec("ROLLBACK"); throw e; }
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => { throw new HttpError(400, msg); };
const str = (v, field, max = 200) => { if (typeof v !== "string" || !v.trim()) bad(`Falta ${field}`); return v.trim().slice(0, max); };
const optStr = (v, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const numv = (v, field, { int = false, min = 0 } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || (int && !Number.isInteger(n))) bad(`Valor inválido en ${field}`);
  return n;
};

/* ---------- configuración ---------- */
const DEFAULT_SETTINGS = { businessName: "Mi negocio", ownerName: "", lowStockAlert: "true" };
function readSettings() {
  const s = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare("SELECT key, value FROM settings").all()) s[r.key] = r.value;
  return { businessName: s.businessName, ownerName: s.ownerName };
}
function saveSettings(b) {
  const up = db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  tx(() => {
    up.run("businessName", str(b.businessName, "nombre del negocio", 80));
    up.run("ownerName", optStr(b.ownerName, 80) ?? "");
  });
  return readSettings();
}

/* ---------- datos de ejemplo (solo si la base está vacía) ---------- */
function seed() {
  const count = db.prepare("SELECT COUNT(*) AS c FROM products").get().c;
  if (count > 0 || !SEED) return;
  const items = [
    ["Yerba Playadito 1 kg", "Almacén", 4800, 3600, 14, 6, "7790387013005"],
    ["Azúcar Ledesma 1 kg", "Almacén", 1500, 1050, 4, 8, "7792540250450"],
    ["Fideos Matarazzo 500 g", "Almacén", 1600, 1100, 22, 10, null],
    ["Aceite Natura 900 ml", "Almacén", 3200, 2400, 9, 5, null],
    ["Leche La Serenísima 1 L", "Lácteos", 1450, 1050, 18, 12, null],
    ["Queso cremoso x kg", "Lácteos", 9800, 7200, 3, 4, null],
    ["Coca-Cola 2,25 L", "Bebidas", 3500, 2500, 24, 12, "7790895000997"],
    ["Agua Villavicencio 2 L", "Bebidas", 1300, 850, 30, 10, null],
    ["Galletitas Oreo 118 g", "Golosinas", 1250, 850, 2, 6, null],
    ["Alfajor Havanna", "Golosinas", 1900, 1300, 16, 8, null],
    ["Lavandina Ayudín 1 L", "Limpieza", 1100, 700, 11, 5, null],
    ["Detergente Magistral 500 ml", "Limpieza", 2600, 1850, 0, 4, null],
  ];
  const ins = db.prepare("INSERT INTO products (id,name,category,price,cost,stock,min_stock,barcode,created_at) VALUES (?,?,?,?,?,?,?,?,?)");
  tx(() => { for (const it of items) ins.run(uid(), ...it, now()); });
  console.log("Base nueva: se cargaron productos de ejemplo (SEED_DEMO=false para desactivarlo).");
}
seed();

/* ---------- lecturas ---------- */
const mapProduct = (r) => ({
  id: r.id, name: r.name, category: r.category, price: r.price, cost: r.cost, stock: r.stock,
  minStock: r.min_stock, barcode: r.barcode ?? "", imageVer: r.image_ver ?? 0,
});

function readAll(sinceDays = 400) {
  const from = now() - sinceDays * 86400000;
  const products = db.prepare("SELECT * FROM products WHERE active = 1 ORDER BY category, name").all().map(mapProduct);
  const lines = db.prepare("SELECT l.* FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.at >= ? OR s.method = 'fiado'").all(from);
  const bySale = new Map();
  for (const l of lines) {
    if (!bySale.has(l.sale_id)) bySale.set(l.sale_id, []);
    bySale.get(l.sale_id).push({ productId: l.product_id || null, name: l.name, qty: l.qty, price: l.price, cost: l.cost ?? 0 });
  }
  const sales = db.prepare("SELECT * FROM sales WHERE at >= ? OR method = 'fiado' ORDER BY at").all(from).map((s) => ({
    id: s.id, number: s.number ?? 0, at: s.at, discountPct: s.discount_pct, total: s.total, method: s.method,
    customer: s.customer ?? undefined, lines: bySale.get(s.id) ?? [],
  }));
  const expenses = db.prepare("SELECT * FROM expenses WHERE at >= ? ORDER BY at").all(from)
    .map((e) => ({ id: e.id, at: e.at, concept: e.concept, category: e.category, amount: e.amount, supplier: e.supplier ?? undefined }));
  const payments = db.prepare("SELECT * FROM payments ORDER BY at").all();
  const cashSessions = db.prepare("SELECT * FROM cash_sessions ORDER BY opened_at DESC LIMIT 60").all().map((c) => ({
    id: c.id, openedAt: c.opened_at, opening: c.opening, closedAt: c.closed_at ?? undefined,
    expected: c.expected ?? undefined, counted: c.counted ?? undefined, note: c.note ?? undefined,
  }));
  const customers = db.prepare("SELECT * FROM customers ORDER BY name").all()
    .map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? "", notes: c.notes ?? "" }));
  const suppliers = db.prepare("SELECT * FROM suppliers ORDER BY name").all()
    .map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? "", notes: c.notes ?? "" }));
  return { settings: readSettings(), products, sales, expenses, payments, cashSessions, customers, suppliers };
}

/* ---------- productos ---------- */
function productFields(b) {
  return {
    name: str(b.name, "nombre"), category: str(b.category, "categoría", 60),
    price: numv(b.price, "precio"), cost: numv(b.cost ?? 0, "costo"),
    stock: numv(b.stock, "stock", { int: true }), minStock: numv(b.minStock ?? 0, "stock mínimo", { int: true }),
    barcode: optStr(b.barcode, 64),
  };
}
function checkBarcode(code, exceptId = "") {
  if (!code) return;
  const dup = db.prepare("SELECT name FROM products WHERE barcode = ? AND active = 1 AND id <> ?").get(code, exceptId);
  if (dup) throw new HttpError(409, `El código ${code} ya lo usa ${dup.name}`);
}
function createProduct(b) {
  const p = productFields(b); const id = uid();
  checkBarcode(p.barcode);
  db.prepare("INSERT INTO products (id,name,category,price,cost,stock,min_stock,barcode,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, p.name, p.category, p.price, p.cost, p.stock, p.minStock, p.barcode, now());
  return { id };
}
function updateProduct(id, b) {
  const p = productFields(b);
  return tx(() => {
    const cur = db.prepare("SELECT stock FROM products WHERE id = ? AND active = 1").get(id);
    if (!cur) throw new HttpError(404, "Producto no encontrado");
    checkBarcode(p.barcode, id);
    db.prepare("UPDATE products SET name=?,category=?,price=?,cost=?,stock=?,min_stock=?,barcode=? WHERE id=?")
      .run(p.name, p.category, p.price, p.cost, p.stock, p.minStock, p.barcode, id);
    if (p.stock !== cur.stock) db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason) VALUES (?,?,?,?)").run(now(), id, p.stock - cur.stock, "ajuste");
    return { id };
  });
}
function deleteProduct(id) {
  const r = db.prepare("UPDATE products SET active = 0, barcode = NULL WHERE id = ? AND active = 1").run(id);
  if (!r.changes) throw new HttpError(404, "Producto no encontrado");
}
function stockEntry(id, b) {
  const qty = numv(b.qty, "cantidad", { int: true, min: 1 });
  const cost = b.cost === undefined || b.cost === "" || b.cost === null ? null : numv(b.cost, "costo");
  return tx(() => {
    const r = db.prepare("UPDATE products SET stock = stock + ?, cost = COALESCE(?, cost) WHERE id = ? AND active = 1").run(qty, cost, id);
    if (!r.changes) throw new HttpError(404, "Producto no encontrado");
    db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason) VALUES (?,?,?,?)").run(now(), id, qty, "entrada");
  });
}
const imgPath = (id) => path.join(IMG_DIR, `${id}.jpg`);
function setImage(id, b) {
  const m = typeof b.data === "string" && b.data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) bad("Imagen inválida");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 1.5e6) bad("La imagen es demasiado grande");
  const p = db.prepare("SELECT image_ver FROM products WHERE id = ? AND active = 1").get(id);
  if (!p) throw new HttpError(404, "Producto no encontrado");
  fs.writeFileSync(imgPath(id), buf);
  db.prepare("UPDATE products SET image_ver = ? WHERE id = ?").run((p.image_ver || 0) + 1, id);
}
function removeImage(id) {
  fs.rmSync(imgPath(id), { force: true });
  db.prepare("UPDATE products SET image_ver = 0 WHERE id = ?").run(id);
}

/* ---------- ventas ---------- */
const METHODS = new Set(["efectivo", "transferencia", "tarjeta", "fiado"]);

function ensureCustomer(name) {
  db.prepare("INSERT INTO customers (id,name,created_at) VALUES (?,?,?) ON CONFLICT(name) DO NOTHING").run(uid(), name, now());
}

function createSale(b) {
  if (!Array.isArray(b.lines) || !b.lines.length) bad("La venta no tiene productos");
  if (b.lines.length > 300) bad("Demasiados renglones");
  const method = b.method; if (!METHODS.has(method)) bad("Forma de pago inválida");
  const customer = method === "fiado" ? str(b.customer, "cliente", 80) : optStr(b.customer, 80);
  const pct = Math.min(numv(b.discountPct ?? 0, "descuento"), 100);
  return tx(() => {
    const getP = db.prepare("SELECT * FROM products WHERE id = ? AND active = 1");
    const need = new Map();
    const lines = b.lines.map((l) => {
      const qty = numv(l.qty, "cantidad", { int: true, min: 1 });
      if (!l.productId) {
        // Venta libre: sin producto del inventario
        return { productId: "", name: str(l.name, "descripción"), qty, price: numv(l.price, "monto", { min: 0.01 }), cost: 0 };
      }
      const p = getP.get(String(l.productId));
      if (!p) throw new HttpError(409, "Un producto de la canasta ya no existe");
      need.set(p.id, (need.get(p.id) ?? 0) + qty);
      if (p.stock < need.get(p.id)) throw new HttpError(409, `Stock insuficiente de ${p.name} (quedan ${p.stock})`);
      return { productId: p.id, name: p.name, qty, price: p.price, cost: p.cost };
    });
    const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
    const total = Math.round(subtotal * (1 - pct / 100));
    const id = uid(); const at = now();
    const number = (db.prepare("SELECT COALESCE(MAX(number),0) AS n FROM sales").get().n || 0) + 1;
    db.prepare("INSERT INTO sales (id,number,at,discount_pct,total,method,customer) VALUES (?,?,?,?,?,?,?)").run(id, number, at, pct, total, method, customer);
    if (customer) ensureCustomer(customer);
    const insL = db.prepare("INSERT INTO sale_lines (sale_id,product_id,name,qty,price,cost) VALUES (?,?,?,?,?,?)");
    const dec = db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?");
    const mv = db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason,ref) VALUES (?,?,?,?,?)");
    for (const l of lines) {
      insL.run(id, l.productId, l.name, l.qty, l.price, l.cost);
      if (l.productId) { dec.run(l.qty, l.productId); mv.run(at, l.productId, -l.qty, "venta", id); }
    }
    return { id, number, total };
  });
}

function deleteSale(id) {
  tx(() => {
    const lines = db.prepare("SELECT * FROM sale_lines WHERE sale_id = ?").all(id);
    const r = db.prepare("DELETE FROM sales WHERE id = ?").run(id);
    if (!r.changes) throw new HttpError(404, "Venta no encontrada");
    const inc = db.prepare("UPDATE products SET stock = stock + ? WHERE id = ?");
    const mv = db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason,ref) VALUES (?,?,?,?,?)");
    for (const l of lines) if (l.product_id) { inc.run(l.qty, l.product_id); mv.run(now(), l.product_id, l.qty, "anulación", id); }
  });
}

/* ---------- gastos, cobros, caja ---------- */
function createExpense(b) {
  const id = uid();
  db.prepare("INSERT INTO expenses (id,at,concept,category,amount,supplier) VALUES (?,?,?,?,?,?)")
    .run(id, now(), str(b.concept, "concepto"), str(b.category, "categoría", 60), numv(b.amount, "monto", { min: 0.01 }), optStr(b.supplier, 80));
  return { id };
}

function customerBalance(customer) {
  const owed = db.prepare("SELECT COALESCE(SUM(total),0) AS t FROM sales WHERE method='fiado' AND customer = ? COLLATE NOCASE").get(customer).t;
  const paid = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM payments WHERE customer = ? COLLATE NOCASE").get(customer).t;
  return owed - paid;
}
function createPayment(b) {
  const customer = str(b.customer, "cliente", 80); const amount = numv(b.amount, "monto", { min: 0.01 });
  return tx(() => {
    const bal = customerBalance(customer);
    if (amount > bal + 0.001) throw new HttpError(409, `El saldo de ${customer} es $${Math.max(bal, 0)}`);
    const id = uid();
    db.prepare("INSERT INTO payments (id,at,customer,amount) VALUES (?,?,?,?)").run(id, now(), customer, amount);
    return { id };
  });
}

const openSession = () => db.prepare("SELECT * FROM cash_sessions WHERE closed_at IS NULL ORDER BY opened_at DESC LIMIT 1").get();
function expectedCash(s, until = now()) {
  const sales = db.prepare("SELECT COALESCE(SUM(total),0) AS t FROM sales WHERE method='efectivo' AND at >= ? AND at <= ?").get(s.opened_at, until).t;
  const pays = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM payments WHERE at >= ? AND at <= ?").get(s.opened_at, until).t;
  const exp = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE at >= ? AND at <= ?").get(s.opened_at, until).t;
  return s.opening + sales + pays - exp;
}
function openCash(b) {
  const opening = numv(b.opening ?? 0, "monto inicial");
  return tx(() => {
    if (openSession()) throw new HttpError(409, "La caja ya está abierta");
    const id = uid();
    db.prepare("INSERT INTO cash_sessions (id,opened_at,opening) VALUES (?,?,?)").run(id, now(), opening);
    return { id };
  });
}
function closeCash(b) {
  const counted = numv(b.counted, "efectivo contado");
  return tx(() => {
    const s = openSession();
    if (!s) throw new HttpError(409, "La caja no está abierta");
    const at = now(); const expected = expectedCash(s, at);
    db.prepare("UPDATE cash_sessions SET closed_at=?, expected=?, counted=?, note=? WHERE id=?").run(at, expected, counted, optStr(b.note), s.id);
    return { expected, counted, diff: counted - expected };
  });
}

/* ---------- clientes y proveedores ---------- */
function contactFields(b) { return { name: str(b.name, "nombre", 80), phone: optStr(b.phone, 40), notes: optStr(b.notes) }; }
function createCustomer(b) {
  const c = contactFields(b); const id = uid();
  if (db.prepare("SELECT 1 FROM customers WHERE name = ? COLLATE NOCASE").get(c.name)) throw new HttpError(409, `Ya existe el cliente ${c.name}`);
  db.prepare("INSERT INTO customers (id,name,phone,notes,created_at) VALUES (?,?,?,?,?)").run(id, c.name, c.phone, c.notes, now());
  return { id };
}
function updateCustomer(id, b) {
  const c = contactFields(b);
  return tx(() => {
    const cur = db.prepare("SELECT name FROM customers WHERE id = ?").get(id);
    if (!cur) throw new HttpError(404, "Cliente no encontrado");
    if (db.prepare("SELECT 1 FROM customers WHERE name = ? COLLATE NOCASE AND id <> ?").get(c.name, id)) throw new HttpError(409, `Ya existe el cliente ${c.name}`);
    db.prepare("UPDATE customers SET name=?, phone=?, notes=? WHERE id=?").run(c.name, c.phone, c.notes, id);
    if (cur.name !== c.name) {
      db.prepare("UPDATE sales SET customer = ? WHERE customer = ? COLLATE NOCASE").run(c.name, cur.name);
      db.prepare("UPDATE payments SET customer = ? WHERE customer = ? COLLATE NOCASE").run(c.name, cur.name);
    }
    return { id };
  });
}
function deleteCustomer(id) {
  const cur = db.prepare("SELECT name FROM customers WHERE id = ?").get(id);
  if (!cur) throw new HttpError(404, "Cliente no encontrado");
  if (customerBalance(cur.name) > 0.001) throw new HttpError(409, `${cur.name} tiene saldo pendiente`);
  db.prepare("DELETE FROM customers WHERE id = ?").run(id);
}
function createSupplier(b) {
  const c = contactFields(b); const id = uid();
  db.prepare("INSERT INTO suppliers (id,name,phone,notes,created_at) VALUES (?,?,?,?,?)").run(id, c.name, c.phone, c.notes, now());
  return { id };
}
function updateSupplier(id, b) {
  const c = contactFields(b);
  const r = db.prepare("UPDATE suppliers SET name=?, phone=?, notes=? WHERE id=?").run(c.name, c.phone, c.notes, id);
  if (!r.changes) throw new HttpError(404, "Proveedor no encontrado");
  return { id };
}

function deleteRow(table, id) {
  const r = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
  if (!r.changes) throw new HttpError(404, "Registro no encontrado");
}

/* ---------- HTTP ---------- */
const routes = [
  ["GET", /^\/api\/health$/, () => ({ ok: true })],
  ["GET", /^\/api\/data$/, () => readAll()],
  ["PUT", /^\/api\/settings$/, (_, b) => saveSettings(b)],
  ["POST", /^\/api\/products$/, (_, b) => createProduct(b)],
  ["PUT", /^\/api\/products\/([\w-]+)$/, (m, b) => updateProduct(m[1], b)],
  ["DELETE", /^\/api\/products\/([\w-]+)$/, (m) => deleteProduct(m[1])],
  ["POST", /^\/api\/products\/([\w-]+)\/entry$/, (m, b) => stockEntry(m[1], b)],
  ["PUT", /^\/api\/products\/([\w-]+)\/image$/, (m, b) => setImage(m[1], b)],
  ["DELETE", /^\/api\/products\/([\w-]+)\/image$/, (m) => removeImage(m[1])],
  ["POST", /^\/api\/sales$/, (_, b) => createSale(b)],
  ["DELETE", /^\/api\/sales\/([\w-]+)$/, (m) => deleteSale(m[1])],
  ["POST", /^\/api\/expenses$/, (_, b) => createExpense(b)],
  ["DELETE", /^\/api\/expenses\/([\w-]+)$/, (m) => deleteRow("expenses", m[1])],
  ["POST", /^\/api\/payments$/, (_, b) => createPayment(b)],
  ["DELETE", /^\/api\/payments\/([\w-]+)$/, (m) => deleteRow("payments", m[1])],
  ["POST", /^\/api\/cash\/open$/, (_, b) => openCash(b)],
  ["POST", /^\/api\/cash\/close$/, (_, b) => closeCash(b)],
  ["POST", /^\/api\/customers$/, (_, b) => createCustomer(b)],
  ["PUT", /^\/api\/customers\/([\w-]+)$/, (m, b) => updateCustomer(m[1], b)],
  ["DELETE", /^\/api\/customers\/([\w-]+)$/, (m) => deleteCustomer(m[1])],
  ["POST", /^\/api\/suppliers$/, (_, b) => createSupplier(b)],
  ["PUT", /^\/api\/suppliers\/([\w-]+)$/, (m, b) => updateSupplier(m[1], b)],
  ["DELETE", /^\/api\/suppliers\/([\w-]+)$/, (m) => deleteRow("suppliers", m[1])],
];

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json" };

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, "Solicitud demasiado grande")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(new HttpError(400, "JSON inválido")); } });
    req.on("error", reject);
  });
}

function serveFile(res, file, cache) {
  const ext = path.extname(file);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": cache });
  fs.createReadStream(file).pipe(res);
}

function serveStatic(req, res) {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = path.normalize(path.join(STATIC_DIR, url));
  if (!file.startsWith(STATIC_DIR)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(STATIC_DIR, "index.html");
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end("No encontrado"); }
  serveFile(res, file, path.extname(file) === ".html" ? "no-cache" : "public, max-age=2592000, immutable");
}

function serveBackup(res) {
  const tmp = path.join(DATA_DIR, `respaldo-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  const name = `caja-respaldo-${new Date().toISOString().slice(0, 10)}.db`;
  res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"` });
  const s = fs.createReadStream(tmp);
  s.pipe(res);
  s.on("close", () => fs.rmSync(tmp, { force: true }));
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://x").pathname;
  if (!pathname.startsWith("/api/")) return serveStatic(req, res);
  const img = pathname.match(/^\/api\/products\/([\w-]+)\/image$/);
  if (img && req.method === "GET") {
    const f = imgPath(img[1]);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    return serveFile(res, f, "public, max-age=31536000, immutable");
  }
  if (pathname === "/api/backup" && req.method === "GET") {
    try { return serveBackup(res); } catch (e) { console.error(e); return send(res, 500, { error: "No se pudo generar la copia" }); }
  }
  const route = routes.find(([m, re]) => m === req.method && re.test(pathname));
  if (!route) return send(res, 404, { error: "Ruta no encontrada" });
  try {
    const body = req.method === "GET" || req.method === "DELETE" ? {} : await readBody(req, img ? 3e6 : 1e6);
    const result = route[2](pathname.match(route[1]), body ?? {});
    send(res, req.method === "POST" ? 201 : 200, result ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) send(res, e.status, { error: e.message });
    else { console.error(e); send(res, 500, { error: "Error interno del servidor" }); }
  }
});

server.listen(PORT, () => console.log(`Caja y Ventas escuchando en el puerto ${PORT} · datos en ${DATA_DIR}`));
const close = () => { server.close(); db.close(); process.exit(0); };
process.on("SIGTERM", close); process.on("SIGINT", close);
