// All server settings that you may want to change, in one place.
// (Secrets such as passwords and API keys are NOT here: they live in .env.)
module.exports = {
  PORT: 3000,
  TIME_ZONE: "Europe/Belgrade",   // dates ("earliest order date") and times are shown in this zone

  // Orders. The browser has its own copies of the first two in js/stock.js and js/order-details.js: keep them in sync.
  MAX_COLORS: 2,                  // colors a buyer may choose
  MIN_PREPARATION_HOURS: 48,      // an order needs at least this long to be prepared
  UNITS_PER_ORDER: 1,             // how much of each chosen color / base one order uses up
  MAX_STOCK_QUANTITY: 100000,     // highest stock number the admin may type

  // Longest text accepted from a form (longer text is cut off).
  MAX_LENGTH: { name: 100, email: 200, phone: 30, address: 200, message: 2000 },

  // Contact form protection: at most CONTACT_LIMIT messages per visitor (IP address) per CONTACT_WINDOW_MINUTES.
  CONTACT_LIMIT: 5,
  CONTACT_WINDOW_MINUTES: 10,

  // Admin login protection: after ADMIN_LOGIN_MAX_FAILS wrong passwords from one IP address,
  // that address is blocked for ADMIN_LOGIN_BLOCK_MINUTES (restarting the server also clears it).
  ADMIN_LOGIN_MAX_FAILS: 5,
  ADMIN_LOGIN_BLOCK_MINUTES: 15,

  // E-mails.
  STUDIO_NAME: "Jasna Flower Studio",
  EMAIL_BG_COLOR: "#0f2a1d",   // same as --color-bg in css/tokens.css
  EMAIL_TEXT_COLOR: "#ffffff",
  EMAIL_LINK_COLOR: "#e8b4b8",  // same as the pink accent in css/tokens.css
  EMAIL_TEXT_SIZE: 18,          // pixels
  EMAIL_LOGO_WIDTH: 120,        // pixels

  // Admin e-mail log: how many days back it shows when the page does not say.
  EMAIL_LOG_DEFAULT_DAYS: 30,
};
