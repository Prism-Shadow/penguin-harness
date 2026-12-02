import { readFileSync } from "node:fs";
import readline from "node:readline";

const fixturePath = process.env.MOCK_THREAD_FIXTURE;
const fixture = fixturePath
  ? JSON.parse(readFileSync(fixturePath, "utf8"))
  : { id: "thr_empty", turns: [] };
const simulateEmptyList = process.env.MOCK_EMPTY_LIST === "1";
const hangMethod = process.env.MOCK_HANG_METHOD ?? "";

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  if (req.id === undefined) return;
  if (hangMethod !== "" && req.method === hangMethod) {
    return;
  }

  let result = {};
  if (req.method === "initialize") {
    result = { userAgent: "codex-mock/0.172.0" };
  } else if (req.method === "thread/list") {
    result = {
      data: simulateEmptyList
        ? []
        : [{ id: fixture.id, cwd: fixture.cwd, createdAt: fixture.createdAt }],
      nextCursor: null,
    };
  } else if (req.method === "thread/read") {
    const includeTurns = req.params?.includeTurns !== false;
    result = {
      thread: includeTurns ? fixture : { ...fixture, turns: undefined },
    };
  } else if (req.method === "thread/turns/list") {
    const turns = Array.isArray(fixture.turns) ? fixture.turns : [];
    const offset = Number(req.params?.cursor ?? 0);
    const limit = Math.max(1, Number(req.params?.limit ?? 1));
    const slice = turns.slice(offset, offset + limit);
    const nextOffset = offset + slice.length;
    result = {
      turns: slice,
      nextCursor: nextOffset < turns.length ? String(nextOffset) : null,
    };
  } else if (req.method === "hooks/list") {
    result = { hooks: [] };
  }

  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: req.id, result })}\n`);
});
