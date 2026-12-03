## Handoff Spec: Workshops (`pages/workshops.html`)

### Overview
Lists upcoming workshops. Currently one: "Napravi svoju novogodišnju ikebanu!". Its "Saznaj više" button opens the signup page.

### Layout
Big faded page title "Radionice", then a `.grid` with one `.card.product-card`: title, "Broj mesta: 6", "Lokacija: Zrenjanin", "Kotizacija: 25€" (bold), "Saznaj više" button at the bottom center. Spacing between the detail lines is tightened with a small `<style>` block on the page.

### Design Tokens Used
`--color-surface`, `--color-text-muted`, `--space-xs`, `--space-md`.

### Components
| Component | Notes |
|-----------|-------|
| Workshop card | Title and places (loaded from `GET /api/workshops/<id>` by `js/workshops.js`), location, fee, link to `workshop-signup.html` |

### Responsive Behavior
Grid reflows to 1 column on narrow screens.

### Edge Cases
- Cards on the products, services and workshops pages are the same size: `.product-card` has `min-height: 22rem` and `.grid` rows are equally tall (`grid-auto-rows: 1fr`), both in `css/base.css`. A card with much more text than now would grow taller.
- The number of places (6) is written by hand here and in `WORKSHOPS` in `server/workshops.js`; keep them equal. The signup page takes the number from the server.

---

## Handoff Spec: Workshop signup (`pages/workshop-signup.html`)

### Overview
Description of the workshop and a signup form. The signup is sent to the server (`POST /api/workshops/<id>/signups`), which counts the places, saves the signup and sends e-mails. The workshop id (`novogodisnja-ikebana`) is the form's `data-workshop`; the title and number of places are only in `WORKSHOPS` in `server/workshops.js` (the page loads them). The signup page loads the places taken from `GET /api/workshops/<id>` on load and again after every signup attempt (like the order forms reload their options).

### Layout
Page title (cursive, normal size) = workshop name. Large bold line (`.text-highlight`) "Lokacija: Zrenjanin · Kotizacija: 25€", a highlighted line (`.note-highlight`) "Popunjeno: 2/6" (taken places / total; when full it reads "Popunjeno: 6/6. Sva mesta su popunjena." and turns solid pink with dark text, `.note-highlight-strong`), three description paragraphs ("Sav materijal je obezbeđen." is the last), then the form (max width 750px, same as the order forms).

### Components
| Component | Notes |
|-----------|-------|
| Ime i prezime | Text, required, same check as orders: two words, each with a letter |
| Email | E-mail, required, format validated |
| Telefon | Tel, required, Serbian mobile only (06x... or +381 6x...), letters cannot be typed (hint "064 123 4567") |
| "Nazad na radionice" | Link to `workshops.html` |
| "Prijavi se" | Submit (disabled while sending) |
| Status line | `role="status"`; shows the big pop-up message (`showMessage`) |

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Form | Invalid input | Browser message; the server checks the same rules again and its error is shown as a red pop-up |
| Form | Free place | Signup saved as `accepted`; form resets; green pop-up "Hvala na prijavi! Javićemo vam se uskoro." |
| Form | Already applied (same name) | Red pop-up "Već ste prijavljeni na ovu radionicu."; nothing saved |
| Page | Workshop marked Završena in the admin | The highlighted line reads "Radionica nije dostupna. Obavestićemo vas o sledećem datumu radionice!" (solid pink), the form is switched off, and the server refuses signups with the same text |
| Form | No places left | Signup saved as `full` (to see the interest); form is kept; yellow pop-up "Nažalost, sva mesta su trenutno popunjena. Ukoliko se neko mesto oslobodi, obavestićemo vas putem mejla. Hvala na interesovanju!" |

### E-mails (server/workshop-email.js)
Every e-mail is written to the e-mail log with the workshop id (page "E-mailovi radionica").
| When | To | Subject |
|------|----|---------|
| Signup accepted | Owner (`ORDER_NOTIFY_EMAIL`) | Nova prijava na radionicu: <title> (with places taken, e.g. 3 / 6) |
| Signup accepted | Participant | Primili smo vašu prijavu za radionicu (request accepted, we will contact you with all details) |
| Tried to apply, no places left | Owner | Pokušaj prijave (nema mesta): <title> |
| Tried to apply, no places left | Participant | Radionica je popunjena (we noted your interest; we will write if a place frees up or there is a new date) |
Participant e-mails are really sent only when `BUYER_EMAIL_FROM` is set; otherwise they are only logged as "probni režim".

### Edge Cases
- Places are counted per round: when you reopen a finished workshop in the admin (Završena -> Aktivna) a new round starts, places are 0/N again and people who applied before can apply again.
- One person can only take one place (in the current round): a second signup with the same first and last name (capitals, extra spaces and accents ignored, so "Ana Petrović" = " ana petrovic ") is refused; only the name is compared, so two different people with the same name cannot both apply with the red message "Već ste prijavljeni na ovu radionicu.". If someone who already tried while the workshop was full tries again, they just see the "full" message again; no second row and no new e-mails, so the interest count stays one per person.
- The first N accepted signups take the places (N = `places`); there is no way yet to give a place back or to see the signups outside the e-mail log (the table `workshop_signups` holds them).
