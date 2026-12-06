// Admin area: login check, order list + status changes, product editing (with stock and photos).
// Everything here is behind a username/password (HTTP Basic auth built into the browser).
const express = require("express");
const crypto = require("crypto");
const db = require("./db");
const { sendOrderStatusEmail } = require("./email");
const { validateProduct, deleteImageFile, saveImageFile } = require("./products");
const { WORKSHOPS, currentRound, takenPlaces, workshopStatus } = require("./workshops");

// Order status flow. Cancelled and completed are final.
//   pending (Poručeno) <-> ready (Spremna) -> completed (Dostavljena)
//   pending or ready     -> cancelled (Otkazana), which gives the stock back
const ALLOWED_STATUS_CHANGES = {
  pending: ["ready", "cancelled"],
  ready: ["pending", "completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const {
  STUDIO_NAME, EMAIL_LOG_DEFAULT_DAYS,
  ADMIN_LOGIN_MAX_FAILS, ADMIN_LOGIN_BLOCK_MINUTES,
} = require("./config");

// Wrong-password counter per IP address (kept in memory): { fails, blockedUntil }.
const loginFailures = new Map();

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest();
}

// Username is "admin"; the password is ADMIN_PASSWORD from .env. Without a password the admin stays locked.
function requireAdmin(req, res, next) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return res.status(503).send("Admin is locked: set ADMIN_PASSWORD in .env and restart the server.");

  const record = loginFailures.get(req.ip) || { fails: 0, blockedUntil: 0 };
  if (record.blockedUntil > Date.now()) {
    return res.status(429).send("Previše pogrešnih pokušaja. Pokušajte ponovo za nekoliko minuta.");
  }

  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  const [user, ...rest] = Buffer.from(encoded || "", "base64").toString().split(":");
  // Compare hashes in constant time, so response timing does not reveal the password.
  const ok = scheme === "Basic" && user === "admin" && crypto.timingSafeEqual(sha256(rest.join(":")), sha256(password));
  if (!ok) {
    // A request without any login is just the browser asking for the login box: it is not a wrong guess.
    if (req.headers.authorization) {
      record.fails += 1;
      if (record.fails >= ADMIN_LOGIN_MAX_FAILS) {
        record.fails = 0;
        record.blockedUntil = Date.now() + ADMIN_LOGIN_BLOCK_MINUTES * 60 * 1000;
      }
      loginFailures.set(req.ip, record);
    }
    res.set("WWW-Authenticate", 'Basic realm="' + STUDIO_NAME + ' admin"');
    return res.status(401).send("Login required");
  }
  loginFailures.delete(req.ip);
  next();
}

const router = express.Router();

// The admin pages and every /api/admin route need the login.
router.use(
  ["/pages/admin-orders.html", "/pages/admin-workshops.html", "/pages/admin-products.html", "/pages/admin-emails.html", "/pages/admin-workshop-emails.html", "/pages/admin-inquiry-emails.html", "/api/admin"],
  requireAdmin
);

// GET /api/admin/orders -> all orders, newest first, each with its items (the cart) and total.
router.get("/api/admin/orders", (req, res) => {
  const itemsOf = db.prepare("SELECT name, price, quantity FROM order_items WHERE order_id = ? ORDER BY id");
  res.json(db.prepare("SELECT * FROM orders ORDER BY id DESC").all().map((order) => {
    const items = itemsOf.all(order.id);
    return { ...order, items, total: items.reduce((sum, item) => sum + item.price * item.quantity, 0) };
  }));
});

// PUT /api/admin/orders/12/status  { "status": "ready" }
router.put("/api/admin/orders/:id/status", async (req, res) => {
  const id = Number(req.params.id);
  const newStatus = req.body?.status;

  let movedBack = false;
  db.exec("BEGIN IMMEDIATE");
  try {
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
    if (!order) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Porudžbina ne postoji." });
    }
    if (!(ALLOWED_STATUS_CHANGES[order.status] || []).includes(newStatus)) {
      db.exec("ROLLBACK");
      return res.status(400).json({ error: "Ova promena statusa nije dozvoljena." });
    }

    db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(newStatus, id);
    movedBack = order.status === "ready" && newStatus === "pending";   // a correction: the buyer is not told

    if (newStatus === "cancelled") {
      // Give back what the order used up (nothing happens for products that were deleted since, or for old color/base orders).
      const giveBack = db.prepare("UPDATE products SET quantity = quantity + ? WHERE id = ?");
      for (const item of db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(id)) {
        giveBack.run(item.quantity, item.product_id);
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  // Tell the buyer about the new status. The status is already saved; if the email fails we say so,
  // but the status stays changed. email is "sent", "mock" (pretend mode), "failed" or "none" (moved back, no email).
  let email;
  try {
    email = movedBack ? "none" : await sendOrderStatusEmail(db.prepare("SELECT * FROM orders WHERE id = ?").get(id), newStatus);
  } catch (err) {
    console.error(`Order #${id}: ${newStatus}-email not sent. ${err.message}`);
    email = "failed";
  }
  res.json({ id, status: newStatus, email });
});

// GET /api/admin/workshops -> every workshop with its places and its lane: active, full or finished.
router.get("/api/admin/workshops", (req, res) => {
  const countTries = db.prepare("SELECT COUNT(*) AS n FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status = 'full'");
  res.json(Object.entries(WORKSHOPS).map(([id, workshop]) => ({
    id,
    title: workshop.title,
    places: workshop.places,
    taken: takenPlaces(id),
    full_tries: countTries.get(id, currentRound(id)).n,   // people who tried to apply when no places were left (this round)
    status: workshopStatus(id),
  })));
});

// PUT /api/admin/workshops/napravi-ikebanu/status  { "status": "finished" }  or  { "status": "active" }
// finished: you mark the workshop as done (it takes no more signups).
// active: you reopen a finished one: a new round starts and the places count from 0 again.
router.put("/api/admin/workshops/:id/status", (req, res) => {
  const id = req.params.id;
  const newStatus = req.body?.status;
  if (!Object.hasOwn(WORKSHOPS, id)) return res.status(404).json({ error: "Radionica ne postoji." });

  const current = workshopStatus(id);
  const allowed = newStatus === "finished" ? current !== "finished" : newStatus === "active" && current === "finished";
  if (!allowed) return res.status(400).json({ error: "Ova promena statusa nije dozvoljena." });

  if (newStatus === "finished") {
    db.prepare(
      "INSERT INTO workshop_state (workshop_id, finished) VALUES (?, 1) ON CONFLICT(workshop_id) DO UPDATE SET finished = 1"
    ).run(id);
  } else {
    db.prepare("UPDATE workshop_state SET finished = 0, round = round + 1 WHERE workshop_id = ?").run(id);
  }
  res.json({ id, status: workshopStatus(id) });
});

// GET /api/admin/emails?days=30&scope=orders -> the email log, newest first. Nothing is ever deleted.
// days: how far back to look (default 30); "all" shows everything.
// scope: "orders" (order e-mails), "workshops" (workshop e-mails), "inquiries" (messages from the contact form);
// without it, all e-mails.
router.get("/api/admin/emails", (req, res) => {
  const days = req.query.days === "all" ? null : Math.max(parseInt(req.query.days, 10) || EMAIL_LOG_DEFAULT_DAYS, 1);
  const scopes = {
    orders: " AND workshop_id IS NULL AND kind != 'owner_contact_message'",
    workshops: " AND workshop_id IS NOT NULL",
    inquiries: " AND kind = 'owner_contact_message'",
  };
  const scope = scopes[req.query.scope] || "";
  const since = days ? "datetime('now', ?)" : "'0000-01-01'";   // "all": from the very beginning
  res.json(
    db.prepare(`SELECT * FROM emails WHERE created_at >= ${since}${scope} ORDER BY id DESC`).all(...(days ? [`-${days} days`] : []))
  );
});

// GET /api/admin/products -> all products, also hidden ones, with their quantity.
router.get("/api/admin/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, description, image, visible, quantity FROM products ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, visible: r.visible === 1 })));
});

// POST /api/admin/products  { name, price, description, quantity, visible } -> a new product
router.post("/api/admin/products", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("INSERT INTO products (name, price, description, quantity, visible) VALUES (?, ?, ?, ?, ?)")
    .run(product.name, product.price, product.description, product.quantity, product.visible);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// PUT /api/admin/products/3  { name, price, description, quantity, visible }
router.put("/api/admin/products/:id", (req, res) => {
  const { error, product } = validateProduct(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare("UPDATE products SET name = ?, price = ?, description = ?, quantity = ?, visible = ? WHERE id = ?")
    .run(product.name, product.price, product.description, product.quantity, product.visible, Number(req.params.id));
  if (result.changes === 0) return res.status(404).json({ error: "Proizvod ne postoji." });
  res.json({ id: Number(req.params.id) });
});

// DELETE /api/admin/products/3 -> removes the product and its photo (old orders keep the product name).
router.delete("/api/admin/products/:id", (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT image FROM products WHERE id = ?").get(id);
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  db.prepare("DELETE FROM products WHERE id = ?").run(id);
  deleteImageFile(product.image);
  res.json({ id });
});

// PUT /api/admin/products/3/image  (the body is the JPEG file itself) -> replaces the photo.
router.put("/api/admin/products/:id/image", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT image FROM products WHERE id = ?").get(id);
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  const fileName = saveImageFile(id, req.body);
  if (!fileName) return res.status(400).json({ error: "Slika mora biti JPEG." });
  db.prepare("UPDATE products SET image = ? WHERE id = ?").run(fileName, id);
  deleteImageFile(product.image);
  res.json({ id, image: fileName });
});

// DELETE /api/admin/products/3/image -> removes the photo only.
router.delete("/api/admin/products/:id/image", (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT image FROM products WHERE id = ?").get(id);
  if (!product) return res.status(404).json({ error: "Proizvod ne postoji." });
  db.prepare("UPDATE products SET image = NULL WHERE id = ?").run(id);
  deleteImageFile(product.image);
  res.json({ id });
});

module.exports = router;
