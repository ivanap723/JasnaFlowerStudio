## Handoff Spec: Cart (`pages/cart.html`)

### Overview
Buyers add products with "Dodaj u korpu" on the products page, then open "Korpa" in the menu (it shows a small pink counter with the number of pieces), check the cart, give their details and send ONE order for everything. The cart is kept in the browser (localStorage key `jasna-cart`, `[{ id, quantity }]`), so it survives page changes and reloads but is not shared between devices. Source: `js/cart.js`, `js/cart-page.js`, `js/order-details.js`, `css/cart.css`.

### Layout
Big page title "Korpa". Then:
1. **Cart rows** (`.cart-line`): photo (if any; click to enlarge), name and unit price, amount with − / + buttons, line sum, "Ukloni".
2. **Ukupno**: the total, right aligned.
3. **Buyer details**, **pickup / delivery**, **date**: added by `js/order-details.js`, as described in the old order form: Ime i prezime, Email, Telefon (required); "Lično preuzimanje" / "Dostava" (address, with the "Pronađi adresu" button, only for delivery); date at least 48 h ahead.
4. `.button-row`: "Nazad na proizvode" and "Pošalji porudžbinu", then the status message.

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Page | Cart empty | "Korpa je prazna. Pogledajte proizvode." and no form |
| Page | A product was deleted, hidden or sold out since it was added | Its row is removed with the yellow message "Neki proizvodi više nisu dostupni i uklonjeni su iz korpe." |
| − / + | Click | Changes the amount (at most 20 per product and never more than the pieces left; − at 1 removes the row) |
| Submit | Order saved | Message "Hvala! Vaša porudžbina je primljena.", the cart is emptied |
| Submit | Refused (e.g. not enough left) | Red message with the server's text, the cart is refreshed |

### Server checks (`validateOrder` in `server/server.js`)
1 to 20 different products, each with an amount of 1 to 20, every product visible and with enough pieces left; name, valid e-mail, phone; pickup or delivery; address for delivery; date at least 48 h ahead. All amounts are subtracted from the stock in one transaction. Name and price of each product are copied into `order_items`, so later edits do not change the order; the order's `product` text is a short summary like "2 × Venčić S, Ikebana M". The admin board shows the items and the total; the owner e-mail lists them too; cancelling gives all amounts back.

### Responsive Behavior
Rows wrap on narrow screens (photo, name, amount, sum and "Ukloni" go onto several lines). Form fields max 750px wide.

### Accessibility Notes
The amount has an `aria-live` region; the − and + buttons have labels ("Manje", "Više").
