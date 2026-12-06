// Products: the list is in the database (table `products`) and is edited on the admin page "Proizvodi".
// This file has the public route (GET /api/products) and the helpers the admin routes use.
const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("./db");
const { MAX_STOCK_QUANTITY, MAX_LENGTH } = require("./config");

const IMAGE_FOLDER = path.join(__dirname, "..", "images", "products");
fs.mkdirSync(IMAGE_FOLDER, { recursive: true });

const router = express.Router();

// GET /api/products -> the products shown on the website, with how many are left.
router.get("/api/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, description, image, quantity FROM products WHERE visible = 1 ORDER BY id").all();
  res.json(rows.map((product) => ({ ...product, available: product.quantity >= 1 })));
});

// Checks the fields sent by the admin page. Returns { error } or { product } (cleaned data).
function validateProduct(body) {
  const name = String(body.name ?? "").trim();
  if (!name || name.length > MAX_LENGTH.productName) return { error: `Naziv je obavezan (najviše ${MAX_LENGTH.productName} znakova).` };

  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return { error: "Cena mora biti broj od 0 naviše." };

  const description = String(body.description ?? "").trim();
  if (description.length > MAX_LENGTH.productDescription) return { error: `Opis može imati najviše ${MAX_LENGTH.productDescription} znakova.` };

  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK_QUANTITY) return { error: "Količina mora biti ceo broj od 0 naviše." };

  if (typeof body.visible !== "boolean") return { error: "visible mora biti true ili false." };

  return { product: { name, price: Math.round(price * 100) / 100, description, quantity, visible: body.visible ? 1 : 0 } };
}

// Deletes a photo file (only inside images/products/; the name comes from our own database).
function deleteImageFile(fileName) {
  if (fileName) fs.rmSync(path.join(IMAGE_FOLDER, path.basename(fileName)), { force: true });
}

// Saves an uploaded JPEG (the admin page shrinks every photo to a JPEG first) and returns its file name.
function saveImageFile(productId, bytes) {
  const isJpeg = Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return null;
  const fileName = `${productId}-${Date.now()}.jpg`;   // a new name each time, so browsers do not show the old photo
  fs.writeFileSync(path.join(IMAGE_FOLDER, fileName), bytes);
  return fileName;
}

module.exports = { router, validateProduct, deleteImageFile, saveImageFile };
