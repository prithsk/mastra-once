// One "app server": Mastra agent on a shared Redis. Usage: node server.mjs start | approve <runId> <callId> <startAtMs> [guard]
import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { Mastra } from "@mastra/core";
import { RedisStore } from "@mastra/redis";
import { createClient } from "redis";
import { z } from "zod";

const URL_ = process.env.REDIS_URL || "redis://127.0.0.1:6399";
const [mode, runId, callId, startAt, guard] = process.argv.slice(2);
const redis = createClient({ url: URL_ }); await redis.connect();
const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };
const parts = (prompt) => prompt.some((m) => m.role === "tool")
  ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "done" }, { type: "text-end", id: "t" }, { type: "finish", finishReason: "stop", usage }]
  : [{ type: "tool-call", toolCallId: "call-1", toolName: "refund", input: '{"order":"A1"}' }, { type: "finish", finishReason: "tool-calls", usage }];
const model = { specificationVersion: "v2", provider: "scripted", modelId: "scripted", supportedUrls: {},
  async doStream({ prompt }) { return { stream: new ReadableStream({ start(c) { c.enqueue({ type: "stream-start", warnings: [] }); for (const p of parts(prompt)) c.enqueue(p); c.close(); } }) }; } };

let tool = createTool({ id: "refund", description: "refund an order", inputSchema: z.object({ order: z.string() }), requireApproval: true,
  execute: async (input, context) => {
    await redis.incr("refunds"); await new Promise((r) => setTimeout(r, 100)); return { refunded: input.order };
  } });
if (guard) { const { once } = await import("../index.js"); tool = once(tool, redis); }
const storage = new RedisStore({ id: "s", connectionString: URL_ });
const mastra = new Mastra({ agents: { a: new Agent({ id: "a", name: "a", instructions: "refund", model, tools: { refund: tool } }) }, storage, logger: false });
const agent = mastra.getAgent("a");

if (mode === "start") {
  const out = await agent.stream("refund A1");
  let id; for await (const c of out.fullStream) if (c.type === "tool-call-approval") id = c.payload.toolCallId;
  console.log(JSON.stringify({ runId: out.runId, callId: id }));
} else {
  await new Promise((r) => setTimeout(r, Number(startAt) - Date.now()));
  try {
    const s = await agent.approveToolCall({ runId, toolCallId: callId });
    for await (const c of s.fullStream) if (c.type === "tool-result") console.log("RESULT", JSON.stringify(c.payload.result));
  } catch (e) { console.log("REJECTED", e.message.slice(0, 90)); }
}
process.exit(0);
