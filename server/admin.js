// Admin area: login check, order list + status changes, stock editing.
// Everything here is behind a username/password (HTTP Basic auth built into the browser).
const express = require("express");
const crypto = require("crypto");
const db = require("./db");
const { sendOrderStatusEmail } = require("./email");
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
  STUDIO_NAME, UNITS_PER_ORDER, MAX_STOCK_QUANTITY, EMAIL_LOG_DEFAULT_DAYS,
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
  ["/pages/admin-orders.html", "/pages/admin-workshops.html", "/pages/admin-stock.html", "/pages/admin-emails.html", "/pages/admin-workshop-emails.html", "/pages/admin-inquiry-emails.html", "/api/admin"],
  requireAdmin
);

// GET /api/admin/orders -> all orders, newest first.
router.get("/api/admin/orders", (req, res) => {
  res.json(db.prepare("SELECT * FROM orders ORDER BY id DESC").all());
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
      // Give back what the order used up. Same list of colors and base as when it was placed.
      const used = order.colors.split(",").map((value) => ["color", value]);
      if (order.base) used.push(["base", order.base]);
      const giveBack = db.prepare("UPDATE options SET quantity = quantity + ? WHERE category = ? AND value = ?");
      for (const [category, value] of used) giveBack.run(UNITS_PER_ORDER,category, value);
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

// GET /api/admin/options -> all colors/bases with their quantity (the public list hides quantities).
router.get("/api/admin/options", (req, res) => {
  const rows = db.prepare("SELECT category, value, label, available, quantity FROM options ORDER BY id").all();
  res.json(rows.map((r) => ({ ...r, available: r.available === 1 })));
});

// PUT /api/admin/options/color/roze  { "quantity": 12 }  and/or  { "available": false }
router.put("/api/admin/options/:category/:value", (req, res) => {
  const { category, value } = req.params;
  const { quantity, available } = req.body ?? {};
  const changes = [];
  const values = [];

  if (quantity !== undefined) {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK_QUANTITY) {
      return res.status(400).json({ error: "Količina mora biti ceo broj od 0 naviše." });
    }
    changes.push("quantity = ?");
    values.push(quantity);
  }
  if (available !== undefined) {
    if (typeof available !== "boolean") return res.status(400).json({ error: "available mora biti true ili false." });
    changes.push("available = ?");
    values.push(available ? 1 : 0);
  }
  if (changes.length === 0) return res.status(400).json({ error: "Nema šta da se promeni." });

  const result = db
    .prepare(`UPDATE options SET ${changes.join(", ")} WHERE category = ? AND value = ?`)
    .run(...values, category, value);
  if (result.changes === 0) return res.status(404).json({ error: "Nepoznata opcija." });
  res.json({ category, value, quantity, available });
});

module.exports = router;
