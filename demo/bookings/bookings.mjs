// Seat bookings on SQLite with a race, for `demo/bookings/run.sh`. No dependencies.
//
// The bug: POST /seats/:id/book looks whether the seat is free, waits for the payment, and then
// books it. Two customers who do that at the same time both see a free seat, and the second one
// gets a 500. One request at a time it never fails.
//
// BOOKINGS_BUILD=fixed answers 409 instead. BOOKINGS_BUILD=looped reads seats one by one: an N+1.
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { report } from "../../examples/sqlite/report.mjs";

const build = process.env.BOOKINGS_BUILD ?? "racy";
const db = report(new DatabaseSync(":memory:"));
db.exec("CREATE TABLE seats(id INTEGER PRIMARY KEY); CREATE TABLE bookings(seat INTEGER PRIMARY KEY, name TEXT NOT NULL)");
for (let i = 1; i <= 40; i++) db.exec(`INSERT INTO seats VALUES(${i})`);

const free = db.prepare("SELECT s.id FROM seats s LEFT JOIN bookings b ON b.seat = s.id WHERE b.seat IS NULL ORDER BY s.id LIMIT 10");
const seats = db.prepare("SELECT id FROM seats ORDER BY id");
const booking = db.prepare("SELECT name FROM bookings WHERE seat = ?");
const book = db.prepare("INSERT INTO bookings VALUES(?, ?)");
const payment = () => new Promise((done) => setTimeout(done, 8));

function freeSeats() {
  if (build !== "looped") return free.all().map((r) => r.id);
  const out = [];
  for (const { id } of seats.all()) if (out.length < 10 && !booking.get(id)) out.push(id);
  return out;
}

const server = http.createServer(async (req, res) => {
  const answer = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  try {
    let text = "";
    for await (const c of req) text += c;
    if (req.url === "/__reset") return db.exec("DELETE FROM bookings"), answer(200, {});
    if (req.url === "/seats") return answer(200, { free: freeSeats() });
    const seat = +req.url.match(/^\/seats\/(\d+)\/book$/)?.[1];
    if (!seat) return answer(404, {});
    if (booking.get(seat)) return answer(409, { error: "taken" });
    await payment();
    if (build === "fixed" && booking.get(seat)) return answer(409, { error: "taken" });
    book.run(seat, JSON.parse(text).name); // throws when someone else was faster
    answer(201, { seat });
  } catch (e) {
    answer(500, { error: String(e.message) });
  }
});
server.listen(+(process.argv[2] ?? 3000), "127.0.0.1", () => console.log(`bookings (${build}) on ${server.address().port}`));
