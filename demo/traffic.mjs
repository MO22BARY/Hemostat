// 500 ordinary shop requests, with the three that trigger the bug scattered among them.
// `node demo/traffic.mjs http://127.0.0.1:8080 [requests] [healthy]`
//
// With `healthy`, every cart is paid before it is deleted, so nothing fails until something changes
// the order.
const base = process.argv[2] ?? "http://127.0.0.1:8080";
const total = +(process.argv[3] ?? 500);
const healthy = process.argv[4] === "healthy";
let seed = 7;
const rand = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;

let sent = 0;
let failures = 0;
async function call(method, path, body, headers = {}) {
  const r = await fetch(base + path, { method, headers: { ...(body && { "Content-Type": "application/json" }), ...headers }, body: body && JSON.stringify(body) });
  sent++;
  if (r.status >= 500) failures++;
  const text = await r.text();
  return text ? JSON.parse(text) : {};
}

const { token } = await call("POST", "/login", { user: "sam", password: "hunter2-never-on-disk" });
const auth = { Authorization: `Bearer ${token}` };
const open = [];
let doomed;
while (sent < total) {
  if (healthy && sent % 40 === 20) {
    const { id } = await call("POST", "/carts", { product: 3, quantity: 2 }, auth);
    await call("GET", "/products/3", undefined, auth);
    await call("POST", `/carts/${id}/pay`, undefined, auth);
    await call("DELETE", `/carts/${id}`, undefined, auth);
  }
  if (!healthy && sent > total * 0.3 && doomed === undefined) doomed = (await call("POST", "/carts", { product: 3, quantity: 2 }, auth)).id;
  if (sent > total * 0.6 && doomed && !doomed.gone) { await call("DELETE", `/carts/${doomed}`, undefined, auth); doomed = { id: doomed, gone: true }; }
  if (sent > total * 0.9 && doomed?.gone && !doomed.paid) { await call("POST", `/carts/${doomed.id}/pay`, undefined, auth); doomed.paid = true; }
  const what = rand(10);
  if (what < 5) await call("GET", `/products/${1 + rand(20)}`, undefined, auth);
  else if (what < 6) await call("GET", "/products", undefined, auth);
  else if (what < 8 || open.length === 0) open.push((await call("POST", "/carts", { product: 1 + rand(20), quantity: 1 + rand(3) }, auth)).id);
  else if (what < 9) await call("GET", `/carts/${open[rand(open.length)]}`, undefined, auth);
  else await call("POST", `/carts/${open.splice(rand(open.length), 1)[0]}/pay`, undefined, auth);
}
console.log(`sent ${sent} requests, ${failures} answered 5xx`);
