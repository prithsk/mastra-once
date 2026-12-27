// Pauses a tool for approval, then has two separate server processes approve it at the same moment.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createClient } from "redis";
const run = promisify(execFile);
const redis = createClient({ url: process.env.REDIS_URL || "redis://127.0.0.1:6399" }); await redis.connect();
const trials = Number(process.argv[2] || 20), guard = process.argv[3] === "guard" ? ["guard"] : [];
let doubled = 0, total = 0;
for (let i = 0; i < trials; i++) {
  await redis.flushDb();
  const { stdout } = await run("node", [fileURLToPath(new URL("./server.js", import.meta.url)), "start"]);
  const { runId, callId } = JSON.parse(stdout.trim().split("\n").pop());
  const at = String(Date.now() + 1500);
  const out = await Promise.all([0, 1].map(() => run("node", [fileURLToPath(new URL("./server.js", import.meta.url)), "approve", runId, callId, at, ...guard])));
  const n = Number(await redis.get("refunds")); total += n; if (n > 1) doubled++;
  if (i === 0) console.log(out.map((o) => o.stdout.trim()).join(" || "));
}
console.log(`${guard.length ? "with guard" : "plain Mastra"}: ${trials} trials, ${total} refunds for ${trials} approvals, ${doubled} trials refunded twice`);
process.exit(0);
