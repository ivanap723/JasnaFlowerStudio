// Shared by the order pages: the order limits (maxColors, minPreparationHours) come from the server
// (server/config.js), so they are written only there. Asked once per page.
let orderRulesRequest;
function loadOrderRules() {
  orderRulesRequest ??= fetch("/api/order-rules").then((response) => {
    if (!response.ok) throw new Error(`Order rules request failed: ${response.status}`);
    return response.json();
  });
  return orderRulesRequest;
}

// Shared by the order pages: loads colors/bases and their stock status from the server.
// Returns [{ value, label, available, image }] for one category ("color" or "base").
// Photos follow one naming rule: images/order/<category>-<value>.jpg (e.g. color-crvena.jpg).
async function loadOptions(category) {
  const response = await fetch("/api/options");
  if (!response.ok) throw new Error(`Options request failed: ${response.status}`);
  const all = await response.json();
  return all
    .filter((o) => o.category === category)
    .map((o) => ({ ...o, image: `../images/order/${category}-${o.value}.jpg` }));
}
