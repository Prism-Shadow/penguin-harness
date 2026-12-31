/**
 * A repository's own Skills in `penguin run`, driven through `cli()` against the fake server.
 *
 * - Given Skills nobody answered for, the Task runs without them and one line on stderr names them
 *   and the flag; given an answer, a yes or a no, or no Skills, nothing is said.
 * - `--trust-workspace` sends the yes for the Workspace before the Session is created.
 * - Refused for the local API token (an Agent's shell has no other), it prints the sign-in hint,
 *   exits 1 and creates nothing.
 */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en");
const REPO = path.resolve("/srv/repo");
const RUN = ["run", "-m", "build it", "--workspace", REPO, "--json"];
let server: FakeServer;
let uninstall: () => void;
let stderr: string;

beforeEach(() => {
  vi.stubEnv("FORCE_COLOR", "0");
  server = new FakeServer();
  uninstall = server.install();
  stderr = "";
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const writes = () =>
  server.requests
    .filter((r) => r.method !== "GET")
    .map((r) => r.path.split("/").at(-1)!)
    .filter((name) => name === "workspace-trust" || name === "sessions");

describe("a repository's own Skills in penguin run", () => {
  it.each([
    [
      { names: ["demo", "deploy"], trusted: null },
      `${t.common.workspaceSkills(["demo", "deploy"])}\n`,
    ],
    [{ names: ["demo"], trusted: true }, ""],
    [{ names: ["demo"], trusted: false }, ""],
    [undefined, ""],
  ])("given %j, says %j", async (own, said) => {
    server.workspaceSkills = own;
    expect(await cli(RUN)).toBe(0);
    expect(stderr).toBe(said);
    expect(writes()).toEqual(["sessions"]);
    const read = server.requests.find((r) => r.path.endsWith("/skills"))!;
    expect(JSON.stringify(read)).toContain("repo");
  });

  it("agrees with --trust-workspace before the Session is created", async () => {
    server.workspaceSkills = { names: ["demo"], trusted: null };
    expect(await cli([...RUN, "--trust-workspace"])).toBe(0);
    expect(writes()).toEqual(["workspace-trust", "sessions"]);
    expect(server.requests.find((r) => r.method === "PUT")!.body).toEqual({
      workspace: REPO,
      trusted: true,
    });
    expect(server.workspaceSkills.trusted).toBe(true);
  });

  it("cannot agree with the local API token alone", async () => {
    vi.stubEnv("PENGUIN_API_TOKEN", "token");
    server.workspaceSkills = { names: ["demo"], trusted: null };
    expect(await cli([...RUN, "--trust-workspace"])).toBe(1);
    expect(stderr).toBe(`${t.common.trustSignInRequired()}\n`);
    expect(server.workspaceSkills.trusted).toBeNull();
    expect(writes()).toEqual(["workspace-trust"]);
  });
});
