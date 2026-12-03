// E-mails about workshop signups: one to the owner (so you can track who applied and how much interest
// there is) and one to the person who applied. Every e-mail is logged with the workshop id.
// Buyer e-mails are only pretended ("mock") until BUYER_EMAIL_FROM is set, same as for orders (see server/email.js).
const { STUDIO_NAME, EMAIL_TEXT_COLOR } = require("./config");
const { logEmail, postToResend, emailLayout, LOGO_ATTACHMENT, escapeHtml, FROM } = require("./email");

// outcome: "accepted" (there was a free place) or "full" (no places left; the person is told so).
// taken: how many places are taken after this signup.
async function sendWorkshopEmails({ workshopId, workshop, person, outcome, taken }) {
  await Promise.all([
    sendToOwner({ workshopId, workshop, person, outcome, taken }),
    sendToPerson({ workshopId, workshop, person, outcome }),
  ]);
}

// ---- To the shop owner ----
async function sendToOwner({ workshopId, workshop, person, outcome, taken }) {
  const accepted = outcome === "accepted";
  const lines = [
    ["Radionica", workshop.title],
    ["ID radionice", workshopId],
    ["Ishod", accepted ? "Prijava prihvaćena" : "NEMA SLOBODNIH MESTA: prijava nije prihvaćena (zabeleženo interesovanje)"],
    ["Popunjeno mesta", `${taken} / ${workshop.places}`],
    ["Ime i prezime", person.name],
    ["Email", person.email],
    ["Telefon", person.phone],
  ];
  const text = lines.map(([label, value]) => `${label}: ${value}`).join("\n");
  const heading = accepted ? "Nova prijava na radionicu" : "Pokušaj prijave: nema slobodnih mesta";
  const html = emailLayout(
    `<h2 style="color:${EMAIL_TEXT_COLOR};margin:0 0 12px;">${heading}</h2><table cellpadding="4" style="color:${EMAIL_TEXT_COLOR};">` +
    lines.map(([label, value]) => `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`).join("") +
    "</table>"
  );
  const subject = accepted ? `Nova prijava na radionicu: ${workshop.title}` : `Pokušaj prijave (nema mesta): ${workshop.title}`;

  const to = process.env.ORDER_NOTIFY_EMAIL;
  const entry = {
    workshopId, kind: accepted ? "owner_workshop_signup" : "owner_workshop_full",
    recipient: to || "(nije podešeno u .env)", subject, body: text,
  };
  try {
    if (!process.env.RESEND_API_KEY || !to) throw new Error("RESEND_API_KEY or ORDER_NOTIFY_EMAIL is missing in .env");
    await postToResend({ from: FROM, to: [to], reply_to: person.email, subject, text, html, attachments: [LOGO_ATTACHMENT] });
    logEmail({ ...entry, result: "sent" });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    console.error(`Workshop ${workshopId}: owner e-mail not sent. ${err.message}`);
  }
}

// ---- To the person who applied. The wording is here: edit the texts as you like. ----
async function sendToPerson({ workshopId, workshop, person, outcome }) {
  const accepted = outcome === "accepted";
  const subject = accepted ? "Primili smo vašu prijavu za radionicu" : "Radionica je popunjena";
  const lines = [
    `Zdravo ${person.name},`,
    "",
    ...(accepted
      ? [
          `Hvala vam na prijavi! Vaš zahtev za radionicu "${workshop.title}" je prihvaćen.`,
          "",
          "Uskoro ćemo vam se javiti sa svim detaljima.",
        ]
      : [
          `Hvala vam na interesovanju za radionicu "${workshop.title}".`,
          "Nažalost, sva mesta su trenutno popunjena, pa vašu prijavu nismo mogli da prihvatimo.",
          "",
          "Zabeležili smo vaše interesovanje. Ako se oslobodi mesto ili organizujemo novi termin, javićemo vam se.",
        ]),
    "",
    "Ako imate bilo kakvo pitanje, samo odgovorite na ovaj mejl.",
    "",
    STUDIO_NAME,
  ];
  const text = lines.join("\n");
  const html = emailLayout(lines.map((line) => (line ? `<p>${escapeHtml(line)}</p>` : "")).join(""));
  const entry = {
    workshopId, kind: accepted ? "workshop_accepted" : "workshop_full",
    recipient: person.email, subject, body: text,
  };

  const from = process.env.BUYER_EMAIL_FROM;
  if (!from) {
    logEmail({ ...entry, result: "mock" });   // pretend mode: only recorded in the log
    return;
  }
  try {
    await postToResend({
      from, to: [person.email], reply_to: process.env.ORDER_NOTIFY_EMAIL, subject, text, html,
      attachments: [LOGO_ATTACHMENT],
    });
    logEmail({ ...entry, result: "sent" });
  } catch (err) {
    logEmail({ ...entry, result: "failed", error: err.message });
    console.error(`Workshop ${workshopId}: e-mail to participant not sent. ${err.message}`);
  }
}

module.exports = { sendWorkshopEmails };
