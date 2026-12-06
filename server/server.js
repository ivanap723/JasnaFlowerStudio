// Web server: serves the website files and the /api endpoints. Start it with: npm start
const express = require("express");
const path = require("path");
const db = require("./db");
const { sendOrderEmail, sendOrderStatusEmail } = require("./email");
const { cleanText, validateContact } = require("./validation");

const { PORT, TIME_ZONE, MIN_PREPARATION_HOURS, MAX_ITEM_QUANTITY, MAX_ORDER_ITEMS, MAX_LENGTH } = require("./config");

const app = express();
app.use(express.json());   // lets routes read JSON sent by the browser as req.body

// Earliest allowed date as yyyy-mm-dd, in Serbian time (the 'sv-SE' format happens to be yyyy-mm-dd).
function earliestOrderDate() {
  const earliest = new Date(Date.now() + MIN_PREPARATION_HOURS * 60 * 60 * 1000);
  return earliest.toLocaleDateString("sv-SE", { timeZone: TIME_ZONE });
}

class OutOfStockError extends Error {}

// Checks the data sent by the order form. Returns { error } or { order } (cleaned data).
// Never trust the browser: anyone can send anything to this address.
function validateOrder(body) {
  // The cart: [{ product_id, quantity }]. The same product listed twice is added up.
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length < 1 || rawItems.length > MAX_ORDER_ITEMS) return { error: "Korpa je prazna." };
  const wanted = new Map();
  for (const raw of rawItems) {
    const productId = Number(raw?.product_id);
    const quantity = Number(raw?.quantity);
    if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity < 1) return { error: "Neispravna količina." };
    wanted.set(productId, (wanted.get(productId) || 0) + quantity);
  }
  const items = [];
  for (const [productId, quantity] of wanted) {
    if (quantity > MAX_ITEM_QUANTITY) return { error: `Najviše ${MAX_ITEM_QUANTITY} komada jednog proizvoda.` };
    const product = db.prepare("SELECT id, name, price, quantity FROM products WHERE id = ? AND visible = 1").get(productId);
    if (!product) return { error: "Neki proizvod iz korpe više nije dostupan." };
    if (product.quantity < quantity) return { error: `Proizvoda „${product.name}“ nema u traženoj količini.` };
    items.push({ product_id: product.id, name: product.name, price: product.price, quantity });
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
    // product: a short text for the order list and e-mail subjects, e.g. "2 × Venčić S, Ikebana M".
    order: { items, total: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
      product: items.map((item) => (item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name)).join(", "), buyer_name, buyer_email, buyer_phone, delivery, address, wanted_date },
  };
}

// POST /api/orders -> saves a new order with status 'pending'.
app.post("/api/orders", (req, res) => {
  const { error, order } = validateOrder(req.body ?? {});
  if (error) return res.status(400).json({ error });

  // Save the order and use up the stock as ONE unit of work (a transaction): either everything
  // happens or nothing does, so an order can never be saved without its stock being subtracted.
  const useStock = db.prepare(
    "UPDATE products SET quantity = quantity - ? WHERE id = ? AND visible = 1 AND quantity >= ?"
  );
  // The ? marks are filled in separately from the SQL text, so nothing a buyer types can change the query.
  const insertOrder = db.prepare(
    `INSERT INTO orders (product, colors, buyer_name, buyer_email, buyer_phone, delivery, address, wanted_date)
     VALUES (?, '', ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare("INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, ?, ?, ?)");

  let id;
  db.exec("BEGIN IMMEDIATE");   // take the write lock right away, so nobody else changes stock in between
  try {
    for (const item of order.items) {
      // changes === 0 means: product gone, hidden, or not enough left (checked again, right now).
      if (useStock.run(item.quantity, item.product_id, item.quantity).changes === 0) throw new OutOfStockError();
    }
    const result = insertOrder.run(order.product, order.buyer_name, order.buyer_email,
      order.buyer_phone, order.delivery, order.address, order.wanted_date);
    id = Number(result.lastInsertRowid);
    for (const item of order.items) insertItem.run(id, item.product_id, item.name, item.price, item.quantity);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");   // undo every subtraction made so far
    if (err instanceof OutOfStockError) {
      return res.status(409).json({ error: "Neki proizvod iz korpe je upravo rasprodat. Osvežite korpu." });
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
app.get("/api/order-rules", (req, res) => res.json({ minPreparationHours: MIN_PREPARATION_HOURS }));

// GET /api/products -> the product list for the products page (server/products.js).
app.use(require("./products").router);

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
