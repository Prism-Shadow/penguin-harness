/**
 * call.mjs of the penguin-plugin Skill asks an app's handler as its page does. look.mjs --sync
 * installs and checks a package first, and doesn't look at what the check refuses.
 */
import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = (name: string) =>
  fileURLToPath(new URL(`../skills/penguin-plugin/scripts/${name}`, import.meta.url));

let server: Server | undefined;
afterEach(() => server?.close());

/** Runs a script against a server that answers with what it was asked. */
async function run(name: string, args: string[]) {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (part) => (body += part));
    req.on("end", () => {
      res.statusCode = req.url!.endsWith("/none") ? 404 : req.url!.endsWith("/broken") ? 500 : 200;
      res.end(JSON.stringify([req.method, req.url, body, req.headers["content-type"] ?? null]));
    });
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  const env = {
    ...process.env,
    PENGUIN_API_URL: `http://127.0.0.1:${port}`,
    PENGUIN_API_TOKEN: "secret-token",
    PENGUIN_PROJECT_ID: "p",
  };
  return new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile(process.execPath, [script(name), ...args], { env }, (error, out, err) =>
      resolve({ code: typeof error?.code === "number" ? error.code : 0, out, err }),
    );
  });
}

describe("the calls to an app's handler", { timeout: 60_000 }, () => {
  it("makes several in one command, by the paths the page uses", async () => {
    const { code, out } = await run("call.mjs", [
      ...["a", "stock", "GET", "records?month=12", "POST", "../api/records", '{"name":""}'],
      ...["DELETE", "none"],
    ]);
    const root = "/api/projects/p/agents/a/workbenches/stock/api";
    expect(out.trim().split("\n")).toEqual([
      `GET records?month=12 → 200 ["GET","${root}/records?month=12","",null]`,
      `POST ../api/records → 200 ["POST","${root}/records","{\\"name\\":\\"\\"}","application/json"]`,
      `DELETE none → 404 ["DELETE","${root}/none","",null]`,
    ]);
    // A refusal is an answer to read, no failure of the command.
    expect(code).toBe(0);
  });

  it("fails where the handler broke, and says how it is used", async () => {
    expect((await run("call.mjs", ["a", "stock", "GET", "broken"])).code).toBe(1);
    server!.close();
    const { code, err } = await run("call.mjs", ["a", "stock", "records"]);
    expect(code).toBe(2);
    expect(err).toContain("Usage: node call.mjs");
  });

  it("leaves a package alone that the check refuses", async () => {
    const { code, out, err } = await run("look.mjs", ["a", "stock", "--sync", "/no/such/package"]);
    expect(code).toBe(1);
    expect(err).toContain("Not looked at: the check above has to pass first.");
    expect(out + err).not.toContain("secret-token");
  });
});
