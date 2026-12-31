/**
 * check.mjs of the penguin-plugin Skill tells an Agent what its app's load came to. The hints about
 * its pages come some time after the load: the check waits for them, and where they don't come it
 * says so in their place, never that the page has nothing to mend.
 */
import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = fileURLToPath(
  new URL("../skills/penguin-plugin/scripts/check.mjs", import.meta.url),
);
/** The check's clock, two hundred times as quick: its patience of 20 s is over in a tenth of one. */
const HASTE = `data:text/javascript,${encodeURIComponent("const now = Date.now, from = now(); Date.now = () => from + (now() - from) * 200;")}`;

let server: Server | undefined;
afterEach(() => server?.close());

/** What the check says of an app whose hints are `answers`, one for each time it asks. */
async function check(answers: (string[] | null)[], { quick = false, firstMs = 0 } = {}) {
  let asked = 0;
  server = createServer((req, res) => {
    const app = {
      id: "stock",
      error: null,
      tabs: [{ key: "main" }],
      hints: [],
      pageHints: answers[Math.min(asked, answers.length - 1)],
    };
    const isList = req.url!.endsWith("/workbenches");
    if (isList) asked++;
    res.setHeader("content-type", "application/json");
    const said = JSON.stringify(isList ? { workbenches: [app] } : { agents: [{ agentId: "a" }] });
    setTimeout(() => res.end(said), isList && asked === 1 ? firstMs : 0);
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  const args = [...(quick ? ["--import", HASTE] : []), script, "a", "stock"];
  const env = {
    ...process.env,
    PENGUIN_API_URL: `http://127.0.0.1:${port}`,
    PENGUIN_API_TOKEN: "test",
    PENGUIN_PROJECT_ID: "p",
  };
  return new Promise<{ code: number; hints: string[] }>((resolve, reject) => {
    execFile(process.execPath, args, { env }, (error, out, err) => {
      if (out === "") reject(new Error(err));
      else
        resolve({
          code: typeof error?.code === "number" ? error.code : 0,
          hints: (JSON.parse(out) as { pageHints: string[] }).pageHints,
        });
    });
  });
}

describe("the check of an Agent's app", { timeout: 60_000 }, () => {
  it("waits for the hints about its page", async () => {
    const hints = ["1. ui/app.tsx:3: <button> made by hand."];
    expect(await check([null, null, hints])).toEqual({ code: 0, hints });
    server!.close();
    expect(await check([null, []])).toEqual({ code: 0, hints: [] });
  });

  it("has patience left when the load itself took long", async () => {
    // At this clock the first answer alone takes 60 s.
    const { hints } = await check([null, []], { quick: true, firstMs: 300 });
    expect(hints).toEqual([]);
  });

  it("says that they aren't ready, and how to ask again", async () => {
    const { code, hints } = await check([null], { quick: true });
    expect(code).toBe(0);
    expect(hints).toHaveLength(1);
    expect(hints[0]).toMatch(/^Not ready yet: .* Ask again in a minute: check\.mjs a stock$/);
  });
});
