// Workshop signups: POST /api/workshops/<id>/signups. Counts the places, saves the signup (also when the
// workshop is full, so you can see the interest) and sends the e-mails (see server/workshop-email.js).
const express = require("express");
const db = require("./db");
const { validateContact } = require("./validation");
const { sendWorkshopEmails } = require("./workshop-email");

// Workshops open for signup. The id is stored with every signup and e-mail log entry; never change an id
// that already has signups. The title and places are the only copy: the workshop pages load them from GET /api/workshops/<id>.
const WORKSHOPS = {
  "novogodisnja-ikebana": { title: "Napravi svoju novogodišnju ikebanu!", places: 6 },
};

const router = express.Router();

// A name in one form, so "Ana Petrović" and " ana  petrovic " count as the same name.
function sameNameKey(name) {
  return name.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean).join(" ");
}

// Which round the workshop is in. Reopening a finished workshop starts a new round, so the places start from 0 again
// (earlier signups stay in the database but no longer count).
function currentRound(workshopId) {
  const state = db.prepare("SELECT round FROM workshop_state WHERE workshop_id = ?").get(workshopId);
  return state ? state.round : 1;
}

// How many places are taken in the current round (signups that were accepted).
function takenPlaces(workshopId) {
  return db.prepare("SELECT COUNT(*) AS n FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status = 'accepted'")
    .get(workshopId, currentRound(workshopId)).n;
}

// Where a workshop is on the admin board: "finished" (you marked it), "full" (all places taken; automatic) or "active".
function workshopStatus(workshopId) {
  const state = db.prepare("SELECT finished FROM workshop_state WHERE workshop_id = ?").get(workshopId);
  if (state && state.finished === 1) return "finished";
  return takenPlaces(workshopId) >= WORKSHOPS[workshopId].places ? "full" : "active";
}

// GET /api/workshops/<id> -> { title, places, taken, status }, so the signup page can show "2/6"
// (status: "active", "full" or "finished").
router.get("/api/workshops/:id", (req, res) => {
  const workshop = Object.hasOwn(WORKSHOPS, req.params.id) ? WORKSHOPS[req.params.id] : null;
  if (!workshop) return res.status(404).json({ error: "Nepoznata radionica." });
  res.json({ title: workshop.title, places: workshop.places, taken: takenPlaces(req.params.id), status: workshopStatus(req.params.id) });
});

// Body: { name, email, phone }. Answers { status: "accepted" } or { status: "full" } (no places left).
// One person (same first and last name) can only take one place; a second try is refused.
router.post("/api/workshops/:id/signups", (req, res) => {
  const workshopId = req.params.id;
  const workshop = Object.hasOwn(WORKSHOPS, workshopId) ? WORKSHOPS[workshopId] : null;
  if (!workshop) return res.status(404).json({ error: "Nepoznata radionica." });

  // A finished workshop takes no signups.
  if (workshopStatus(workshopId) === "finished") return res.status(409).json({ error: "Radionica nije dostupna. Obavestićemo vas o sledećem datumu radionice!" });

  const body = req.body ?? {};
  const person = validateContact(body.name, body.email, body.phone);
  if (person.error) return res.status(400).json({ error: person.error });

  // Count the places and save the signup as ONE unit of work, so two people can never take the last place together.
  let outcome;
  let taken;
  let repeat = false;   // the same person already tried while the workshop was full
  db.exec("BEGIN IMMEDIATE");
  try {
    // Has this person applied before? Same name (capitals, extra spaces and accents like č / c are ignored).
    const name = sameNameKey(person.name);
    const round = currentRound(workshopId);
    const same = db.prepare("SELECT name, status FROM workshop_signups WHERE workshop_id = ? AND round = ?").all(workshopId, round)
      .filter((row) => sameNameKey(row.name) === name);
    if (same.some((row) => row.status === "accepted")) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "Već ste prijavljeni na ovu radionicu." });
    }

    const before = takenPlaces(workshopId);
    outcome = before < workshop.places ? "accepted" : "full";
    repeat = outcome === "full" && same.length > 0;   // already counted as interest: no second row, no more e-mails
    if (!repeat) db.prepare("INSERT INTO workshop_signups (workshop_id, name, email, phone, status, round) VALUES (?, ?, ?, ?, ?, ?)")
      .run(workshopId, person.name, person.email, person.phone, outcome, round);
    taken = outcome === "accepted" ? before + 1 : before;
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  // The signup is already saved; the e-mails go out in the background and any failure is only logged.
  if (!repeat) {
    sendWorkshopEmails({ workshopId, workshop, person, outcome, taken })
      .catch((err) => console.error(`Workshop ${workshopId}: e-mails failed. ${err.message}`));
  }

  res.status(outcome === "accepted" ? 201 : 200).json({ status: outcome });
});

module.exports = { router, WORKSHOPS, currentRound, takenPlaces, workshopStatus };
