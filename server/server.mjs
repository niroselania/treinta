// Servidor de Caja y Ventas: API JSON + archivos de la app.
// Sin dependencias externas: usa node:http y la base SQLite integrada en Node 24.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.resolve("data");
const STATIC_DIR = process.env.STATIC_DIR || path.resolve("dist");
const SEED = (process.env.SEED_DEMO ?? "true") !== "false";

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "caja.db"));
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
  CREATE INDEX IF NOT EXISTS idx_sales_at ON sales(at);
  CREATE INDEX IF NOT EXISTS idx_lines_sale ON sale_lines(sale_id);
`);

const uid = () => crypto.randomUUID();
const now = () => Date.now();

function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { db.exec("ROLLBACK"); throw e; }
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => { throw new HttpError(400, msg); };
const str = (v, field) => { if (typeof v !== "string" || !v.trim()) bad(`Falta ${field}`); return v.trim().slice(0, 200); };
const numv = (v, field, { int = false, min = 0 } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || (int && !Number.isInteger(n))) bad(`Valor inválido en ${field}`);
  return n;
};

/* ---------- datos de ejemplo (solo si la base está vacía) ---------- */
function seed() {
  const count = db.prepare("SELECT COUNT(*) AS c FROM products").get().c;
  if (count > 0 || !SEED) return;
  const items = [
    ["Yerba Playadito 1 kg", "Almacén", 4800, 3600, 14, 6],
    ["Azúcar Ledesma 1 kg", "Almacén", 1500, 1050, 4, 8],
    ["Fideos Matarazzo 500 g", "Almacén", 1600, 1100, 22, 10],
    ["Aceite Natura 900 ml", "Almacén", 3200, 2400, 9, 5],
    ["Leche La Serenísima 1 L", "Lácteos", 1450, 1050, 18, 12],
    ["Queso cremoso x kg", "Lácteos", 9800, 7200, 3, 4],
    ["Coca-Cola 2,25 L", "Bebidas", 3500, 2500, 24, 12],
    ["Agua Villavicencio 2 L", "Bebidas", 1300, 850, 30, 10],
    ["Galletitas Oreo 118 g", "Golosinas", 1250, 850, 2, 6],
    ["Alfajor Havanna", "Golosinas", 1900, 1300, 16, 8],
    ["Lavandina Ayudín 1 L", "Limpieza", 1100, 700, 11, 5],
    ["Detergente Magistral 500 ml", "Limpieza", 2600, 1850, 7, 4],
  ];
  const ins = db.prepare("INSERT INTO products (id,name,category,price,cost,stock,min_stock,created_at) VALUES (?,?,?,?,?,?,?,?)");
  tx(() => { for (const it of items) ins.run(uid(), ...it, now()); });
  console.log("Base nueva: se cargaron productos de ejemplo (SEED_DEMO=false para desactivarlo).");
}
seed();

/* ---------- lecturas ---------- */
const mapProduct = (r) => ({ id: r.id, name: r.name, category: r.category, price: r.price, cost: r.cost, stock: r.stock, minStock: r.min_stock });

function readAll(sinceDays = 90) {
  const from = now() - sinceDays * 86400000;
  const products = db.prepare("SELECT * FROM products WHERE active = 1 ORDER BY category, name").all().map(mapProduct);
  const lines = db.prepare("SELECT l.* FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.at >= ? OR s.method = 'fiado'").all(from);
  const bySale = new Map();
  for (const l of lines) {
    if (!bySale.has(l.sale_id)) bySale.set(l.sale_id, []);
    bySale.get(l.sale_id).push({ productId: l.product_id, name: l.name, qty: l.qty, price: l.price });
  }
  const sales = db.prepare("SELECT * FROM sales WHERE at >= ? OR method = 'fiado' ORDER BY at").all(from).map((s) => ({
    id: s.id, at: s.at, discountPct: s.discount_pct, total: s.total, method: s.method,
    customer: s.customer ?? undefined, lines: bySale.get(s.id) ?? [],
  }));
  const expenses = db.prepare("SELECT * FROM expenses WHERE at >= ? ORDER BY at").all(from);
  const payments = db.prepare("SELECT * FROM payments ORDER BY at").all();
  return { products, sales, expenses, payments };
}

/* ---------- escrituras ---------- */
function productFields(b) {
  return {
    name: str(b.name, "nombre"), category: str(b.category, "categoría"),
    price: numv(b.price, "precio"), cost: numv(b.cost, "costo"),
    stock: numv(b.stock, "stock", { int: true }), minStock: numv(b.minStock, "stock mínimo", { int: true }),
  };
}

function createProduct(b) {
  const p = productFields(b); const id = uid();
  db.prepare("INSERT INTO products (id,name,category,price,cost,stock,min_stock,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, p.name, p.category, p.price, p.cost, p.stock, p.minStock, now());
  return { id, ...p };
}

function updateProduct(id, b) {
  const p = productFields(b);
  return tx(() => {
    const cur = db.prepare("SELECT stock FROM products WHERE id = ? AND active = 1").get(id);
    if (!cur) throw new HttpError(404, "Producto no encontrado");
    db.prepare("UPDATE products SET name=?,category=?,price=?,cost=?,stock=?,min_stock=? WHERE id=?")
      .run(p.name, p.category, p.price, p.cost, p.stock, p.minStock, id);
    if (p.stock !== cur.stock) db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason) VALUES (?,?,?,?)").run(now(), id, p.stock - cur.stock, "ajuste");
    return { id, ...p };
  });
}

function deleteProduct(id) {
  const r = db.prepare("UPDATE products SET active = 0 WHERE id = ? AND active = 1").run(id);
  if (!r.changes) throw new HttpError(404, "Producto no encontrado");
}

function stockEntry(id, b) {
  const qty = numv(b.qty, "cantidad", { int: true, min: 1 });
  return tx(() => {
    const r = db.prepare("UPDATE products SET stock = stock + ? WHERE id = ? AND active = 1").run(qty, id);
    if (!r.changes) throw new HttpError(404, "Producto no encontrado");
    db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason) VALUES (?,?,?,?)").run(now(), id, qty, "entrada");
  });
}

const METHODS = new Set(["efectivo", "transferencia", "tarjeta", "fiado"]);

function createSale(b) {
  if (!Array.isArray(b.lines) || !b.lines.length) bad("La venta no tiene productos");
  const method = b.method; if (!METHODS.has(method)) bad("Forma de pago inválida");
  const customer = method === "fiado" ? str(b.customer, "cliente") : null;
  const pct = Math.min(numv(b.discountPct ?? 0, "descuento"), 100);
  return tx(() => {
    const getP = db.prepare("SELECT * FROM products WHERE id = ? AND active = 1");
    const lines = b.lines.map((l) => {
      const qty = numv(l.qty, "cantidad", { int: true, min: 1 });
      const p = getP.get(String(l.productId));
      if (!p) throw new HttpError(409, "Un producto del ticket ya no existe");
      if (p.stock < qty) throw new HttpError(409, `Stock insuficiente de ${p.name} (quedan ${p.stock})`);
      return { p, qty };
    });
    const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price, 0);
    const total = Math.round(subtotal * (1 - pct / 100));
    const id = uid(); const at = now();
    db.prepare("INSERT INTO sales (id,at,discount_pct,total,method,customer) VALUES (?,?,?,?,?,?)").run(id, at, pct, total, method, customer);
    const insL = db.prepare("INSERT INTO sale_lines (sale_id,product_id,name,qty,price) VALUES (?,?,?,?,?)");
    const dec = db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?");
    const mv = db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason,ref) VALUES (?,?,?,?,?)");
    for (const { p, qty } of lines) { insL.run(id, p.id, p.name, qty, p.price); dec.run(qty, p.id); mv.run(at, p.id, -qty, "venta", id); }
    return { id, total };
  });
}

function deleteSale(id) {
  tx(() => {
    const lines = db.prepare("SELECT * FROM sale_lines WHERE sale_id = ?").all(id);
    const r = db.prepare("DELETE FROM sales WHERE id = ?").run(id);
    if (!r.changes) throw new HttpError(404, "Venta no encontrada");
    const inc = db.prepare("UPDATE products SET stock = stock + ? WHERE id = ?");
    const mv = db.prepare("INSERT INTO stock_moves (at,product_id,delta,reason,ref) VALUES (?,?,?,?,?)");
    for (const l of lines) { inc.run(l.qty, l.product_id); mv.run(now(), l.product_id, l.qty, "anulación", id); }
  });
}

function createExpense(b) {
  const id = uid();
  db.prepare("INSERT INTO expenses (id,at,concept,category,amount) VALUES (?,?,?,?,?)")
    .run(id, now(), str(b.concept, "concepto"), str(b.category, "categoría"), numv(b.amount, "monto", { min: 0.01 }));
  return { id };
}

function createPayment(b) {
  const customer = str(b.customer, "cliente"); const amount = numv(b.amount, "monto", { min: 0.01 });
  return tx(() => {
    const owed = db.prepare("SELECT COALESCE(SUM(total),0) AS t FROM sales WHERE method='fiado' AND customer = ?").get(customer).t;
    const paid = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM payments WHERE customer = ?").get(customer).t;
    if (amount > owed - paid + 0.001) throw new HttpError(409, `El saldo de ${customer} es ${owed - paid}`);
    const id = uid();
    db.prepare("INSERT INTO payments (id,at,customer,amount) VALUES (?,?,?,?)").run(id, now(), customer, amount);
    return { id };
  });
}

function deleteRow(table, id) {
  const r = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
  if (!r.changes) throw new HttpError(404, "Registro no encontrado");
}

/* ---------- HTTP ---------- */
const routes = [
  ["GET", /^\/api\/health$/, () => ({ ok: true })],
  ["GET", /^\/api\/data$/, () => readAll()],
  ["POST", /^\/api\/products$/, (_, b) => createProduct(b)],
  ["PUT", /^\/api\/products\/([\w-]+)$/, (m, b) => updateProduct(m[1], b)],
  ["DELETE", /^\/api\/products\/([\w-]+)$/, (m) => deleteProduct(m[1])],
  ["POST", /^\/api\/products\/([\w-]+)\/entry$/, (m, b) => stockEntry(m[1], b)],
  ["POST", /^\/api\/sales$/, (_, b) => createSale(b)],
  ["DELETE", /^\/api\/sales\/([\w-]+)$/, (m) => deleteSale(m[1])],
  ["POST", /^\/api\/expenses$/, (_, b) => createExpense(b)],
  ["DELETE", /^\/api\/expenses\/([\w-]+)$/, (m) => deleteRow("expenses", m[1])],
  ["POST", /^\/api\/payments$/, (_, b) => createPayment(b)],
  ["DELETE", /^\/api\/payments\/([\w-]+)$/, (m) => deleteRow("payments", m[1])],
];

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };

function send(res, status, body) {
  const data = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > 1e6) { reject(new HttpError(413, "Solicitud demasiado grande")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(new HttpError(400, "JSON inválido")); } });
    req.on("error", reject);
  });
}

function serveStatic(req, res) {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = path.normalize(path.join(STATIC_DIR, url));
  if (!file.startsWith(STATIC_DIR)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(STATIC_DIR, "index.html");
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end("No encontrado"); }
  const ext = path.extname(file);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=2592000, immutable",
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://x").pathname;
  if (!pathname.startsWith("/api/")) return serveStatic(req, res);
  const route = routes.find(([m, re]) => m === req.method && re.test(pathname));
  if (!route) return send(res, 404, { error: "Ruta no encontrada" });
  try {
    const body = req.method === "GET" || req.method === "DELETE" ? {} : await readBody(req);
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
