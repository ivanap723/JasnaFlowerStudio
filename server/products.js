// The ONE list of products. The products page loads it from GET /api/products, and the server
// checks orders against it. Edit names, prices and descriptions here.
// orderPage: the page that opens with "Naruči". needsBase: the order form asks for a base (wreaths do).
// A product's name is what orders store: do not rename one that already has orders.
const PRODUCTS = [
  { name: "Venčić S", price: 20, description: "Prečnik 15cm", orderPage: "order-vencic.html", needsBase: true },
  { name: "Venčić M", price: 30, description: "Prečnik 25cm", orderPage: "order-vencic.html", needsBase: true },
  { name: "Venčić L", price: 40, description: "Prečnik 35cm", orderPage: "order-vencic.html", needsBase: true },
  { name: "Ikebana S", price: 20, description: "Ikebana u čaši", orderPage: "order-ikebana.html", needsBase: false },
  { name: "Ikebana M", price: 30, description: "Okrugla ikebana prečnika 25cm", orderPage: "order-ikebana.html", needsBase: false },
  { name: "Ikebana L", price: 40, description: "Okrugla ikebana prečnika 35cm", orderPage: "order-ikebana.html", needsBase: false },
];

module.exports = { PRODUCTS };
