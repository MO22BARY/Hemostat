// Reports the SQLite statements of a Node server to `hemostat record --sqlite-listen :5480`:
//
//   import { report } from "./report.mjs";
//   const db = report(new DatabaseSync("app.db"));
//
// Does nothing unless HEMOSTAT_SQLITE is set to that port. Works with node:sqlite and
// better-sqlite3. Only the text you prepared is sent, never the values bound to it.
import net from "node:net";

let socket;
// Connected ahead of the first statement and again whenever a recorder comes back, because a
// report that waits for its connection arrives after the answer it belongs to.
function connect() {
  socket = net.connect(+process.env.HEMOSTAT_SQLITE, "127.0.0.1").unref();
  socket.setNoDelay(true);
  socket.on("error", () => {});
  socket.on("close", () => setTimeout(connect, 100).unref());
}
const send = (line) => { if (socket.readyState === "open") socket.write(line); };

export function report(db) {
  if (!process.env.HEMOSTAT_SQLITE) return db;
  if (!socket) connect();
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = prepare(sql);
    for (const name of ["run", "get", "all"]) {
      const original = statement[name].bind(statement);
      statement[name] = (...values) => {
        const start = process.hrtime.bigint();
        let rows = 0;
        try {
          const out = original(...values);
          rows = name === "run" ? Number(out.changes) : name === "all" ? out.length : out === undefined ? 0 : 1;
          return out;
        } finally {
          send(JSON.stringify({ sql, rows, us: Number((process.hrtime.bigint() - start) / 1000n) }) + "\n");
        }
      };
    }
    return statement;
  };
  return db;
}
