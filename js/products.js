// Products page: shows the product list and filters it by the ?q= search term.
// The list itself is in the database (edited on the admin page; loaded from /api/products).
let PRODUCTS = null;   // null until the first load
const PRODUCTS_REFRESH_SECONDS = 10;   // how often the amounts are asked for again

function renderProducts(products) {
  const list = document.getElementById("product-list");
  const empty = document.getElementById("empty-state");
  empty.hidden = products.length > 0;
  list.innerHTML = products
    .map(
      (p) => `
      <li class="card product-card${p.available ? "" : " product-sold-out"}">
        ${p.available ? "" : '<span class="sold-out-tag">Rasprodato</span>'}
        ${p.image ? `<img class="product-photo" data-zoom src="../images/products/${encodeURIComponent(p.image)}" alt="${escapeText(p.name)}" loading="lazy">` : ""}
        <h3 class="card-title">${escapeText(p.name)}</h3>
        <p class="muted">Opis: ${escapeText(p.description)}</p>
        <p><strong>Cena: €${p.price}</strong></p>
        <p class="muted">Dostupno: ${p.quantity}</p>
        ${
          p.available
            ? `<button class="button" type="button" data-add="${p.id}">Dodaj u korpu</button>`
            : ""
        }
      </li>`
    )
    .join("");
}

// Names and descriptions are typed in the admin: never put them into HTML as they are.
function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// "Dodaj u korpu" puts one piece of the product in the cart.
document.getElementById("product-list").addEventListener("click", (e) => {
  const button = e.target.closest("button[data-add]");
  if (!button) return;
  const id = Number(button.dataset.add);
  const product = (PRODUCTS || []).find((p) => p.id === id);
  const inCart = (readCart().find((line) => line.id === id) || { quantity: 0 }).quantity;
  if (!product || inCart >= product.quantity) {
    showMessage("Nema više komada na stanju.", "warning");
    return;
  }
  addToCart(id);
  showMessage("Dodato u korpu.", "ok");
});

function filterProducts(term) {
  const query = term.trim().toLowerCase();
  return (PRODUCTS || []).filter((p) =>
    (p.name + " " + p.description).toLowerCase().includes(query)
  );
}

const searchTerm = new URLSearchParams(location.search).get("q") || "";

// Loads the list (with the pieces left) and draws it. Called on page load and then again and again,
// so the amounts follow every order that is processed.
async function loadProducts() {
  const response = await fetch("/api/products");
  if (!response.ok) throw new Error(response.status);
  const products = await response.json();
  if (PRODUCTS && JSON.stringify(products) === JSON.stringify(PRODUCTS)) return;   // nothing changed: leave the page alone
  PRODUCTS = products;
  renderProducts(filterProducts(searchTerm));
}

loadProducts().catch(() => {
  document.getElementById("empty-state").hidden = false;   // server not reachable
});
setInterval(() => { if (!document.hidden) loadProducts().catch(() => {}); }, PRODUCTS_REFRESH_SECONDS * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadProducts().catch(() => {}); });
