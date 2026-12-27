# mastra-once

[![Demo of two servers approving one refund, first running it twice and then once with mastra-once](docs/demo.webp)](https://cdn.jsdelivr.net/gh/prithsk/mastra-once@5dc2474b0c/docs/demo.mp4)

[Watch the demo with sound](https://cdn.jsdelivr.net/gh/prithsk/mastra-once@5dc2474b0c/docs/demo.mp4). Sascha Ende made the music and it comes from [ende.app](https://ende.app/en) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). I trimmed it for length.

Run an approved Mastra tool call at most once, even when two servers approve it at the same moment.

## The problem

Since [#26688](https://github.com/mastra-ai/mastra/pull/26688), Mastra claims a suspended tool call in storage so a double approval runs it once. That claim needs a store where `supportsConcurrentUpdates()` is true. `@mastra/redis` reports false, so duplicates are only blocked inside one process. Mastra logs a warning that says so.

With two server processes on one Redis, `@mastra/core@1.91.0` and `@mastra/redis@1.5.0`:

| 30 trials, one refund approved by two servers at once | refunds | trials refunded twice |
|---|---|---|
| Mastra alone | 60 | 30 |
| with `once()` | 30 | 0 |

The same test on `LibSQLStore`, which does support the claim, gave 30 refunds and no doubles.

## Use

```js
import { createClient } from "redis";
import { once } from "mastra-once";

const redis = createClient({ url: process.env.REDIS_URL });
await redis.connect();

const safeRefund = once(refundTool, redis); // then pass safeRefund to your Agent
```

The first caller claims `tool id + runId + toolCallId` with `SET NX`. Other callers wait and get the same result.

## Limits

- It is at most once, not exactly once. If a server dies mid-call, the tool is not run again. Check the outside system before you retry by hand.
- A tool that throws is not retried, because its side effect may already have happened.
- The tool needs the agent context (`runId` and `agent.toolCallId`). Calls without it are refused.
- Results must survive `JSON.stringify`.
- Claims expire after 24 hours (`ttlMs`). Waiting callers give up after 30 seconds (`waitMs`).
- `once()` changes the tool you pass in.
- The race was measured with two processes on one machine and a scripted model.

## Check it yourself

You need Redis on `127.0.0.1:6399`, or set `REDIS_URL`. The tests and the demo clear that database, so use a throwaway one.

```
docker run --rm -p 6399:6379 redis
npm install
npm test
npm run race
```
