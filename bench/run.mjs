// Compares `hemostat record` with mitmproxy and GoReplay on this machine, then times replay.
//   node bench/run.mjs HEMOSTAT_BINARY OHA_BINARY GOREPLAY_BINARY [--json out.json] [--only hemostat,goreplay]
// Needs docker (nginx and mitmproxy images) and ports 4000-4002 free. About two minutes.
// GoReplay comes as its release binary, because its docker image is from 2017.
//
// The tools do different jobs. Hemostat and mitmproxy sit in the path of the traffic, so they add
// latency; GoReplay copies packets off the interface, so it adds none and may miss some.
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync, mkdtempSync, rmSync, readdirSync, chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { zstdDecompressSync } from "node:zlib";
import { tmpdir, cpus, totalmem, release } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [hemostat, oha, goreplay] = process.argv.slice(2, 5).map((p) => resolve(p));
const jsonAt = process.argv.indexOf("--json");
const onlyAt = process.argv.indexOf("--only");
const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "hemostat-bench-"));
chmodSync(dir, 0o777); // the containers write here under their own user
const IMAGES = { nginx: "nginx:1.27-alpine", mitm: "mitmproxy/mitmproxy" };
const LOADS = [{ rate: 500, seconds: 3 }, { rate: 10000, seconds: 5 }];
const TRIALS = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (...a) => execFileSync("docker", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function up(port) {
  for (let i = 0; i < 100; i++) {
    try { await (await fetch(`http://127.0.0.1:${port}/`)).text(); return; } catch { await sleep(100); }
  }
  throw new Error(`nothing answers on port ${port}`);
}

/// Peak resident memory of a process and its children, in MB.
function peak(pid) {
  let kb = 0;
  for (const p of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
    try {
      const s = readFileSync(`/proc/${p}/status`, "utf8");
      if (Number(p) === pid || Number(/PPid:\s+(\d+)/.exec(s)[1]) === pid) kb += Number(/VmHWM:\s+(\d+)/.exec(s)?.[1] ?? 0);
    } catch { /* it ended */ }
  }
  return kb / 1024;
}

async function load(port, { rate, seconds }) {
  const p = spawn(oha, ["--no-tui", "-c", "50", "-q", String(rate), "--latency-correction", "-z", `${seconds}s`, "--disable-compression", "--output-format", "json", `http://127.0.0.1:${port}/products?page=1`]);
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  await new Promise((r) => p.on("close", r));
  const d = JSON.parse(out);
  return { rps: d.summary.requestsPerSec, p50: d.latencyPercentiles.p50 * 1000, p99: d.latencyPercentiles.p99 * 1000, ok: d.statusCodeDistribution["200"] ?? 0 };
}

const container = (name, args) => {
  docker("run", "-d", "--name", name, "--network", "host", ...args);
  return Number(docker("inspect", "-f", "{{.State.Pid}}", name));
};

/// Lets a tool write out what it holds, then frees its name for the next trial.
const finish = (name) => { docker("stop", "-s", "INT", "-t", "30", name); docker("rm", name); };

/// GoReplay runs as root and keeps its file to itself.
const unlock = () => docker("run", "--rm", "-v", `${dir}:/out:z`, IMAGES.nginx, "chmod", "-R", "a+rw", "/out");

const tools = {
  direct: { port: 4000, start: async () => ({ stop: async () => ({}) }) },
  hemostat: {
    port: 4001,
    start: async (file) => {
      const p = spawn(hemostat, ["record", "--listen", ":4001", "--target", "http://127.0.0.1:4000", "--out", file], { stdio: ["ignore", "ignore", "pipe"] });
      let said = "";
      p.stderr.on("data", (d) => (said += d));
      const ended = new Promise((r) => p.on("close", r));
      return { pid: p.pid, stop: async () => { p.kill("SIGINT"); await ended; return { kept: Number(/saved (\d+)/.exec(said)?.[1]) }; } };
    },
  },
  mitmproxy: {
    port: 4002,
    start: async (file) => {
      const pid = container("hemostat-bench-mitm", ["-v", `${dir}:/out:z`, IMAGES.mitm, "mitmdump", "-q", "--mode", "reverse:http://127.0.0.1:4000", "--listen-host", "127.0.0.1", "-p", "4002", "-w", `/out/${file.split("/").pop()}`]);
      return { pid, stop: async () => { finish("hemostat-bench-mitm"); return { kept: count(file, "8:response;") || count(file, "response") }; } };
    },
  },
  goreplay: {
    port: 4000,
    start: async (file) => {
      const pid = container("hemostat-bench-gor", ["--user", "root", "--cap-add", "NET_RAW", "-v", `${dir}:/out:z`, "-v", `${goreplay}:/gor:ro,z`, "--entrypoint", "/gor", IMAGES.nginx, "--input-raw", "127.0.0.1:4000", "--input-raw-track-response", "--output-file", `/out/${file.split("/").pop()}`, "--output-file-append", "--output-file-size-limit", "4gb"]);
      await sleep(1500);
      return { pid, stop: async () => { await sleep(1000); finish("hemostat-bench-gor"); unlock(); return { kept: count(file, "\n2 ") }; } };
    },
  },
};

/// How often `mark` occurs in a file.
function count(file, mark) {
  const b = readFileSync(file);
  let n = 0;
  for (let i = b.indexOf(mark); i >= 0; i = b.indexOf(mark, i + mark.length)) n++;
  return n;
}

/// Blob bytes of a trace as stored and as they were before zstd.
function packed(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  let [before, after] = [0, 0];
  for (const row of db.prepare("SELECT headers_zstd, req_body_zstd, res_headers_zstd, res_body_zstd FROM http_events").iterate()) {
    for (const b of Object.values(row)) if (b?.length) { after += b.length; before += zstdDecompressSync(b).length; }
  }
  db.close();
  return { before, after, file: statSync(file).size };
}

const timed = (cmd, args) => {
  const t = process.hrtime.bigint();
  execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"], cwd: dir });
  return Number(process.hrtime.bigint() - t) / 1e9;
};

if (onlyAt > 0) for (const n of Object.keys(tools)) if (!process.argv[onlyAt + 1].split(",").includes(n)) delete tools[n];

const results = {};
let nginx = false;
try {
  container("hemostat-bench-nginx", ["-v", `${join(here, "nginx.conf")}:/etc/nginx/nginx.conf:ro,z`, IMAGES.nginx]);
  nginx = true;
  await up(4000);
  for (const [t, trial] of Array.from({ length: TRIALS }, (_, t) => [t, t + 1])) {
    for (const [name, tool] of Object.entries(tools)) {
      for (const l of LOADS) {
        const file = join(dir, `${name}-${l.rate}-${t}.trace`);
        const run = await tool.start(file);
        await up(tool.port);
        const r = await load(tool.port, l);
        if (run.pid) r.mb = peak(run.pid);
        const { kept } = await run.stop();
        if (run.pid) { r.kept = kept; r.bytes = statSync(file).size; }
        ((results[name] ??= {})[l.rate] ??= []).push(r);
        console.error(`trial ${trial} ${name} at ${l.rate}: ${Math.round(r.rps)} rps, p50 ${r.p50.toFixed(2)} ms, p99 ${r.p99.toFixed(2)} ms, ${r.mb?.toFixed(0) ?? "-"} MB, kept ${r.kept ?? "-"} of ${r.ok}, ${r.bytes ?? "-"} bytes`);
        if (!["hemostat", "mitmproxy"].includes(name) || l.rate !== 500 || t) rmSync(file, { force: true });
      }
    }
  }
  // One request at a time against the same upstream. Hemostat also compares every answer.
  if (tools.hemostat) {
    const trace = join(dir, "hemostat-500-0.trace");
    const times = Array.from({ length: TRIALS }, () => timed(hemostat, ["replay", trace, "--target", "http://127.0.0.1:4000", "--no-latency"]));
    results.replay = { requests: results.hemostat[500][0].kept, seconds: median(times) };
    results.size = packed(trace);
  }
  if (tools.mitmproxy) {
    writeFileSync(join(dir, "empty.trace"), "");
    // Inside one container, so that starting containers is not measured.
    const script = `import subprocess, time
for _ in range(${TRIALS}):
    for f in ("empty", "mitmproxy-500-0"):
        t = time.monotonic()
        subprocess.run(["mitmdump", "-q", "-n", "-C", f"/out/{f}.trace"], check=True)
        print(time.monotonic() - t)`;
    const out = docker("run", "--rm", "--network", "host", "-v", `${dir}:/out:z`, "--entrypoint", "python3", IMAGES.mitm, "-c", script).split("\n").map(Number);
    const start = median(out.filter((_, i) => i % 2 === 0));
    const times = out.filter((_, i) => i % 2 === 1);
    results.mitmReplay = { requests: results.mitmproxy[500][0].kept, seconds: median(times) - start, start };
  }
} finally {
  for (const n of ["hemostat-bench-mitm", "hemostat-bench-gor", ...(nginx ? ["hemostat-bench-nginx"] : [])]) {
    try { docker("rm", "-f", n); } catch { /* not running */ }
  }
  rmSync(dir, { recursive: true, force: true });
}

console.log(`Machine: ${cpus()[0].model.trim()}, ${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB, Linux ${release()}. Median of ${TRIALS} runs.\n`);
for (const { rate, seconds } of LOADS) {
  console.log(`### ${rate} requests/s offered for ${seconds} s\n`);
  console.log("| | served/s | p50 ms | p99 ms | peak MB | exchanges kept | bytes per exchange |\n|---|---|---|---|---|---|---|");
  for (const name of Object.keys(tools)) {
    const rs = results[name][rate];
    const m = (f) => median(rs.map(f));
    const kept = rs[0].kept === undefined ? ["-", "-", "-"] : [m((r) => r.mb).toFixed(0), `${Math.min(100, m((r) => (100 * r.kept) / r.ok)).toFixed(2)}%`, Math.round(m((r) => r.bytes / r.kept))];
    console.log(`| ${name} | ${Math.round(m((r) => r.rps))} | ${m((r) => r.p50).toFixed(2)} | ${m((r) => r.p99).toFixed(2)} | ${kept.join(" | ")} |`);
  }
  console.log();
}
const speed = (r) => `${r.requests} requests in ${r.seconds.toFixed(2)} s, ${Math.round(r.requests / r.seconds)} per second`;
if (results.replay) console.log(`Hemostat replay, every answer compared: ${speed(results.replay)}.`);
if (results.mitmReplay) console.log(`mitmproxy client replay, nothing compared, ${results.mitmReplay.start.toFixed(1)} s of start-up not counted: ${speed(results.mitmReplay)}.`);
if (results.size) console.log(`Headers and bodies in the trace: ${results.size.before} bytes before zstd, ${results.size.after} after (${(results.size.before / results.size.after).toFixed(1)}x); the whole file is ${results.size.file}.`);
if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify(results, null, 1));
