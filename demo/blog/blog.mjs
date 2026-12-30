// A blog on PostgreSQL. BLOG_BUILD=joined reads posts with their authors in one query;
// BLOG_BUILD=looped answers the same JSON with one query per post: the N+1 Hemostat should catch.
// With REDISPORT set it counts views in Redis, and BLOG_BUILD=chatty fetches every author from there
// one by one: the same mistake against a cache.
// `npm install && PGPORT=5433 node blog.mjs 3000`
import http from "node:http";
import pg from "pg";
import { createClient } from "redis";

const looped = process.env.BLOG_BUILD === "looped";
const chatty = process.env.BLOG_BUILD === "chatty";
const redis = process.env.REDISPORT && createClient({ url: `redis://127.0.0.1:${process.env.REDISPORT}`, socket: { reconnectStrategy: 50 } });
redis?.on("error", () => {});
const pool = new pg.Pool({ host: "127.0.0.1", user: "postgres", password: "postgres", database: "postgres", max: 4 });
// The recorder closes its connections when it stops; the pool opens new ones on demand.
pool.on("error", () => {});

async function posts(limit) {
  await redis?.incr("views:posts");
  if (!looped && !chatty) {
    const r = await pool.query("SELECT p.id, p.title, a.name AS author FROM posts p JOIN authors a ON a.id = p.author_id ORDER BY p.id LIMIT $1", [limit]);
    return r.rows;
  }
  const { rows } = await pool.query("SELECT id, title, author_id FROM posts ORDER BY id LIMIT $1", [limit]);
  const out = [];
  for (const p of rows) {
    const author = chatty ? await redis.get(`author:${p.author_id}`) : (await pool.query("SELECT name FROM authors WHERE id = $1", [p.author_id])).rows[0].name;
    out.push({ id: p.id, title: p.title, author });
  }
  return out;
}

if (redis) {
  await redis.connect();
  for (const a of (await pool.query("SELECT id, name FROM authors")).rows) await redis.set(`author:${a.id}`, a.name);
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://blog");
    let body;
    if (url.pathname === "/posts") body = await posts(+(url.searchParams.get("limit") ?? 10));
    else if (url.pathname === "/count") body = (await pool.query("SELECT count(*)::int AS posts FROM posts WHERE title <> 'draft'")).rows[0];
    else { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: String(e.message) }));
  }
});
server.listen(+(process.argv[2] ?? 3000), "127.0.0.1", () => console.log(`blog (${process.env.BLOG_BUILD ?? "joined"}) on ${server.address().port}`));
