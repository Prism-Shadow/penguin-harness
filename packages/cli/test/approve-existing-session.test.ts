/**
 * `--approve` on a Session that exists (`penguin run --session`, `penguin chat --resume`), when
 * the server takes the looser mode from a person's sign-in only (403 `human_required` to the
 * local API token).
 *
 * - Given a stored sign-in, the change is sent again as that sign-in, the mode is set and the
 *   message goes out.
 * - Given none, the command names the sign-in commands and the app, exits 1, sends no message
 *   and leaves the mode.
 * - Given the command runs inside a Session, it is an Agent's: the stored sign-in is not used,
 *   and the server's own sentence is printed.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMessages, writeSession } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en");
const SESSION = "session-2026-12-28-10-00-00-a11ce001";

let server: FakeServer;
let uninstall: () => void;
let stderr: string[];
let restore: Array<{ mockRestore(): void }>;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  server.looserApprovalNeedsPerson = true;
  server.addSession({ sessionId: SESSION, approvalMode: "always-ask" });
  stderr = [];
  restore = [
    vi.spyOn(process.stdout, "write").mockImplementation(() => true),
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr.push(String(chunk));
      return true;
    }),
  ];
  fs.writeFileSync(path.join(process.env.PENGUIN_HOME!, "api-token"), "boot-token\n");
});
afterEach(() => {
  delete process.env.PENGUIN_SESSION_ID;
  for (const spy of restore) spy.mockRestore();
  uninstall();
});

const signIn = () => {
  writeSession(process.env.PENGUIN_HOME!, {
    server: "http://localhost:7399",
    userId: "admin",
    token: "login-token",
  });
  server.logins.add("login-token");
};
const session = () => server.sessions.get(SESSION)!;
const loosen = () => cli(["run", "-m", "go on", "--session", SESSION, "--approve", "allow-all"]);

describe("--approve to a looser mode on an existing Session", () => {
  it("is set as the person's stored sign-in, and the message goes out", async () => {
    signIn();
    expect(await loosen()).toBe(0);
    expect(session().approvalMode).toBe("allow-all");
    expect(session().tasks).toHaveLength(1);
  });

  it.each([
    ["run", loosen],
    ["chat", () => cli(["chat", "--resume", SESSION, "--approve", "allow-all"])],
  ])(
    "without a stored sign-in, %s says what to do, exits 1 and changes nothing",
    async (_command, start) => {
      expect(await start()).toBe(1);
      expect(stderr.join("")).toContain(t.approveSignInRequired("allow-all"));
      expect(session().approvalMode).toBe("always-ask");
      expect(session().tasks).toHaveLength(0);
    },
  );

  it("inside a Session, prints the server's sentence and never uses the stored sign-in", async () => {
    signIn();
    process.env.PENGUIN_SESSION_ID = SESSION;
    expect(await loosen()).toBe(1);
    expect(stderr.join("")).toContain("Only the signed-in user can do this");
    expect(server.requests.every((r) => r.credential?.cookie === undefined)).toBe(true);
    expect(session().approvalMode).toBe("always-ask");
    expect(session().tasks).toHaveLength(0);
  });
});
