import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert";
import { createClient } from "redis";
import { once } from "../index.js";

const redis = createClient({ url: process.env.REDIS_URL || "redis://127.0.0.1:6399" });
before(() => redis.connect());
beforeEach(() => redis.flushDb());
after(() => redis.quit());

const ctx = (runId, toolCallId) => ({ runId, agent: { toolCallId } });
const tool = (fn) => ({ id: "refund", execute: fn });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("two callers at once run the tool once and share the result", async () => {
  let runs = 0;
  const fn = async () => { runs++; await sleep(80); return { id: runs }; };
  const [a, b] = [once(tool(fn), redis), once(tool(fn), redis)];
  const res = await Promise.all([a.execute({}, ctx("r1", "c1")), b.execute({}, ctx("r1", "c1"))]);
  assert.strictEqual(runs, 1);
  assert.deepStrictEqual(res, [{ id: 1 }, { id: 1 }]);
});

test("a later repeat gets the saved result without running again", async () => {
  let runs = 0;
  const t = once(tool(async () => ++runs), redis);
  assert.strictEqual(await t.execute({}, ctx("r1", "c1")), 1);
  assert.strictEqual(await t.execute({}, ctx("r1", "c1")), 1);
});

test("the same call id in another run still runs", async () => {
  let runs = 0;
  const t = once(tool(async () => ++runs), redis);
  await t.execute({}, ctx("r1", "c1"));
  await t.execute({}, ctx("r2", "c1"));
  assert.strictEqual(runs, 2);
});

test("a tool that throws is not retried, and the second caller hears why", async () => {
  let runs = 0;
  const t = once(tool(async () => { runs++; throw new Error("card declined"); }), redis);
  await assert.rejects(t.execute({}, ctx("r1", "c1")), /card declined/);
  await assert.rejects(t.execute({}, ctx("r1", "c1")), /card declined/);
  assert.strictEqual(runs, 1);
});

test("a caller gives up without running when the first one never finishes", async () => {
  let runs = 0;
  const t = once(tool(async () => { runs++; await sleep(400); return "ok"; }), redis, { waitMs: 100 });
  const first = t.execute({}, ctx("r1", "c1"));
  await sleep(20);
  await assert.rejects(t.execute({}, ctx("r1", "c1")), /still running/);
  assert.strictEqual(await first, "ok");
  assert.strictEqual(runs, 1);
});

test("missing ids stop the call so it never runs unguarded", async () => {
  let runs = 0;
  const t = once(tool(async () => ++runs), redis);
  await assert.rejects(t.execute({}, {}), /runId and toolCallId/);
  assert.strictEqual(runs, 0);
});
