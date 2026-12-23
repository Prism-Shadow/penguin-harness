/**
 * The command that a run left waiting is answered with works where it is pasted, in a terminal that
 * has none of this command's environment.
 *
 * - Given the default data root, the command is `penguin chat --resume` with the full id.
 * - Given another data root, the command sets it, quoted for the shell, whether the server was found
 *   through it or named.
 * - Given a token that is only in this command's environment, for a server on another machine or for
 *   a local address, the line says in words that it is needed, and never holds it. A token that the
 *   data root holds too needs no word.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defaultRoot } from "@prismshadow/penguin-core";
import { getMessages, ServerClient, type Connection } from "@prismshadow/penguin-server/cli";
import { answerCommand } from "../src/unasked-approval.js";

const ID = "session-2026-08-25-10-00-00-a99a0002";
const PLAIN = `penguin chat --resume ${ID}`;
const TOKEN = "pt-only-here";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-answer-command-"));
  // The default data root is the person's own: nothing here may read it.
  vi.spyOn(os, "homedir").mockReturnValue(dir);
  vi.stubEnv("PENGUIN_API_TOKEN", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const command = (conn: Partial<Connection>, language: "en" | "zh" = "en") => {
  const t = getMessages(language);
  const client = new ServerClient(
    {
      baseUrl: "http://localhost:7364",
      root: defaultRoot(),
      autoStarted: false,
      loopback: true,
      fromRoot: true,
      ...conn,
    },
    t,
  );
  return answerCommand(client, ID, t);
};

it("is the bare command on the default data root", () => {
  vi.stubEnv("PENGUIN_HOME", "/somewhere/else");
  expect(command({})).toBe(PLAIN);
  expect(command({ fromRoot: false })).toBe(`${PLAIN} --server http://localhost:7364`);
});

it.skipIf(process.platform === "win32")("sets another data root", () => {
  expect(command({ root: "/data/penguin" })).toBe(`PENGUIN_HOME=/data/penguin ${PLAIN}`);
  expect(command({ root: "/data/Ann's penguin", fromRoot: false })).toBe(
    `PENGUIN_HOME='/data/Ann'\\''s penguin' ${PLAIN} --server http://localhost:7364`,
  );
});

it("says in words that a token is needed which only this environment has", () => {
  vi.stubEnv("PENGUIN_API_TOKEN", TOKEN);
  const elsewhere = { baseUrl: "https://penguin.example.com", loopback: false, fromRoot: false };
  for (const language of ["en", "zh"] as const) {
    for (const conn of [elsewhere, { fromRoot: false }]) {
      const said = command(conn, language);
      expect(said.startsWith(`${PLAIN} --server `)).toBe(true);
      expect(said).toContain("PENGUIN_API_TOKEN");
      expect(said).not.toContain(TOKEN);
    }
  }
});

it("needs no word when the data root holds the token, as in a command that an Agent runs", () => {
  vi.stubEnv("PENGUIN_API_TOKEN", TOKEN);
  fs.writeFileSync(path.join(dir, "api-token"), `${TOKEN}\n`);
  const said = command({ root: dir, fromRoot: false });
  expect(said).not.toContain("PENGUIN_API_TOKEN");
  expect(said.endsWith(`${PLAIN} --server http://localhost:7364`)).toBe(true);
});
