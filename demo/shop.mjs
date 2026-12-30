// A small shop with an ordering bug, for trying Hemostat. No dependencies: `node demo/shop.mjs [port]`.
//
// The bug: DELETE /carts/:id gives the reserved stock back but leaves the reservation in a cache.
// If that cart is then paid for, checkout finds the stale reservation, reads the cart that is gone,
// and answers 500. Three requests are needed (create, delete, pay); any other traffic is harmless.
//
// SHOP_BUILD=fixed runs the corrected build. SHOP_BUILD=renamed changes a JSON field and a type.
import http from "node:http";
import { randomUUID } from "node:crypto";

const build = process.env.SHOP_BUILD ?? "buggy";
let carts, reservations, products;

function reset() {
  carts = new Map();
  reservations = new Map();
  products = new Map(Array.from({ length: 20 }, (_, i) => [i + 1, { id: i + 1, name: `Product ${i + 1}`, stock: 1000 }]));
}
reset();

const routes = [
  ["POST", /^\/__reset$/, () => (reset(), [204])],
  ["POST", /^\/login$/, (_, body) => [200, { user: body.user, token: randomUUID() }, { "Set-Cookie": `sid=${randomUUID()}; Path=/; HttpOnly` }]],
  ["GET", /^\/products$/, () => [200, { items: [...products.values()].map(view) }]],
  ["GET", /^\/products\/(\d+)$/, (id) => (products.has(+id) ? [200, view(products.get(+id))] : [404, { error: "no such product" }])],
  ["POST", /^\/carts$/, (_, body) => {
    const id = randomUUID();
    carts.set(id, { id, product: body.product, quantity: body.quantity });
    reservations.set(id, body.quantity);
    products.get(body.product).stock -= body.quantity;
    return [201, carts.get(id)];
  }],
  ["GET", /^\/carts\/([\w-]+)$/, (id) => (carts.has(id) ? [200, carts.get(id)] : [404, { error: "no such cart" }])],
  ["DELETE", /^\/carts\/([\w-]+)$/, (id) => {
    const cart = carts.get(id);
    if (!cart) return [404, { error: "no such cart" }];
    products.get(cart.product).stock += cart.quantity;
    carts.delete(id);
    if (build === "fixed") reservations.delete(id);
    return [204];
  }],
  ["POST", /^\/carts\/([\w-]+)\/pay$/, (id) => {
    if (!reservations.has(id)) return [404, { error: "no such cart" }];
    const cart = carts.get(id);
    const total = cart.quantity * 10; // throws when the cart was deleted
    reservations.delete(id);
    return [200, { paid: true, total }];
  }],
];

function view(p) {
  return build === "renamed" ? { id: String(p.id), title: p.name, stock: p.stock } : p;
}

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try {
    const path = req.url.split("?")[0];
    const route = routes.find(([m, re]) => m === req.method && re.test(path));
    if (!route) return send(res, 404, { error: "no such route" });
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
    const [status, answer, headers] = route[2](path.match(route[1])[1], body);
    send(res, status, answer, headers);
  } catch (e) {
    send(res, 500, { error: String(e.message) });
  }
});

function send(res, status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { ...headers, ...(text && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }) });
  res.end(text);
}

server.listen(+(process.argv[2] ?? 3000), "127.0.0.1", () => console.log(`shop (${build}) on ${server.address().port}`));
