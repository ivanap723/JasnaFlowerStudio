// Web server: serves the website files and the /api endpoints. Start it with: npm start
const express = require("express");
const path = require("path");
const db = require("./db");
const { PRODUCTS } = require("./products");
const { sendOrderEmail, sendOrderStatusEmail } = require("./email");
const { cleanText, validateContact } = require("./validation");

const { PORT, TIME_ZONE, MAX_COLORS, MIN_PREPARATION_HOURS, UNITS_PER_ORDER, MAX_LENGTH } = require("./config");

const app = express();
app.use(express.json());   // lets routes read JSON sent by the browser as req.body

// Every product in the list (server/products.js) can be ordered.

// Earliest allowed date as yyyy-mm-dd, in Serbian time (the 'sv-SE' format happens to be yyyy-mm-dd).
function earliestOrderDate() {
  const earliest = new Date(Date.now() + MIN_PREPARATION_HOURS * 60 * 60 * 1000);
  return earliest.toLocaleDateString("sv-SE", { timeZone: TIME_ZONE });
}

// True if the option exists, you have not switched it off, and enough units are left.
function isInStock(category, value) {
  const row = db.prepare("SELECT available, quantity FROM options WHERE category = ? AND value = ?").get(category, value);
  return !!row && row.available === 1 && row.quantity >= UNITS_PER_ORDER;
}

class OutOfStockError extends Error {}

// Checks the data sent by the order form. Returns { error } or { order } (cleaned data).
// Never trust the browser: anyone can send anything to this address.
function validateOrder(body) {
  const product = PRODUCTS.find((p) => p.name === body.product);
  if (!product) return { error: "Nepoznat proizvod." };

  const colors = Array.isArray(body.colors) ? [...new Set(body.colors)] : [];
  if (colors.length < 1 || colors.length > MAX_COLORS) return { error: `Izaberite od 1 do ${MAX_COLORS} boje.` };
  if (!colors.every((c) => typeof c === "string" && isInStock("color", c))) {
    return { error: "Neka od izabranih boja nije dostupna." };
  }

  let base = null;
  if (product.needsBase) {
    if (typeof body.base !== "string" || !isInStock("base", body.base)) return { error: "Izabrana osnova nije dostupna." };
    base = body.base;
  }

  const buyer = validateContact(body.buyer_name, body.buyer_email, body.buyer_phone);
  if (buyer.error) return { error: buyer.error };
  const { name: buyer_name, email: buyer_email, phone: buyer_phone } = buyer;

  const delivery = body.delivery;
  if (delivery !== "preuzimanje" && delivery !== "dostava") return { error: "Izaberite preuzimanje ili dostavu." };
  const address = delivery === "dostava" ? cleanText(body.address, MAX_LENGTH.address) : null;
  if (delivery === "dostava" && !address) return { error: "Upišite adresu za dostavu." };

  const wanted_date = body.wanted_date;
  const isRealDate = /^\d{4}-\d{2}-\d{2}$/.test(wanted_date) && !Number.isNaN(Date.parse(wanted_date));
  if (!isRealDate) return { error: "Izaberite datum." };
  if (wanted_date < earliestOrderDate()) return { error: `Izaberite datum koji je najmanje ${MIN_PREPARATION_HOURS} sati od danas.` };

  return {
    order: { product: body.product, colors: colors.join(","), base, buyer_name, buyer_email, buyer_phone, delivery, address, wanted_date },
  };
}

// POST /api/orders -> saves a new order with status 'pending'.
app.post("/api/orders", (req, res) => {
  const { error, order } = validateOrder(req.body ?? {});
  if (error) return res.status(400).json({ error });

  // Save the order and use up the stock as ONE unit of work (a transaction): either everything
  // happens or nothing does, so an order can never be saved without its stock being subtracted.
  const used = order.colors.split(",").map((value) => ["color", value]);
  if (order.base) used.push(["base", order.base]);
  const useStock = db.prepare(
    "UPDATE options SET quantity = quantity - ? WHERE category = ? AND value = ? AND available = 1 AND quantity >= ?"
  );
  // The ? marks are filled in separately from the SQL text, so nothing a buyer types can change the query.
  const insertOrder = db.prepare(
    `INSERT INTO orders (product, colors, base, buyer_name, buyer_email, buyer_phone, delivery, address, wanted_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let id;
  db.exec("BEGIN IMMEDIATE");   // take the write lock right away, so nobody else changes stock in between
  try {
    for (const [category, value] of used) {
      // changes === 0 means: unknown option, switched off, or not enough left (checked again, right now).
      if (useStock.run(UNITS_PER_ORDER, category, value, UNITS_PER_ORDER).changes === 0) throw new OutOfStockError();
    }
    const result = insertOrder.run(order.product, order.colors, order.base, order.buyer_name, order.buyer_email,
      order.buyer_phone, order.delivery, order.address, order.wanted_date);
    id = Number(result.lastInsertRowid);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");   // undo every subtraction made so far
    if (err instanceof OutOfStockError) {
      return res.status(409).json({ error: "Neka od izabranih opcija je upravo rasprodata. Osvežite stranicu i izaberite ponovo." });
    }
    throw err;
  }

  // The order is already saved. The email is sent in the background; if it fails, we only log it,
  // so the buyer still gets their confirmation.
  sendOrderEmail(order, id).catch((err) => console.error(`Order #${id}: email not sent. ${err.message}`));
  // The buyer gets "we received your order" (only pretended until BUYER_EMAIL_FROM is set, see server/email.js).
  sendOrderStatusEmail({ ...order, id }, "pending").catch((err) => console.error(`Order #${id}: buyer email not sent. ${err.message}`));

  res.status(201).json({ id });
});

// GET /api/order-rules -> the limits the order forms show and check (same values the server enforces).
app.get("/api/order-rules", (req, res) => res.json({ maxColors: MAX_COLORS, minPreparationHours: MIN_PREPARATION_HOURS }));

// GET /api/products -> the product list for the products page.
app.get("/api/products", (req, res) => res.json(PRODUCTS));

// GET /api/options -> every color/base and whether it is in stock.
app.get("/api/options", (req, res) => {
  const rows = db.prepare("SELECT category, value, label, available, quantity FROM options ORDER BY id").all();
  // Buyers only learn "can I pick it?", never how many units you have.
  res.json(rows.map((r) => ({
    category: r.category, value: r.value, label: r.label,
    available: r.available === 1 && r.quantity >= UNITS_PER_ORDER,
  })));
});

// Workshop signups.
app.use(require("./workshops").router);

// Contact form messages (sent to you by e-mail).
app.use(require("./contact").router);

// Admin pages and routes (login required). Must come before the static files below.
app.use(require("./admin"));

// The website itself. ONLY these folders are public: never serve the whole project folder,
// because it also holds the database (server/data.db), the code and your settings.
for (const folder of ["pages", "css", "js", "images"]) {
  app.use(`/${folder}`, express.static(path.join(__dirname, "..", folder)));
}
// The home page lives in pages/, so the bare address forwards there.
app.get("/", (req, res) => res.redirect("/pages/index.html"));

app.listen(PORT, () => console.log(`Site and API running at http://localhost:${PORT}`));
