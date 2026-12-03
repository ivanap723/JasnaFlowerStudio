// Workshop signup page: sends the signup to the server (POST /api/workshops/<id>/signups).
// The workshop id is in the form's data-workshop attribute. Load validation.js and message.js first.
const form = document.getElementById("signup-form");
const submitButton = form.querySelector('button[type="submit"]');

const seats = document.getElementById("seats");

setupContactChecks(form.elements.name, form.elements.phone);   // same input checks as the order forms

// Shows how many places are taken, e.g. "Popunjeno: 2/6". Called on page load and after every signup attempt.
async function refreshSeats() {
  const response = await fetch(`/api/workshops/${form.dataset.workshop}`);
  if (!response.ok) throw new Error();
  const { title, places, taken, status } = await response.json();
  document.getElementById("workshop-title").textContent = title;
  if (status === "finished") {
    seats.textContent = "Radionica trenutno nije dostupna. Obavestićemo Vas o sledećem datumu radionice!";
  } else {
    seats.textContent = taken >= places ? `Popunjeno: ${taken}/${places}. Sva mesta su popunjena.` : `Popunjeno: ${taken}/${places}`;
  }
  seats.classList.toggle("note-highlight-strong", status === "finished" || taken >= places);   // full or finished: solid pink
  seats.hidden = false;
  // A finished workshop takes no signups: the form is switched off.
  form.querySelectorAll("input, button[type=submit]").forEach((field) => { field.disabled = status === "finished"; });
}
refreshSeats().catch(() => {});   // if the server cannot be reached, the line simply stays hidden

// Sends the signup. Resolves to "accepted" or "full" (no places left); throws an Error (in Serbian) when it fails.
async function sendSignup(signup) {
  let response;
  try {
    response = await fetch(`/api/workshops/${form.dataset.workshop}/signups`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(signup),
    });
  } catch {
    throw new Error("Server nije dostupan. Pokušajte ponovo kasnije.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Došlo je do greške. Pokušajte ponovo.");
  return data.status;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  submitButton.disabled = true;   // no double signup while waiting
  showMessage("Šaljem prijavu…", "info");
  try {
    const status = await sendSignup({
      name: form.elements.name.value,
      email: form.elements.email.value,
      phone: form.elements.phone.value,
    });
    if (status === "full") {
      showMessage("Nažalost, sva mesta su trenutno popunjena. Ukoliko se neko mesto oslobodi, obavestićemo Vas putem mejla. Hvala na interesovanju!", "warning");
    } else {
      showMessage("Hvala na prijavi! Javićemo vam se uskoro.", "ok");
      form.reset();
    }
  } catch (error) {
    showMessage(error.message, "error");
  }
  submitButton.disabled = false;
  refreshSeats().catch(() => {});   // show the places taken now (this signup may have taken the last one)
});
