// Checks of buyer / participant / visitor details, shared by orders, workshop signups and the contact form.
// Never trust the browser: anyone can send anything to the server. The browser versions are in js/validation.js.

// Trimmed text, cut to `max` characters ("" when it is not text at all).
function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

// At least two words, each containing a letter (so "123" or "1 2" are refused).
const NAME_PATTERN = /^\S*\p{L}\S*\s+\S*\p{L}\S*/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Serbian mobile number: 06x xxx xxxx or +381 6x xxx xxxx (spaces, dashes, slashes and brackets are ignored).
const PHONE_PATTERN = /^(\+381|0)6\d{7,8}$/;

// Checks name, e-mail and phone. Returns { error } (in Serbian) or { name, email, phone } (cleaned).
function validateContact(rawName, rawEmail, rawPhone) {
  const name = cleanText(rawName, 100);
  const email = cleanText(rawEmail, 200);
  const phone = cleanText(rawPhone, 30);

  if (!NAME_PATTERN.test(name)) return { error: "Upišite ime i prezime." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Upišite ispravan email." };
  if (!PHONE_PATTERN.test(phone.replace(/[\s\-\/()]/g, ""))) {
    return { error: "Broj mora počinjati sa 06 ili +381 6 (npr. 064 123 4567)." };
  }
  return { name, email, phone };
}

// Checks a message from the contact form. Returns { error } or { name, email, message } (cleaned).
function validateMessage(rawName, rawEmail, rawMessage) {
  const name = cleanText(rawName, 100);
  const email = cleanText(rawEmail, 200);
  const message = cleanText(rawMessage, 2000);

  if (!NAME_PATTERN.test(name)) return { error: "Upišite ime i prezime." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Upišite ispravan email." };
  if (!message) return { error: "Upišite poruku." };
  return { name, email, message };
}

module.exports = { cleanText, validateContact, validateMessage };
