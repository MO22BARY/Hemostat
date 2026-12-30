// Drives `hemostat mcp` the way an agent does, against a running shop:
//   node demo/mcp_check.mjs ./hemostat session.trace http://127.0.0.1:3900
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

const [bin, trace, target] = process.argv.slice(2);
const child = spawn(bin, ["mcp"], { stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
createInterface({ input: child.stdout }).on("line", (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
let id = 0;
const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const ask = (method, params) => new Promise((done) => { waiting.set(++id, done); send({ id, method, params }); });
const tool = async (name, args) => {
  const { result } = await ask("tools/call", { name, arguments: args });
  return { text: result.content[0].text, failed: result.isError === true };
};
const reset = () => fetch(`${target}/__reset`, { method: "POST" });

await ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } });
send({ method: "notifications/initialized" });
const { result } = await ask("tools/list", {});
assert.deepEqual(result.tools.map((t) => t.name).sort(), ["inspect_diff", "list_traces", "replay_trace", "shrink_failure"]);

assert.match((await tool("list_traces", {})).text, /session\.trace: 500 requests/);
await reset();
const replay = await tool("replay_trace", { trace_path: trace, target_url: target, ignore_fields: ["id"] });
assert.match(replay.text, /no differences/);
const shrink = await tool("shrink_failure", { trace_path: trace, target_url: target, reset_url: `${target}/__reset` });
assert.match(shrink.text, /500 requests reduced to 3/);
const run = shrink.text.match(/run_id: (\w+)/)[1];
const seq = +[...shrink.text.matchAll(/^#(\d+)/gm)].at(-1)[1];
const one = await tool("inspect_diff", { run_id: run, seq_id: seq });
assert.match(one.text, /--- live answer ---\n500/);
assert.equal((await tool("replay_trace", { trace_path: "missing.trace", target_url: target })).failed, true);
child.stdin.end();
assert.equal(await new Promise((r) => child.on("exit", r)), 0);
console.log(shrink.text);
console.log("mcp: every tool answered as expected");
