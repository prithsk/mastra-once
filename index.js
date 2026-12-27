/**
 * Run a Mastra tool call at most once across every server that shares a Redis.
 * The first caller claims `runId + toolCallId` with SET NX. Later callers wait for its result.
 */
export function once(tool, redis, { ttlMs = 24 * 60 * 60 * 1000, waitMs = 30_000, prefix = "mastra-once" } = {}) {
  const run = tool.execute;
  tool.execute = async (input, context) => {
    const runId = context?.runId;
    const toolCallId = context?.agent?.toolCallId;
    if (!runId || !toolCallId) throw new Error("mastra-once needs runId and toolCallId from the agent context");
    const key = `${prefix}:${tool.id}:${runId}:${toolCallId}`;

    const won = await redis.set(key, JSON.stringify({ state: "running" }), { NX: true, PX: ttlMs });
    if (won) {
      try {
        const value = await run(input, context);
        await redis.set(key, JSON.stringify({ state: "done", value }), { PX: ttlMs });
        return value;
      } catch (err) {
        // the side effect may already have happened, so the claim stays
        await redis.set(key, JSON.stringify({ state: "failed", message: String(err?.message ?? err) }), { PX: ttlMs });
        throw err;
      }
    }

    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const saved = JSON.parse((await redis.get(key)) ?? "null");
      if (saved?.state === "done") return saved.value;
      if (saved?.state === "failed") throw new Error(saved.message);
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`mastra-once: ${tool.id} is still running or its server stopped; it was not run again`);
  };
  return tool;
}
