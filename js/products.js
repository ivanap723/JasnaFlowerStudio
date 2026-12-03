// Products page: shows the product list and filters it by the ?q= search term.
// The list itself is in server/products.js (loaded from /api/products).
let PRODUCTS = [];

function renderProducts(products) {
  const list = document.getElementById("product-list");
  const empty = document.getElementById("empty-state");
  empty.hidden = products.length > 0;
  list.innerHTML = products
    .map(
      (p) => `
      <li class="card product-card">
        <h3 class="card-title">${p.name}</h3>
        <p class="muted">${p.description}</p>
        <p><strong>€${p.price}</strong></p>
        ${
          p.orderPage
            ? `<a class="button" href="${p.orderPage}?product=${encodeURIComponent(p.name)}">Naruči</a>`
            : `<button class="button" type="button">Naruči</button>`
        }
      </li>`
    )
    .join("");
}

function filterProducts(term) {
  const query = term.trim().toLowerCase();
  return PRODUCTS.filter((p) =>
    (p.name + " " + p.description).toLowerCase().includes(query)
  );
}

const searchTerm = new URLSearchParams(location.search).get("q") || "";
fetch("/api/products")
  .then((response) => {
    if (!response.ok) throw new Error(response.status);
    return response.json();
  })
  .then((products) => {
    PRODUCTS = products;
    renderProducts(filterProducts(searchTerm));
  })
  .catch(() => {
    document.getElementById("empty-state").hidden = false;   // server not reachable
  });
