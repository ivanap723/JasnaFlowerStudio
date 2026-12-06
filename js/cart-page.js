// Cart page: shows what is in the cart (from this browser) with current names and prices from
// GET /api/products, lets the buyer change amounts, and sends the whole cart as one order.
// The buyer fields are added by js/order-details.js.
const form = document.getElementById("order-form");
let products = [];

function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Cart lines joined with their product. Lines whose product was deleted, hidden or sold out are dropped.
function cartLines() {
  const lines = [];
  for (const { id, quantity } of readCart()) {
    const product = products.find((p) => p.id === id && p.available);
    if (product) lines.push({ product, quantity });
  }
  return lines;
}

function renderCart() {
  const lines = cartLines();
  document.getElementById("cart-empty").hidden = lines.length > 0;
  document.getElementById("cart-content").hidden = lines.length === 0;
  form.hidden = lines.length === 0;

  document.getElementById("cart-lines").innerHTML = lines
    .map(({ product: p, quantity }) => `
      <li class="cart-line" data-id="${p.id}">
        ${p.image ? `<img src="../images/products/${encodeURIComponent(p.image)}" alt="${escapeText(p.name)}" data-zoom>` : ""}
        <span class="cart-line-name">${escapeText(p.name)}<small>€${p.price} · dostupno: ${p.quantity}</small></span>
        <span class="cart-quantity">
          <button type="button" data-change="-1" aria-label="Manje">&minus;</button>
          <span aria-live="polite">${quantity}</span>
          <button type="button" data-change="1" aria-label="Više">+</button>
        </span>
        <span class="cart-line-sum">€${Math.round(p.price * quantity * 100) / 100}</span>
        <button class="button" type="button" data-remove>Ukloni</button>
      </li>`)
    .join("");
  const total = lines.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0);
  document.getElementById("cart-total").textContent = `€${Math.round(total * 100) / 100}`;
}

// Loads the products and redraws. Cart lines that are no longer available are removed, with a note.
async function refreshCart() {
  const response = await fetch("/api/products");
  if (!response.ok) throw new Error(response.status);
  products = await response.json();
  const available = cartLines();
  if (available.length < readCart().length) {
    writeCart(available.map(({ product, quantity }) => ({ id: product.id, quantity })));
    showMessage("Neki proizvodi više nisu dostupni i uklonjeni su iz korpe.", "warning");
  }
  renderCart();
}
refreshCart().catch(() => {
  document.getElementById("cart-empty").textContent = "Korpa trenutno nije dostupna. Pokušajte kasnije.";
  document.getElementById("cart-empty").hidden = false;
});

document.getElementById("cart-lines").addEventListener("click", (e) => {
  const row = e.target.closest(".cart-line");
  if (!row) return;
  const id = Number(row.dataset.id);
  const current = (readCart().find((l) => l.id === id) || { quantity: 0 }).quantity;
  const change = e.target.closest("[data-change]");
  if (change) {
    const product = products.find((p) => p.id === id);
    if (product && current + Number(change.dataset.change) > product.quantity) {
      showMessage(`Na stanju ima samo ${product.quantity} kom.`, "warning");
      return;
    }
    setCartQuantity(id, current + Number(change.dataset.change));
  }
  else if (e.target.closest("[data-remove]")) setCartQuantity(id, 0);
  else return;
  renderCart();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const items = readCart().map(({ id, quantity }) => ({ product_id: id, quantity }));
  try {
    await sendOrder({ items, ...readOrderDetails(form) });
  } catch (error) {
    showMessage(error.message, "error");
    refreshCart().catch(() => {});   // the refusal may be because something just sold out
    return;
  }
  writeCart([]);
  form.reset();
  renderCart();
  showMessage("Hvala! Vaša porudžbina je primljena.", "ok");
});
