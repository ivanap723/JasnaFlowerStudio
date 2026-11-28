// Admin page "Porudžbine": a kanban board. Every order is a card in the lane of its status;
// drag a card to another lane (or use its buttons) to change the status.
const STATUS_LABELS = { pending: "Poručeno", ready: "Spremna", completed: "Dostavljena", cancelled: "Otkazana" };
const LANES = ["pending", "ready", "completed", "cancelled"];   // left to right

// Buttons shown for each status: [new status, button text]. Mirrors ALLOWED_STATUS_CHANGES in server/admin.js.
const STATUS_ACTIONS = {
  pending: [["ready", "Označi kao spremnu"], ["cancelled", "Otkaži"]],
  ready: [["completed", "Označi kao dostavljenu"], ["pending", "Vrati u poručene"], ["cancelled", "Otkaži"]],
  completed: [],
  cancelled: [],
};

const board = document.getElementById("board");

let orders = [];
let optionLabels = {};   // "color:roze" -> "Roze"
let dragged = null;      // the order being dragged right now

// Can an order go from one status to another? (the server checks again)
function canMove(from, to) {
  return (STATUS_ACTIONS[from] || []).some(([status]) => status === to);
}

// 2026-12-05 -> 05.12.2026.
function formatDate(isoDate) {
  const [year, month, day] = isoDate.split("-");
  return `${day}.${month}.${year}.`;
}

// The server stores times in UTC ("2026-11-27 07:53:49"); show them in Serbian time.
function formatPlacedAt(utcText) {
  return new Date(utcText.replace(" ", "T") + "Z").toLocaleString("sr-Latn-RS", { timeZone: "Europe/Belgrade" });
}

function orderHtml(order) {
  const colors = order.colors.split(",").map((value) => optionLabels[`color:${value}`] || value).join(", ");
  const base = order.base ? optionLabels[`base:${order.base}`] || order.base : null;
  const rows = [
    ["Boje detalja", escapeHtml(colors)],
    base ? ["Osnova", escapeHtml(base)] : null,
    ["Kupac", escapeHtml(order.buyer_name)],
    ["Email", `<a href="mailto:${escapeHtml(order.buyer_email)}">${escapeHtml(order.buyer_email)}</a>`],
    ["Telefon", `<a href="tel:${escapeHtml(order.buyer_phone)}">${escapeHtml(order.buyer_phone)}</a>`],
    ["Preuzimanje / dostava", order.delivery === "dostava" ? "Dostava" : "Lično preuzimanje"],
    order.address ? ["Adresa", `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}" target="_blank" rel="noopener">${escapeHtml(order.address)}</a>`] : null,
    ["Željeni datum", formatDate(order.wanted_date)],
    ["Poručeno", formatPlacedAt(order.created_at)],
  ].filter(Boolean);

  const actions = STATUS_ACTIONS[order.status] || [];
  const buttons = actions
    .map(([newStatus, text]) =>
      `<button class="button" type="button" data-id="${order.id}" data-status="${newStatus}">${text}</button>`)
    .join("");

  // Completed and cancelled orders are final, so their cards cannot be dragged.
  return `
    <article class="card order-card order-card-${order.status}" data-id="${order.id}"${actions.length ? ' draggable="true"' : ""}>
      <h4 class="card-title">#${order.id} ${escapeHtml(order.product)}</h4>
      <dl class="order-info">
        ${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}
      </dl>
      ${buttons ? `<div class="button-row">${buttons}</div>` : ""}
    </article>`;
}

function renderOrders() {
  board.innerHTML = LANES.map((status) => {
    const inLane = orders.filter((order) => order.status === status);
    return `
      <section class="lane lane-${status}" data-status="${status}" aria-label="${STATUS_LABELS[status]}">
        <h3 class="lane-title">${STATUS_LABELS[status]} <span class="lane-count">${inLane.length}</span></h3>
        <div class="lane-cards">${inLane.map(orderHtml).join("") || '<p class="muted">Nema porudžbina.</p>'}</div>
      </section>`;
  }).join("");
}

async function loadOrders() {
  [orders, optionLabels] = await Promise.all([
    adminRequest("/api/admin/orders"),
    adminRequest("/api/options").then((all) => Object.fromEntries(all.map((o) => [`${o.category}:${o.value}`, o.label]))),
  ]);
  renderOrders();
}

// Saves a new status, then redraws the board with what the server has now.
async function changeStatus(id, newStatus) {
  if (newStatus === "cancelled" && !confirm("Otkazati porudžbinu? Materijal se vraća na stanje.")) return;

  showAdminMessage("Čuvanje…", "info");
  try {
    const result = await adminRequest(`/api/admin/orders/${id}/status`, "PUT", { status: newStatus });
    const emailNotes = {
      sent: " Kupcu je poslat e-mail.",
      mock: " E-mail kupcu nije poslat (probni režim, pogledajte stranicu E-mailovi porudžbina).",
      failed: " Pažnja: e-mail kupcu nije poslat.",
      none: " Kupac nije obavešten (vraćeno u poručene).",
    };
    showAdminMessage("Sačuvano." + (emailNotes[result.email] || ""), result.email === "failed" ? "warning" : "ok");
  } catch (error) {
    showAdminMessage(error.message, "error");
  }
  loadOrders().catch(() => {});   // always show what the server has now
}

// Buttons on the cards (one listener for the whole board; also the way to move cards on a touch screen).
board.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-status]");
  if (button) changeStatus(button.dataset.id, button.dataset.status);
});

// Dragging a card to another lane.
board.addEventListener("dragstart", (e) => {
  const card = e.target.closest(".order-card");
  if (!card) return;
  dragged = orders.find((order) => order.id === Number(card.dataset.id));
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", card.dataset.id);   // Firefox needs some data to start a drag
});
board.addEventListener("dragover", (e) => {
  const lane = e.target.closest(".lane");
  if (!dragged || !lane || !canMove(dragged.status, lane.dataset.status)) return;
  e.preventDefault();   // tells the browser this lane accepts the card
  lane.classList.add("lane-drop");
});
board.addEventListener("dragleave", (e) => {
  const lane = e.target.closest(".lane");
  if (lane && !lane.contains(e.relatedTarget)) lane.classList.remove("lane-drop");
});
board.addEventListener("drop", (e) => {
  const lane = e.target.closest(".lane");
  if (!dragged || !lane || !canMove(dragged.status, lane.dataset.status)) return;
  e.preventDefault();
  const order = dragged;
  dragged = null;
  changeStatus(order.id, lane.dataset.status);
});
board.addEventListener("dragend", () => {
  dragged = null;
  board.querySelectorAll(".lane-drop").forEach((lane) => lane.classList.remove("lane-drop"));
});

loadOrders().catch(() => { showAdminMessage("Nije moguće učitati porudžbine.", "error"); });
