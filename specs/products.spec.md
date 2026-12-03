## Handoff Spec: Products (`pages/products.html`)

### Overview
Product listing. Also the target of the menu search: `products.html?q=term` filters the list. Each product has a "Naruči" button that leads to its order form.

### Layout
`.grid` of product cards (min 220px). Each card: name, description, price (€), "Naruči" button at the bottom center.

### Design Tokens Used
`--color-surface`, `--color-accent`, `--color-text-muted`, `--space-md`.

### Components
| Component | Props | Notes |
|-----------|-------|-------|
| Product card | `name`, `price`, `description`, `orderPage` | Data in `server/products.js` (`PRODUCTS`), loaded from `GET /api/products`: Venčić S/M/L and Ikebana S/M/L |
| Naruči button | `orderPage` | A link to `order-vencic.html` or `order-ikebana.html` with `?product=<name>`. Without `orderPage` it is an inert button |
| Empty state | none | "Nijedan proizvod ne odgovara vašoj pretrazi." |

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Search | `?q=ven` | Case-insensitive match on name and description |
| Search | No match | Empty state shown, grid empty |
| Naruči | Click | Opens the order page for that product (see `order-vencic.spec.md`) |

### Responsive Behavior
Grid reflows from 4 columns to 1 as width shrinks.

### Edge Cases
- Cards on the products, services and workshops pages are the same size: `.product-card` has `min-height: 22rem` and `.grid` rows are equally tall (`grid-auto-rows: 1fr`), both in `css/base.css`. A card with much more text than now would grow taller.
- **Long names**: wrap, no truncation.
- **Price format**: euro, whole numbers. Prices live only here; they are not saved with orders.
- **Adding a product**: add it only to `server/products.js` (set `orderPage` and `needsBase`); the page and the order check both read that list.
- **Security**: escape text before inserting it into HTML if data ever comes from a backend.

### Accessibility Notes
Product list is a `<ul>`; each name is an `<h3>`.
