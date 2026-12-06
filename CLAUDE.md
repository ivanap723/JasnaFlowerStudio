# Jasna Flower Studio

Portfolio and online store for a flower studio: a plain HTML/CSS/JS front end plus a small Node + SQLite back end for products, orders, admin and e-mails. No build step.
Run `npm start` and open http://localhost:3000 to view it (it forwards to `pages/index.html`).

## Goals
- Readable, simple, easy-to-maintain code: the owner plans to extend it (cart, payment, more pages).
- Dark green background on every page, cursive headings, elegant serif body text.
- Responsive: phones, tablets, desktop.
- The site is in Serbian (Latin script). Use Serbian for everything visitors and the admin see.

## Structure
### Website
- `pages/`: all HTML pages. They load `../css/`, `../js/` and `../images/`.
  - Public: `index.html`, `gallery.html`, `products.html`, `services.html`, `workshops.html`, `contact.html`.
  - Detail pages: `cart.html` (the cart and the order form), `service-decor-consulting.html`, `workshop-signup.html`.
  - Admin (password protected): `admin-orders.html`, `admin-workshops.html` (workshop board), `admin-products.html` (add/edit products, stock and photos), `admin-emails.html` (order e-mails), `admin-workshop-emails.html` (workshop e-mails), `admin-inquiry-emails.html` (messages from the contact form).
- `css/tokens.css`: design tokens (colors, fonts, sizes, spacing) and the Google Fonts import. Change look here first.
- `css/base.css`: shared styles (buttons, cards, grid, big page titles).
- `css/layout.css`: site title (shining) and menu bar.
- `css/home.css`, `css/gallery.css`, `css/order.css`, `css/admin.css`: page-specific styles.
- `js/layout.js`: renders the shared title, menu and search on every page (`MENU_ITEMS` lists the pages).
- `js/message.js`: `showMessage(text, kind)`, the big pop-up message at the top of the screen (green/red/yellow) used by every form and admin page; styles `.message` in `css/base.css`.
- `js/glitter.js`: falling glitter that trails the mouse cursor on the pages visitors see (not on the admin pages).
- `js/gallery.js`: carousels (`CAROUSELS`: title, folder, count) plus the enlarged-photo lightbox.
- `js/products.js`: loads the product list from `GET /api/products` and does the search filtering (`?q=term`).
- `js/order-rules.js`: `loadOrderRules()` (minimum preparation time from `/api/order-rules`).
- `js/order-details.js`: adds buyer details, pickup/delivery and date (min. 48 h ahead) to an order form and sends the order (`sendOrder`).
- `js/address-lookup.js`: "Pronađi adresu" button for the delivery address, searching Nominatim (free, OpenStreetMap, no key; one search per click because Nominatim forbids suggest-as-you-type; buyers may still type any address). The owner e-mail contains a Google Maps link built from the address text (`mapsLink` in `server/email.js`).
- `js/cart.js`: cart helpers (add, change amount); the cart is kept in the browser's localStorage (`CART_KEY` and the menu counter are in `js/layout.js`).
- `js/cart-page.js`: the cart page: shows the cart with current prices, changes amounts, sends the order.
- `js/photo-viewer.js`: click a product photo (`<img data-zoom>`) to see it enlarged.
- `js/contact.js`: sends the contact form (`POST /api/contact`).
- `js/validation.js`: name, e-mail and phone checks shared by the order, workshop signup and contact forms (the server rules are in `server/validation.js`).
- `js/workshops.js`: fills the workshop cards on `workshops.html` (title, places) from the server.
- `js/workshop-signup.js`: sends a workshop signup (`POST /api/workshops/<id>/signups`); the workshop id is the form's `data-workshop`.
- `js/admin-common.js` (also `escapeHtml`, `formatUtcTime`), `js/admin-orders.js`, `js/admin-workshops.js`, `js/admin-products.js`, `js/admin-emails.js`: the admin pages (`admin-emails.js` serves the three e-mail pages, chosen by `<body data-email-scope>`).
- `images/gallery/<folder>/1.jpg ... N.jpg`: gallery photos. `images/bouquet.png`: home page picture. `images/products/`: product photos (uploaded from the admin page; do not edit by hand).
- `specs/*.spec.md`: one design handoff spec per page, plus `shared-layout.spec.md` and `admin.spec.md`.

### Server (`server/`)
- `config.js`: all settings you may want to change (port, 48 h minimum, units per order, text length limits, contact-form limit, studio name, e-mail look). The order form reads `MIN_PREPARATION_HOURS` from `GET /api/order-rules`.
- `products.js`: `GET /api/products` (visible products from the database) and the helpers for editing them. `server.js`: Express app. Public API: `GET /api/products`, `GET /api/order-rules`, `POST /api/orders` (the cart: `items` = product ids and amounts; validates everything again on the server). Serves ONLY `pages/`, `css/`, `js/`, `images/` as the website; never serve the project folder (it holds the database and code). `/` forwards to `/pages/index.html`.
- `admin.js`: admin login (HTTP Basic, user `admin`, password `ADMIN_PASSWORD`) and `/api/admin/*`: orders list, order status changes, product editing (stock, photos), e-mail log.
- `email.js`: e-mails through Resend, plus the e-mail log (also used by the workshop e-mails). The wording of the buyer e-mails is in `statusMessage`.
- `workshops.js`: `WORKSHOPS` (id, title, number of places) and `POST /api/workshops/:id/signups`. `workshop-email.js`: the owner and participant e-mails for signups (wording inside).
- `validation.js`: name, e-mail, phone and message checks, used by orders, workshop signups and the contact form.
- `contact.js`: `POST /api/contact` e-mails the visitor's message to `ORDER_NOTIFY_EMAIL` and logs it (admin page "E-mailovi upita"; at most 5 per visitor per 10 minutes).
- `db.js`: SQLite file `server/data.db` (not committed). Tables: `products` (name, price, description, photo file name, `visible`, `quantity`; starts empty), `orders` (+ `order_items`: product name, price and amount copied at order time), `workshop_signups` (everyone who applied, also when full), `workshop_state` (which workshops you marked as finished, and the "round": reopening a workshop starts a new round and the places count from 0 again), `emails` (log with `order_id` or `workshop_id`; nothing is deleted automatically). Uses Node's built-in `node:sqlite`.
- Settings are in `.env` (not committed): `RESEND_API_KEY`, `ORDER_NOTIFY_EMAIL` (where "new order" mails to the owner go), `ADMIN_PASSWORD`, and later `BUYER_EMAIL_FROM` (see below). Restart the server after changing server code or `.env`.

## How orders work
- A buyer fills an order form. The server checks input, stock and the 48 h minimum, saves the order as `pending`, subtracts the amounts from the products' quantities, e-mails the owner, and e-mails the buyer.
- Statuses: `pending` (Poručeno) <-> `ready` (Spremna) -> `completed` (Dostavljena); `pending`/`ready` -> `cancelled` (Otkazana, gives the stock back). Completed and cancelled are final. Each status change e-mails the buyer, except moving `ready` back to `pending` (a correction). The admin orders page is a kanban board (drag cards between lanes).
- A product is orderable only if `visible = 1` and `quantity >= 1`; an order may take at most `MAX_ITEM_QUANTITY` pieces of a product; with quantity 0 the products page says "Rasprodato". Photos are uploaded on the admin page (shrunk to a JPEG in the browser) and saved in `images/products/`.
- Buyer e-mails need a verified domain in Resend. Until `BUYER_EMAIL_FROM` is set in `.env`, they are only recorded in the e-mail log with the result "mock" (not sent). Setting it makes the same code send real e-mails.
- Never put text typed by buyers into HTML unescaped (`escapeHtml` in `server/email.js` and `js/admin-common.js`).

## Conventions
- Use tokens from `css/tokens.css` instead of hard-coded values.
- Keep one responsibility per file; keep specs in `specs/` updated when a page changes.
- Respect `prefers-reduced-motion` for animations.
- The product list (name, price, description, photo, stock) is only in the database, edited on the admin page "Proizvodi"; the products page, the order page and the order check all read it. Orders keep a copy of each product's name and price in `order_items`; cancelling gives the amounts back.
- Workshops: title and number of places are only in `WORKSHOPS` in `server/workshops.js`; `workshops.html` (via `js/workshops.js`) and the signup page load them from `GET /api/workshops/:id` (location and fee are written in the HTML). A workshop id is stored in signups and the e-mail log: never change an id that already has signups. The admin board "Radionice" lanes: Aktivna (free places), Popunjena (all places taken; automatic), Završena (you mark it; "Vrati u aktivne" reopens it). A new workshop needs a new entry, a signup page with `data-workshop`, and a card on `workshops.html` with `data-workshop`, `data-workshop-title` and `data-workshop-places`.

## Open items
- Online payment does not exist yet (the cart only sends an order; prices are saved with it).
- Buyer e-mails are not really sent until a domain is verified in Resend (`BUYER_EMAIL_FROM`).
- The admin login needs HTTPS when the site goes online.
- E-mails have the logo (`images/logo.png`, inline attachment) but no illustrations yet; the shared look is `emailLayout` in `server/email.js`.
- Gallery photo alt text is generic ("Weddings, photo 3").

## Working rules
### Scope of changes
- Only change what was explicitly asked for.
- Never make additional changes (refactors, renames, formatting, new features, dependency updates) unless asked.
- If you notice something else worth changing, mention it instead of doing it.

### Responsiveness
- All pages must be responsive and display correctly on mobile phones, tablets and desktops.
- They must work in different browsers (Chrome, Firefox, Safari, Edge).
- Apply this to every new page and component.
