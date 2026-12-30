// Lets Claude Code find and fix the shop's bug with nothing but Hemostat's MCP tools and a file
// editor, then checks the fix without it:
//   node demo/agent.mjs ./hemostat [model]
// Needs the `claude` command, signed in. One run costs a few thousand tokens.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const bin = resolve(process.argv[2] ?? "./hemostat");
const model = process.argv[3] ?? "sonnet";
const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "hemostat-agent-"));
const url = "http://127.0.0.1:3890";
const up = async () => { for (let i = 0; i < 100; i++) { try { await (await fetch(`${url}/products`)).text(); return; } catch { await new Promise((r) => setTimeout(r, 50)); } } throw new Error("the shop did not start"); };
const reset = () => fetch(`${url}/__reset`, { method: "POST" });

// The shop explains its bug in comments and holds the fix behind a switch. The agent gets neither.
const source = readFileSync(join(here, "shop.mjs"), "utf8");
const plain = source.slice(source.indexOf("import http"))
  .replace(/^const build = .*\n/m, "").replace(/^.*build === "fixed".*\n/m, "")
  .replace(/build === "renamed" \? .* : p;/, "p;").replace(" (${build})", "").replace(/ \/\/ .*/g, "");
if (/build|fixed|renamed/.test(plain)) throw new Error("the copy still gives the bug away");
writeFileSync(join(dir, "shop.mjs"), plain);
writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers: { hemostat: { command: bin, args: ["mcp"] } } }));

const shop = spawn("node", ["--watch", "shop.mjs", "3890"], { cwd: dir, stdio: "ignore" });
let failed = true;
try {
  await up();
  const recorder = spawn(bin, ["record", "--listen", ":3891", "--target", url, "--out", "session.trace"], { cwd: dir, stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 400));
  spawnSync("node", [join(here, "traffic.mjs"), "http://127.0.0.1:3891"], { stdio: "ignore" });
  recorder.kill("SIGINT");
  await new Promise((r) => recorder.on("close", r));

  const task = `Our shop service (shop.mjs in this directory, running at ${url}, restarts itself when the file changes) sometimes answers 500. A recording of the traffic is in session.trace. POST ${url}/__reset clears its state. Use the hemostat tools to find the cause, fix it in shop.mjs, and use them again to confirm the fix. Then say in at most four short sentences what was wrong and how you confirmed it.`;
  const agent = spawn("claude", ["-p", task, "--model", model, "--mcp-config", "mcp.json", "--strict-mcp-config", "--tools", "Read,Edit",
    "--allowedTools", "Read,Edit,mcp__hemostat", "--output-format", "stream-json", "--verbose"], { cwd: dir, stdio: ["ignore", "pipe", "inherit"], timeout: 280_000 });
  for await (const line of createInterface({ input: agent.stdout })) {
    const m = JSON.parse(line);
    for (const c of m.type === "assistant" ? m.message.content : []) {
      if (c.type === "tool_use") console.log(`> ${c.name.replace("mcp__hemostat__", "hemostat ")}${c.input.file_path ? " shop.mjs" : ""}`);
    }
    if (m.type === "result") console.log(`\n${m.result}`);
  }

  // The agent's word is not proof: the same recording must no longer bring a 500.
  await up();
  await reset();
  const check = spawnSync(bin, ["shrink", "session.trace", "--target", url, "--out", "none.trace"], { cwd: dir, encoding: "utf8" });
  failed = check.status !== 2 || !check.stderr.includes("nothing to shrink");
  console.log(failed ? `\nFAILED: ${check.stdout}${check.stderr}` : "\nchecked: the recording no longer brings a 500");
} finally {
  shop.kill();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
