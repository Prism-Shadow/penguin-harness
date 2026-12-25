/**
 * `penguin org` wiring, driven through `cli()` in-process against the fake server's
 * organization routes: list / overview / chart rendering, creation, hiring (both forms
 * and the exclusivity rule), the calendar writer, the ticket writes (their bodies, and
 * the caller identity taken from the control environment), the channel family with its
 * membership rules, finance, the --org-id default and --json output.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  carriedClaims,
  checkClaims,
  sessionScope,
} from "@prismshadow/penguin-server/session-scope";
import { cli } from "../src/index.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en");

/** The control environment a desk or ticket session carries: every test starts without it and restores what was there. */
const ENV_KEYS = ["PENGUIN_ORG_ID", "PENGUIN_AGENT_ID", "PENGUIN_SESSION_ID", "PENGUIN_PROJECT_ID"];
const saved = new Map<string, string | undefined>();

/** The desk session the CLI is assumed to run inside when PENGUIN_SESSION_ID is set below. */
const DESK_SESSION = "session-2026-09-02-10-00-00-de5c0001";

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  server = new FakeServer();
  uninstall = server.install();
  server.addOrg({ orgId: "acme", name: "Acme", mission: "Ship the site" });
  process.env.PENGUIN_ORG_ID = "acme";
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const out = () => stdout.join("");
const err = () => stderr.join("");
/** The most recent recorded request of `method` whose path ends with `suffix`. */
const lastRequest = (method: string, suffix: string) =>
  server.requests.findLast((r) => r.method === method && r.path.endsWith(suffix));
const org = () => server.orgs.get("acme")!;
/** The body of the last run of Action `key` (company-proposals' `…/actions/<key>/runs`). */
const lastAction = (key: string) => lastRequest("POST", `/actions/${key}/runs`)?.body;
/** A run's body as the CLI sends it from the desk session: the subject, the parameters, its identity. */
const fromDesk = (subject: string, params: Record<string, unknown>) => ({
  subject,
  params,
  via: "cli",
  sessionId: DESK_SESSION,
  agentId: "dev1",
});

describe("penguin org ls / show / chart", () => {
  it("ls lists organizations with counts and spend; --json prints the response", async () => {
    server.addEmployee("acme", {
      agentId: "dev1",
      title: "Developer",
      state: "running",
      spend: { own: 1.5, cumulative: 1.5 },
    });
    server.addTicket("acme", {
      ticketId: "2026-09-02-site",
      title: "Build the site",
      status: "in_progress",
      blocked: "waiting for keys",
    });
    org().spend = { period: "2026-09", cost: 1.5, budget: 50, ratio: 0.03 };
    expect(await cli(["org", "ls"])).toBe(0);
    const text = out();
    expect(text).toContain("acme");
    expect(text).toContain("Acme");
    expect(text).toContain("active");
    expect(text).toContain("$1.50 / $50.00 (3%)");

    stdout.length = 0;
    expect(await cli(["org", "ls", "--json"])).toBe(0);
    const parsed = JSON.parse(out()) as { organizations: Array<Record<string, unknown>> };
    expect(parsed.organizations[0]).toMatchObject({
      orgId: "acme",
      employeeCount: 2,
      runningCount: 1,
      openTickets: 1,
      blockedTickets: 1,
    });
  });

  it("ls prints the empty line when the project has no organization", async () => {
    server.orgs.clear();
    expect(await cli(["org", "ls"])).toBe(0);
    expect(out()).toBe(`${t.org.empty("default_project")}\n`);
  });

  it("show prints the overview: identity, mission, people, board, spend, pending", async () => {
    server.addEmployee("acme", { agentId: "dev1", title: "Developer", state: "running" });
    server.addTicket("acme", { ticketId: "2026-09-02-site", title: "Site", status: "review" });
    server.addTicket("acme", { ticketId: "2026-09-02-docs", title: "Docs", blocked: "waiting" });
    expect(await cli(["org", "show"])).toBe(0);
    const text = out();
    expect(text).toContain("Acme (acme) — active");
    expect(text).toContain("Mission: Ship the site");
    expect(text).toContain(t.org.showLanguage("en"));
    expect(text).toContain(t.org.showEmployees(2, 1, 0));
    expect(text).toContain("proposed 1, in_progress 0, review 1, done 0, rejected 0 (1 blocked)");
    expect(text).toMatch(/Spend \(2026-09\): \$0$/m);
    expect(text).toContain(t.org.showPending(0, 1, 0));

    stdout.length = 0;
    expect(await cli(["org", "show", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ orgId: "acme", board: { review: 1, proposed: 1 } });
  });

  it("chart renders the reporting tree indented by depth, with state, spend and budget", async () => {
    server.addEmployee("acme", {
      agentId: "hr",
      title: "HR",
      budget: 20,
      spend: { own: 2, cumulative: 8, ratio: 0.4 },
    });
    server.addEmployee("acme", {
      agentId: "dev1",
      title: "Developer",
      reportsTo: "hr",
      state: "running",
      spend: { own: 6, cumulative: 6 },
    });
    server.addEmployee("acme", {
      agentId: "ghost",
      title: "Contractor",
      reportsTo: "nobody",
      invalid: "missing Agent",
    });
    expect(await cli(["org", "chart"])).toBe(0);
    const lines = out().split("\n");
    const row = (id: string) => lines.find((l) => l.trimStart().startsWith(`${id} `))!;
    expect(row("ceo").startsWith("ceo ")).toBe(true);
    expect(row("hr").startsWith("  hr ")).toBe(true);
    expect(row("dev1").startsWith("    dev1 ")).toBe(true);
    expect(row("hr")).toContain("$2.00");
    expect(row("hr")).toContain("$8.00");
    expect(row("hr")).toContain("$20.00 (40%)");
    expect(row("dev1")).toContain("running");
    // An employee whose manager is not in the tree is listed at the root with its reason, not dropped.
    expect(row("ghost").startsWith("ghost ")).toBe(true);
    expect(row("ghost")).toContain("invalid: missing Agent");

    stdout.length = 0;
    expect(await cli(["org", "chart", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ ceoAgentId: "ceo" });
  });
});

describe("penguin org create", () => {
  it("posts the definition and prints the org id with the CEO's desk session id", async () => {
    expect(
      await cli([
        "org",
        "create",
        "--org-id",
        "beta",
        "--mission",
        "Make widgets",
        "--name",
        "Beta Inc",
      ]),
    ).toBe(0);
    // --ceo-budget defaults to 100: the CEO's chart entry is the whole company's budget,
    // so a new organization is capped rather than unbounded.
    expect(lastRequest("POST", "/organizations")?.body).toEqual({
      orgId: "beta",
      mission: "Make widgets",
      name: "Beta Inc",
      ceoBudget: 100,
    });
    const beta = server.orgs.get("beta")!;
    expect(beta.employees.find((e) => e.agentId === "ceo")?.budget).toBe(100);
    expect(beta.ceoDeskSessionId).toBeDefined();
    expect(out()).toBe(`${t.org.created("beta", beta.ceoDeskSessionId)}\n`);

    stdout.length = 0;
    expect(await cli(["org", "create", "--org-id", "gamma", "--mission", "m", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ orgId: "gamma", mission: "m", employeeCount: 1 });
  });

  it("--ceo-budget sets the CEO's budget; a negative amount is refused before any request", async () => {
    expect(
      await cli(["org", "create", "--org-id", "beta", "--mission", "m", "--ceo-budget", "250.5"]),
    ).toBe(0);
    expect(lastRequest("POST", "/organizations")?.body).toMatchObject({ ceoBudget: 250.5 });
    expect(server.orgs.get("beta")!.employees.find((e) => e.agentId === "ceo")?.budget).toBe(250.5);

    stdout.length = 0;
    for (const bad of ["-1", "many"]) {
      expect(
        await cli(["org", "create", "--org-id", "delta", "--mission", "m", "--ceo-budget", bad]),
      ).toBe(1);
      expect(server.orgs.has("delta")).toBe(false);
    }
    expect(err()).toContain(t.org.budgetInvalid("--ceo-budget", "many"));
  });

  it("--language overrides the language the mission would give; a value that is neither is refused", async () => {
    expect(
      await cli(["org", "create", "--org-id", "beta", "--mission", "m", "--language", "zh"]),
    ).toBe(0);
    expect(lastRequest("POST", "/organizations")?.body).toMatchObject({ language: "zh" });
    // Omitted, the field is not sent at all: the server detects it from the mission.
    expect(await cli(["org", "create", "--org-id", "gamma", "--mission", "m"])).toBe(0);
    expect(lastRequest("POST", "/organizations")?.body).not.toHaveProperty("language");

    expect(
      await cli(["org", "create", "--org-id", "delta", "--mission", "m", "--language", "fr"]),
    ).toBe(1);
    expect(err()).toContain(t.org.languageInvalid("fr"));
    expect(server.orgs.has("delta")).toBe(false);
  });

  it("create's --org-id names the organization to create; PENGUIN_ORG_ID never fills it in", async () => {
    expect(await cli(["org", "create", "--mission", "m"])).toBe(1);
    expect(err()).toContain("--org-id");
    expect(server.requests.some((r) => r.method === "POST")).toBe(false);
  });
});

describe("penguin org hire / employee set / leave", () => {
  it("hire --agent-id employs an existing Agent; the body carries title, manager, workspace, budget and duties", async () => {
    server.agents.push({
      agentId: "dev1",
      name: "Dev One",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    });
    expect(
      await cli([
        "org",
        "hire",
        "--agent-id",
        "dev1",
        "--title",
        "Developer",
        "--reports-to",
        "ceo",
        "--workspace",
        "site",
        "--budget",
        "20",
        "--duties",
        "Builds things",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/employees")?.body).toEqual({
      agentId: "dev1",
      title: "Developer",
      reportsTo: "ceo",
      workspace: "site",
      budget: 20,
      duties: "Builds things",
    });
    expect(out()).toBe(`${t.org.hired("dev1", "Developer", "ceo")}\n`);
  });

  it("hire --new-agent creates the Agent: name, description and --skills become newAgent.plugins", async () => {
    expect(
      await cli([
        "org",
        "hire",
        "--new-agent",
        "writer",
        "--name",
        "Writer",
        "--description",
        "Writes docs",
        "--skills",
        "agent-company, humanizer",
        "--title",
        "Writer",
        "--reports-to",
        "ceo",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/employees")?.body).toEqual({
      newAgent: {
        agentId: "writer",
        name: "Writer",
        description: "Writes docs",
        plugins: ["agent-company", "humanizer"],
      },
      title: "Writer",
      reportsTo: "ceo",
    });
    expect(server.agents.some((a) => a.agentId === "writer")).toBe(true);
    expect(org().employees.some((e) => e.agentId === "writer")).toBe(true);
  });

  it("hire takes exactly one of --agent-id and --new-agent; the new-Agent fields and a bad budget are refused locally", async () => {
    const base = ["org", "hire", "--title", "T", "--reports-to", "ceo"];
    expect(await cli([...base, "--agent-id", "a", "--new-agent", "b"])).toBe(1);
    expect(err()).toContain("--new-agent");
    expect(await cli(base)).toBe(1);
    expect(await cli([...base, "--agent-id", "a", "--skills", "x"])).toBe(1);
    expect(await cli([...base, "--agent-id", "a", "--budget", "-1"])).toBe(1);
    expect(server.requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("employee set PATCHes the given fields (the model as a pair); nothing to set is refused", async () => {
    server.addEmployee("acme", { agentId: "dev1", title: "Developer" });
    expect(
      await cli([
        "org",
        "employee",
        "set",
        "dev1",
        "--title",
        "Senior Developer",
        "--budget",
        "30",
        "--model-id",
        "m1",
        "--provider",
        "p1",
      ]),
    ).toBe(0);
    expect(lastRequest("PATCH", "/employees/dev1")?.body).toEqual({
      title: "Senior Developer",
      budget: 30,
      model: { provider: "p1", modelId: "m1" },
    });
    expect(out()).toBe(`${t.org.employeeUpdated("dev1")}\n`);
    expect(await cli(["org", "employee", "set", "dev1", "--model-id", "m1"])).toBe(1);
    expect(await cli(["org", "employee", "set", "dev1"])).toBe(1);
    expect(err()).toContain(t.org.nothingToSet());
  });

  it("employee avatar PUTs a file as a data URL, defaults to PENGUIN_AGENT_ID, and --clear sends null", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-avatar-"));
    try {
      const png = Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        Buffer.from("IHDR-and-the-rest"),
      ]);
      const file = path.join(dir, "me.png");
      fs.writeFileSync(file, png);
      // Inside a desk session the employee is the caller: an Agent setting its own picture.
      process.env.PENGUIN_AGENT_ID = "dev1";
      expect(await cli(["org", "employee", "avatar", "--file", file])).toBe(0);
      expect(lastRequest("PUT", "/employees/dev1/avatar")?.body).toEqual({
        avatar: `data:image/png;base64,${png.toString("base64")}`,
      });
      expect(out()).toBe(`${t.org.avatarSet("dev1")}\n`);

      stdout.length = 0;
      expect(await cli(["org", "employee", "avatar", "dev1", "--clear"])).toBe(0);
      expect(lastRequest("PUT", "/employees/dev1/avatar")?.body).toEqual({ avatar: null });
      expect(out()).toBe(`${t.org.avatarCleared("dev1")}\n`);

      // Refused locally, before any request: not an image, too large, both or neither flag.
      const puts = () => server.requests.filter((r) => r.method === "PUT").length;
      const before = puts();
      const text = path.join(dir, "note.txt");
      fs.writeFileSync(text, "hello");
      expect(await cli(["org", "employee", "avatar", "--file", text])).toBe(1);
      expect(err()).toContain(t.org.avatarFormat(text));
      const big = path.join(dir, "big.png");
      fs.writeFileSync(big, Buffer.concat([png, Buffer.alloc(200 * 1024)]));
      expect(await cli(["org", "employee", "avatar", "--file", big])).toBe(1);
      expect(err()).toContain("256×256");
      expect(await cli(["org", "employee", "avatar", "--file", file, "--clear"])).toBe(1);
      expect(await cli(["org", "employee", "avatar"])).toBe(1);
      expect(err()).toContain(t.org.avatarNeedsOne());
      delete process.env.PENGUIN_AGENT_ID;
      expect(await cli(["org", "employee", "avatar", "--clear"])).toBe(1);
      expect(err()).toContain(t.org.avatarNoAgent());
      expect(puts()).toBe(before);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leave DELETEs the employee; the server's refusal for the CEO surfaces verbatim", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    expect(await cli(["org", "leave", "dev1"])).toBe(0);
    expect(lastRequest("DELETE", "/employees/dev1")).toBeDefined();
    expect(org().employees.some((e) => e.agentId === "dev1")).toBe(false);
    expect(out()).toBe(`${t.org.left("dev1")}\n`);
    expect(await cli(["org", "leave", "ceo"])).toBe(1);
    expect(err()).toContain("409");
  });
});

describe("penguin org desk", () => {
  it("show defaults the employee to PENGUIN_AGENT_ID and opens the desk when there is none; renew POSTs a fresh one", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    process.env.PENGUIN_AGENT_ID = "dev1";
    expect(await cli(["org", "desk", "show"])).toBe(0);
    expect(lastRequest("GET", "/employees/dev1/desk")).toBeDefined();
    const first = String(org().desks.get("dev1")!.sessionId);
    expect(out()).toContain(first);

    stdout.length = 0;
    expect(await cli(["org", "desk", "renew", "dev1", "--json"])).toBe(0);
    expect(lastRequest("POST", "/employees/dev1/desk")).toBeDefined();
    const renewed = JSON.parse(out()) as { sessionId: string; created: boolean };
    expect(renewed.created).toBe(true);
    expect(renewed.sessionId).not.toBe(first);
  });
});

describe("penguin org calendar", () => {
  beforeEach(() => {
    server.addEmployee("acme", { agentId: "dev1" });
    process.env.PENGUIN_AGENT_ID = "dev1";
  });

  it("add posts the event under the calling employee, enabled, with --start-at now resolved to the current instant", async () => {
    const before = Date.now();
    expect(
      await cli([
        "org",
        "calendar",
        "add",
        "standup",
        "--prompt",
        "check the board",
        "--start-at",
        "now",
        "--period",
        "1d",
        "--title",
        "Standup",
      ]),
    ).toBe(0);
    const body = lastRequest("POST", "/calendar")?.body as { startAt: string };
    expect(body).toMatchObject({
      agentId: "dev1",
      callerAgentId: "dev1",
      name: "standup",
      enabled: true,
      prompt: "check the board",
      period: "1d",
      title: "Standup",
    });
    const ms = Date.parse(body.startAt);
    expect(ms).toBeGreaterThanOrEqual(before - 1000);
    expect(ms).toBeLessThanOrEqual(Date.now() + 1000);
    expect(out()).toContain("dev1/standup");
  });

  it("prints the rota advice the write answered with, under the written line", async () => {
    org().calendarWarnings = [
      "`acme_hr/hr-audit` also fires at 10:00; give every employee its own minute.",
    ];
    expect(
      await cli([
        "org",
        "calendar",
        "add",
        "standup",
        "--prompt",
        "p",
        "--start-at",
        "2026-09-08T10:00:00.000Z",
        "--period",
        "1d",
      ]),
    ).toBe(0);
    expect(out()).toBe(
      [
        t.org.calendarWritten("dev1", "standup", t.schedule.enabled(), "2026-09-08T10:00:00.000Z"),
        t.org.calendarWarning(
          "`acme_hr/hr-audit` also fires at 10:00; give every employee its own minute.",
        ),
        "",
      ].join("\n"),
    );

    // --json hands the warnings on as the server returned them.
    stdout.length = 0;
    expect(
      await cli([
        "org",
        "calendar",
        "update",
        "standup",
        "--start-at",
        "2026-09-08T11:00:00.000Z",
        "--json",
      ]),
    ).toBe(0);
    expect((JSON.parse(out()) as { warnings: string[] }).warnings).toEqual(org().calendarWarnings);
  });

  it("--disabled opts out of the enabled default; --agent-id overrides the environment", async () => {
    server.addEmployee("acme", { agentId: "hr" });
    expect(
      await cli([
        "org",
        "calendar",
        "add",
        "weekly",
        "--agent-id",
        "hr",
        "--prompt",
        "p",
        "--start-at",
        "2026-09-08T09:00:00.000Z",
        "--disabled",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/calendar")?.body).toMatchObject({ agentId: "hr", enabled: false });
  });

  it("update is read-modify-write, ls lists all or one employee's events, rm deletes", async () => {
    await cli([
      "org",
      "calendar",
      "add",
      "standup",
      "--prompt",
      "original",
      "--start-at",
      "2026-09-08T09:00:00.000Z",
      "--period",
      "1d",
    ]);
    stdout.length = 0;
    expect(
      await cli(["org", "calendar", "update", "standup", "--period", "12h", "--disable"]),
    ).toBe(0);
    expect(lastRequest("PUT", "/calendar/dev1/standup")?.body).toEqual({
      enabled: false,
      prompt: "original",
      startAt: "2026-09-08T09:00:00.000Z",
      period: "12h",
      agentId: "dev1",
    });
    expect(await cli(["org", "calendar", "update", "standup", "--enable", "--disable"])).toBe(1);

    stdout.length = 0;
    expect(await cli(["org", "calendar", "ls"])).toBe(0);
    expect(out()).toContain("standup");
    expect(out()).toContain(t.schedule.disabled());
    stdout.length = 0;
    expect(await cli(["org", "calendar", "ls", "--agent-id", "ceo"])).toBe(0);
    expect(out()).toBe(`${t.org.calendarEmpty()}\n`);

    expect(await cli(["org", "calendar", "rm", "standup"])).toBe(0);
    expect(lastRequest("DELETE", "/calendar/dev1/standup")).toBeDefined();
    expect(await cli(["org", "calendar", "rm", "standup"])).toBe(1);
    expect(err()).toContain("calendar_event_not_found");
  });
});

describe("penguin org ticket (writes carry the calling session)", () => {
  beforeEach(() => {
    server.addEmployee("acme", { agentId: "dev1", title: "Developer" });
    // The CLI runs inside dev1's desk session: the control environment names it.
    server.addSession({ sessionId: DESK_SESSION, agentId: "dev1" });
    process.env.PENGUIN_SESSION_ID = DESK_SESSION;
    process.env.PENGUIN_AGENT_ID = "dev1";
  });

  it("create posts goal, criteria, owner, parent, notify list, priority and due, attributed to the session", async () => {
    server.addTicket("acme", { ticketId: "2026-09-01-plan", title: "Plan" });
    expect(
      await cli([
        "org",
        "ticket",
        "create",
        "--title",
        "Build the site",
        "--goal",
        "A landing page",
        "--criteria",
        "It renders",
        "--owner",
        "agent:dev1",
        "--parent",
        "2026-09-01-plan",
        "--notify",
        "agent:ceo,user:admin",
        "--priority",
        "P0",
        "--due",
        "2026-09-10",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/tickets")?.body).toEqual({
      title: "Build the site",
      goal: "A landing page",
      acceptanceCriteria: "It renders",
      owner: "agent:dev1",
      parent: "2026-09-01-plan",
      notify: ["agent:ceo", "user:admin"],
      priority: "P0",
      due: "2026-09-10",
      sessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(out()).toBe(`${t.org.ticketCreated("ticket-2026-09-02-build-the-site", "proposed")}\n`);
    // The file records the session's employee, not the token's user; the owner it was filed
    // for is the one it names, and filing for someone else is an `assigned` history entry.
    expect(org().tickets.get("ticket-2026-09-02-build-the-site")).toMatchObject({
      owner: "agent:dev1",
    });
    expect(
      (org().tickets.get("ticket-2026-09-02-build-the-site")!.history as Array<{ by: string }>)[0],
    ).toMatchObject({ by: "agent:dev1", action: "created" });
  });

  it("create names the ticket id's words with --slug when the title carries none", async () => {
    expect(
      await cli([
        "org",
        "ticket",
        "create",
        "--title",
        "上线站点",
        "--goal",
        "把站点发出去",
        "--slug",
        "launch-the-site",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/tickets")?.body).toMatchObject({ slug: "launch-the-site" });
    expect(org().tickets.has("ticket-2026-09-02-launch-the-site")).toBe(true);
  });

  it("create takes the whole body from --body-file; --goal with it, --criteria without it and a bad priority are refused", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-org-test-"));
    const file = path.join(dir, "ticket.md");
    // A sectioned body goes over as written: the server splits it into the ticket's sections,
    // so the CLI must neither fold it into --goal nor drop the criteria.
    const sectioned = "## Goal\nFrom a file\n\n## Acceptance criteria\n- It is read back\n";
    fs.writeFileSync(file, sectioned);
    try {
      expect(await cli(["org", "ticket", "create", "--title", "Docs", "--body-file", file])).toBe(
        0,
      );
      const sent = lastRequest("POST", "/tickets")?.body;
      expect(sent).toMatchObject({ title: "Docs", body: sectioned });
      expect(sent).not.toHaveProperty("goal");
      expect(sent).not.toHaveProperty("acceptanceCriteria");
      const create = ["org", "ticket", "create", "--title", "Docs"];
      expect(await cli([...create, "--goal", "g", "--body-file", file])).toBe(1);
      expect(await cli([...create, "--criteria", "c", "--body-file", file])).toBe(1);
      expect(await cli([...create, "--goal", "g", "--priority", "P9"])).toBe(1);
      expect(await cli([...create, "--body-file", path.join(dir, "missing.md")])).toBe(1);
      expect(server.requests.filter((r) => r.method === "POST")).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("move / assign / block / unblock / progress send their bodies with the caller's identity", async () => {
    server.addTicket("acme", { ticketId: "2026-09-02-site", title: "Site", owner: "agent:dev1" });
    expect(await cli(["org", "ticket", "move", "2026-09-02-site", "--to", "in_progress"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/move")?.body).toEqual({
      status: "in_progress",
      sessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(out()).toBe(`${t.org.ticketMoved("2026-09-02-site", "in_progress")}\n`);
    expect(await cli(["org", "ticket", "move", "2026-09-02-site", "--to", "bogus"])).toBe(1);
    expect(err()).toContain("bogus");
    // Moving into rejected needs a reason: the server's rule, surfacing verbatim.
    expect(await cli(["org", "ticket", "move", "2026-09-02-site", "--to", "rejected"])).toBe(1);
    expect(err()).toContain("reason");

    stdout.length = 0;
    expect(await cli(["org", "ticket", "assign", "2026-09-02-site", "--owner", "agent:ceo"])).toBe(
      0,
    );
    expect(lastRequest("PUT", "/tickets/2026-09-02-site")?.body).toEqual({
      owner: "agent:ceo",
      sessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(out()).toBe(`${t.org.ticketAssigned("2026-09-02-site", "agent:ceo")}\n`);

    stdout.length = 0;
    expect(
      await cli([
        "org",
        "ticket",
        "block",
        "2026-09-02-site",
        "--reason",
        "waiting for keys",
        "--by",
        "user:admin",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/block")?.body).toEqual({
      reason: "waiting for keys",
      by: "user:admin",
      sessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(out()).toBe(`${t.org.ticketBlocked("2026-09-02-site")}\n`);
    expect(org().tickets.get("2026-09-02-site")).toMatchObject({
      blocked: "waiting for keys",
      blockedBy: "user:admin",
    });

    stdout.length = 0;
    expect(await cli(["org", "ticket", "unblock", "2026-09-02-site"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/unblock")?.body).toEqual({
      sessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(org().tickets.get("2026-09-02-site")!.blocked).toBeUndefined();
    expect(out()).toBe(`${t.org.ticketUnblocked("2026-09-02-site")}\n`);

    stdout.length = 0;
    expect(await cli(["org", "ticket", "progress", "2026-09-02-site", "-m", "half done"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/progress")?.body).toEqual({
      text: "half done",
      sessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(out()).toBe(`${t.org.progressRecorded("2026-09-02-site")}\n`);
    // The section is prose; who wrote it is the history entry beside it.
    expect(org().tickets.get("2026-09-02-site")!.progress).toEqual(["half done"]);
    expect(
      (org().tickets.get("2026-09-02-site")!.history as Array<{ by: string }>).at(-1),
    ).toMatchObject({ by: "agent:dev1", action: "progress", note: "half done" });
  });

  it("outside a session and outside an Agent the writes carry no identity", async () => {
    delete process.env.PENGUIN_SESSION_ID;
    delete process.env.PENGUIN_AGENT_ID;
    server.addTicket("acme", { ticketId: "2026-09-02-site", title: "Site" });
    expect(await cli(["org", "ticket", "progress", "2026-09-02-site", "-m", "note"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/progress")?.body).toEqual({
      text: "note",
    });
    expect(await cli(["org", "ticket", "unblock", "2026-09-02-site"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/unblock")?.body).toEqual({});
  });

  it("start runs the ticket session as PENGUIN_AGENT_ID, carries the calling session, and prints the bare session id (--json: {sessionId})", async () => {
    server.addTicket("acme", { ticketId: "2026-09-02-site", title: "Site", owner: "agent:ceo" });
    expect(
      await cli([
        "org",
        "ticket",
        "start",
        "2026-09-02-site",
        "-m",
        "start with the header",
        "--workspace",
        "site",
      ]),
    ).toBe(0);
    // The calling session rides along: it is what tells the server which employee is asking,
    // and only a ticket's owner may start its sessions.
    expect(lastRequest("POST", "/tickets/2026-09-02-site/start")?.body).toEqual({
      agentId: "dev1",
      message: "start with the header",
      workspace: "site",
      sessionId: DESK_SESSION,
    });
    const sessions = org().tickets.get("2026-09-02-site")!.sessions as string[];
    expect(sessions).toHaveLength(1);
    expect(out()).toBe(`${sessions[0]}\n`);
    expect(server.sessions.get(sessions[0]!)?.agentId).toBe("dev1");

    // --agent-id wins over the environment: the owner enlisting a colleague on its own ticket.
    stdout.length = 0;
    expect(await cli(["org", "ticket", "start", "2026-09-02-site", "--agent-id", "ceo"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/start")?.body).toEqual({
      agentId: "ceo",
      sessionId: DESK_SESSION,
    });

    // Outside a session the body names neither employee nor session: the server picks the owner.
    delete process.env.PENGUIN_AGENT_ID;
    delete process.env.PENGUIN_SESSION_ID;
    stdout.length = 0;
    expect(await cli(["org", "ticket", "start", "2026-09-02-site", "--json"])).toBe(0);
    expect(lastRequest("POST", "/tickets/2026-09-02-site/start")?.body).toEqual({});
    expect(sessions).toHaveLength(3);
    expect(JSON.parse(out())).toEqual({ sessionId: sessions[2] });
    expect(server.sessions.get(sessions[2]!)?.agentId).toBe("ceo");
  });

  it("attach defaults to the calling session, resolves a fragment, and needs one of the two", async () => {
    server.addTicket("acme", { ticketId: "2026-09-02-site", title: "Site" });
    expect(await cli(["org", "ticket", "attach", "2026-09-02-site"])).toBe(0);
    // `sessionId` is the Session to attach; `callerSessionId` and the Agent id say who attached it.
    expect(lastRequest("POST", "/tickets/2026-09-02-site/attach")?.body).toEqual({
      sessionId: DESK_SESSION,
      callerSessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(out()).toBe(`${t.org.ticketAttached("2026-09-02-site", DESK_SESSION)}\n`);

    server.addSession({ sessionId: "session-2026-09-02-10-00-00-abcd0002", agentId: "dev1" });
    expect(await cli(["org", "ticket", "attach", "2026-09-02-site", "--session", "abcd0002"])).toBe(
      0,
    );
    expect(lastRequest("POST", "/tickets/2026-09-02-site/attach")?.body).toEqual({
      sessionId: "session-2026-09-02-10-00-00-abcd0002",
      callerSessionId: DESK_SESSION,
      agentId: "dev1",
    });
    expect(org().tickets.get("2026-09-02-site")!.sessions).toEqual([
      DESK_SESSION,
      "session-2026-09-02-10-00-00-abcd0002",
    ]);

    delete process.env.PENGUIN_SESSION_ID;
    expect(await cli(["org", "ticket", "attach", "2026-09-02-site"])).toBe(1);
    expect(err()).toContain("--session");
  });

  it("ls filters locally by column, owner and blocked state; show prints fields, prose and history", async () => {
    server.addTicket("acme", {
      ticketId: "2026-09-02-site",
      title: "Site",
      status: "in_progress",
      owner: "agent:dev1",
      priority: "P0",
      sessions: [DESK_SESSION],
      history: [{ at: "2026-09-02T10:00:00Z", by: "agent:dev1", action: "created" }],
      progress: ["scaffolded the site"],
      running: true,
      cost: 0.12,
      rolledUpCost: 0.3,
    });
    server.addTicket("acme", {
      ticketId: "2026-09-02-docs",
      title: "Docs",
      owner: "agent:ceo",
      blocked: "waiting",
      blockedBy: "user:admin",
    });
    server.addTicket("acme", { ticketId: "2026-09-01-old", title: "Old", status: "done" });
    expect(await cli(["org", "ticket", "ls"])).toBe(0);
    let text = out();
    expect(text).toContain("2026-09-02-site");
    expect(text).toContain("2026-09-02-docs");
    expect(text).toContain("2026-09-01-old");
    expect(text).toContain("blocked");

    stdout.length = 0;
    expect(await cli(["org", "ticket", "ls", "--status", "in_progress"])).toBe(0);
    text = out();
    expect(text).toContain("2026-09-02-site");
    expect(text).not.toContain("2026-09-02-docs");

    stdout.length = 0;
    expect(await cli(["org", "ticket", "ls", "--blocked", "--json"])).toBe(0);
    const parsed = JSON.parse(out()) as { tickets: Array<{ ticketId: string }> };
    expect(parsed.tickets.map((x) => x.ticketId)).toEqual(["2026-09-02-docs"]);

    stdout.length = 0;
    expect(await cli(["org", "ticket", "ls", "--owner", "agent:ceo", "--status", "done"])).toBe(0);
    expect(out()).toBe(`${t.org.ticketsEmpty()}\n`);
    expect(await cli(["org", "ticket", "ls", "--status", "bogus"])).toBe(1);

    stdout.length = 0;
    expect(await cli(["org", "ticket", "show", "2026-09-02-site"])).toBe(0);
    text = out();
    expect(text).toContain(t.org.ticketHead("2026-09-02-site", "in_progress", true, undefined));
    expect(text).toContain(t.org.ticketFigures("$0.120", "$0.300", 1, 0));
    expect(text).toContain(`${t.org.ticketFields().title}: Site`);
    expect(text).toContain(`${t.org.ticketFields().owner}: agent:dev1`);
    expect(text).toContain("## Progress\n- scaffolded the site");
    expect(text).toContain(`${t.org.ticketHistory()}\n2026-09-02T10:00:00Z agent:dev1 created`);

    stdout.length = 0;
    expect(await cli(["org", "ticket", "show", "2026-09-02-site", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      ticketId: "2026-09-02-site",
      running: true,
      body: expect.stringContaining("---\ntitle: Site") as string,
    });
    expect(await cli(["org", "ticket", "show", "2026-09-02-nope"])).toBe(1);
    expect(err()).toContain("ticket_not_found");
  });
});

describe("penguin org writes under a session's own credential", () => {
  const OPS_SESSION = "session-2026-09-02-10-00-00-0b5e0001";
  // What the server's session gate (auth/session-scope.ts) does with each request: the route
  // table's verdict, then — where the row checks claims — the identity the request carries.
  const credential = {
    projectId: "default_project",
    agentId: "dev1",
    sessionId: DESK_SESSION,
    orgId: "acme",
  };
  const lookups = {
    sessionOf: (id: string) =>
      id === DESK_SESSION ? { projectId: "default_project", agentId: "dev1" } : null,
    createdBy: () => undefined,
  };
  const refusal = (r: { method: string; path: string; search: string; body?: unknown }) => {
    const q = new URLSearchParams(r.search);
    const decision = sessionScope(r.method, r.path, q, credential, lookups);
    if (decision.kind === "deny") return decision.message;
    if (decision.claims === undefined) return null;
    return checkClaims(
      carriedClaims(decision.claims, q, r.body ?? null),
      credential,
      lookups,
      true,
    );
  };

  it("every write carries a caller identity the gate accepts", async () => {
    server.agents.push({
      agentId: "ops1",
      name: "Ops",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    });
    server.addEmployee("acme", { agentId: "dev1", title: "Developer" });
    server.addSession({ sessionId: DESK_SESSION, agentId: "dev1" });
    server.addSession({ sessionId: OPS_SESSION, agentId: "ops1" });
    server.addTicket("acme", { ticketId: "2026-09-02-site", title: "Site", owner: "agent:dev1" });
    process.env.PENGUIN_SESSION_ID = DESK_SESSION;
    process.env.PENGUIN_AGENT_ID = "dev1";

    const commands = [
      ["hire", "--agent-id", "ops1", "--title", "Ops", "--reports-to", "dev1"],
      ["employee", "set", "ops1", "--title", "Operations"],
      ["desk", "renew", "dev1"],
      ["calendar", "add", "standup", "--agent-id", "ops1", "--prompt", "p", "--start-at", "now"],
      ["calendar", "update", "standup", "--agent-id", "ops1", "--period", "12h"],
      ["calendar", "rm", "standup", "--agent-id", "ops1"],
      ["handbook", "write", "conventions.md", "-m", "# Conventions"],
      ["handbook", "rm", "conventions.md"],
      ["leave", "ops1"],
      ["ticket", "move", "2026-09-02-site", "--to", "in_progress"],
      ["ticket", "progress", "2026-09-02-site", "-m", "half done"],
      // A colleague's session: `sessionId` names what is attached, not who attaches it.
      ["ticket", "attach", "2026-09-02-site", "--session", OPS_SESSION],
    ];
    for (const command of commands) {
      expect(await cli(["org", ...command]), `${command.join(" ")}: ${err()}`).toBe(0);
    }

    const writes = server.requests.filter((r) => r.method !== "GET");
    expect(writes).toHaveLength(commands.length);
    for (const r of writes) {
      expect(refusal(r), `${r.method} ${r.path}${r.search}`).toBeNull();
    }
    // The gate still refuses the same write without an identity: the check above is not vacuous.
    const bare = writes.find((w) => w.method === "PUT" && w.path.endsWith("/conventions.md"))!;
    expect(refusal({ ...bare, body: { content: "# Conventions" } })).toMatch(/must carry/);
    // …and still refuses a caller session that is not the credential's own.
    const attach = writes.find((w) => w.path.endsWith("/attach"))!;
    expect(
      refusal({
        ...attach,
        body: { sessionId: OPS_SESSION, callerSessionId: OPS_SESSION, agentId: "dev1" },
      }),
    ).toMatch(/its own sessions/);
  });
});

describe("penguin org handbook", () => {
  it("list prints the files with the index first; show prints the index or a document", async () => {
    org().handbook.set("decisions/2026-09-02-hire-plan.md", "# Hire plan\n");
    expect(await cli(["org", "handbook", "list"])).toBe(0);
    const lines = out().trimEnd().split("\n");
    expect(lines[0]).toMatch(/^README\.md\t/);
    expect(lines[1]).toMatch(/^decisions\/2026-09-02-hire-plan\.md\t/);

    stdout.length = 0;
    expect(await cli(["org", "handbook", "show"])).toBe(0);
    expect(out()).toBe("# Acme — organization handbook\n");

    stdout.length = 0;
    expect(await cli(["org", "handbook", "show", "decisions/2026-09-02-hire-plan.md"])).toBe(0);
    expect(out()).toBe("# Hire plan\n");
    expect(lastRequest("GET", "/handbook/files/decisions/2026-09-02-hire-plan.md")).toBeTruthy();

    stdout.length = 0;
    expect(await cli(["org", "handbook", "show", "missing.md"])).toBe(1);
    expect(err()).toContain("missing.md is not in the handbook.");
  });

  it("write takes exactly one of -m or --file; rm deletes a document and refuses the index", async () => {
    expect(await cli(["org", "handbook", "write", "conventions.md"])).toBe(1);
    expect(err()).toContain(t.org.handbookOneSource);

    expect(await cli(["org", "handbook", "write", "conventions.md", "-m", "# Conventions"])).toBe(
      0,
    );
    expect(org().handbook.get("conventions.md")).toBe("# Conventions");
    expect(out()).toBe(`${t.org.handbookWritten("conventions.md")}\n`);
    expect(lastRequest("PUT", "/handbook/files/conventions.md")?.body).toEqual({
      content: "# Conventions",
    });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-handbook-"));
    const file = path.join(dir, "guide.md");
    fs.writeFileSync(file, "# Guide\n");
    stdout.length = 0;
    expect(await cli(["org", "handbook", "write", "roles/dev.md", "--file", file])).toBe(0);
    expect(org().handbook.get("roles/dev.md")).toBe("# Guide\n");
    fs.rmSync(dir, { recursive: true, force: true });

    stdout.length = 0;
    expect(await cli(["org", "handbook", "rm", "conventions.md"])).toBe(0);
    expect(org().handbook.has("conventions.md")).toBe(false);
    expect(out()).toBe(`${t.org.handbookRemoved("conventions.md")}\n`);

    expect(await cli(["org", "handbook", "rm", "README.md"])).toBe(1);
    expect(err()).toContain("cannot be deleted");
  });

  // A `.` / `..` segment survives encodeURIComponent and the URL parser collapses it, so an
  // unchecked path leaves the handbook route entirely: `handbook/files/../../../victim` is
  // the organization `victim`, and `employees/..` is the organization itself.
  it("refuses a dot segment in a handbook path or an employee id before any request", async () => {
    server.addOrg({ orgId: "victim", name: "Victim", mission: "Stay alive" });
    server.requests.length = 0;

    expect(await cli(["org", "handbook", "rm", "../../../victim"])).toBe(1);
    expect(err()).toContain(t.org.pathSegmentInvalid("../../../victim"));
    expect(server.orgs.has("victim")).toBe(true);

    expect(await cli(["org", "handbook", "show", ".."])).toBe(1);
    expect(await cli(["org", "handbook", "write", "../x.md", "-m", "x"])).toBe(1);
    expect(await cli(["org", "leave", ".."])).toBe(1);
    expect(await cli(["org", "employee", "set", "..", "--title", "CEO"])).toBe(1);
    // `channels/site/members/../../..` is the organization too, so the channel arguments
    // that reach a path are guarded the same way.
    expect(await cli(["org", "channel", "show", ".."])).toBe(1);
    expect(await cli(["org", "channel", "remove", "site", "../../.."])).toBe(1);
    expect(await cli(["org", "channel", "tail", "--channel", ".."])).toBe(1);
    expect(server.orgs.has("acme")).toBe(true);
    expect(server.requests).toEqual([]);
  });
});

describe("penguin org channel", () => {
  /** The all-hands channel, created with every organization and the default of `--channel`. */
  const DEFAULT = "default_channel";
  /** The desk session's employee, set up by the tests that run inside a session. */
  const employeeInSession = (agentId: string) => {
    server.addEmployee("acme", { agentId });
    server.addSession({ sessionId: DESK_SESSION, agentId });
    process.env.PENGUIN_SESSION_ID = DESK_SESSION;
  };

  it("ls lists the channels — the all-hands label, member counts, unread and @me; --json passes the response", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    const site = server.addChannel("acme", "site", {
      name: "Site launch",
      members: ["user:admin", "agent:dev1"],
    });
    site.unread = 3;
    site.mentionsMe = 1;
    server.addChannel("acme", "marketing", { name: "Marketing", archived: true });
    expect(await cli(["org", "channel", "ls"])).toBe(0);
    const lines = out().trimEnd().split("\n");
    // The all-hands channel comes first and under its label, never its stored name.
    expect(lines[1]).toMatch(/^default_channel\s+All hands\s+3\s/);
    expect(lines[1]).not.toContain("All hands (");
    const row = (id: string) => lines.find((l) => l.startsWith(`${id} `))!;
    expect(row("site")).toContain("Site launch");
    expect(row("site")).toMatch(/\s3\s+1$/);
    expect(row("marketing")).toContain("archived");

    stdout.length = 0;
    expect(await cli(["org", "channel", "ls", "--json"])).toBe(0);
    const parsed = JSON.parse(out()) as { channels: Array<{ channelId: string }> };
    // default_channel first, then by name: Marketing before Site launch.
    expect(parsed.channels.map((c) => c.channelId)).toEqual([DEFAULT, "marketing", "site"]);
  });

  it("an employee sees only its own channels, and the read says which employee is asking", async () => {
    employeeInSession("dev1");
    server.addChannel("acme", "site", { members: ["agent:dev1"] });
    server.addChannel("acme", "marketing", { members: ["user:admin"] });
    expect(await cli(["org", "channel", "ls", "--json"])).toBe(0);
    const parsed = JSON.parse(out()) as { channels: Array<{ channelId: string }> };
    expect(parsed.channels.map((c) => c.channelId)).toEqual([DEFAULT, "site"]);
    // The read has no body, so the identity rides the query; without it the server would
    // answer the employee as the signed-in person and list every channel.
    expect(lastRequest("GET", "/channels")?.search).toBe(`?sessionId=${DESK_SESSION}`);

    delete process.env.PENGUIN_SESSION_ID;
    stdout.length = 0;
    expect(await cli(["org", "channel", "ls", "--json"])).toBe(0);
    const asPerson = JSON.parse(out()) as { channels: Array<{ channelId: string }> };
    expect(asPerson.channels.map((c) => c.channelId)).toEqual([DEFAULT, "marketing", "site"]);
    expect(lastRequest("GET", "/channels")?.search).toBe("");
  });

  it("create opens a channel holding only its creator; show prints it with its members", async () => {
    expect(
      await cli([
        "org",
        "channel",
        "create",
        "site",
        "--name",
        "Site launch",
        "--purpose",
        "Ship the site",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", "/channels")?.body).toEqual({
      channelId: "site",
      name: "Site launch",
      purpose: "Ship the site",
    });
    expect(out()).toBe(`${t.org.channelCreated("site")}\n`);
    const site = org().channels.get("site")!;
    expect(site.members).toEqual(["user:admin"]);
    // Creation leaves its own system line in the new channel.
    expect(site.messages.map((m) => m.text)).toEqual(["user:admin created the channel."]);

    stdout.length = 0;
    expect(await cli(["org", "channel", "show", "site"])).toBe(0);
    const text = out();
    expect(text).toContain(t.org.channelHead("Site launch", "site", 1, false));
    expect(text).toContain(t.org.channelPurposeLine("Ship the site"));
    expect(text).toContain(t.org.channelCreatedBy("user:admin", site.createdAt));
    expect(text).toContain("user:admin");

    // The all-hands channel is shown under its label and holds everybody.
    stdout.length = 0;
    expect(await cli(["org", "channel", "show", DEFAULT])).toBe(0);
    expect(out()).toContain(t.org.channelHead(t.org.allHands(), DEFAULT, 2, false));
    expect(out()).toContain("agent:ceo");

    // A taken id is the server's 409, verbatim.
    expect(await cli(["org", "channel", "create", "site"])).toBe(1);
    expect(err()).toContain("channel_exists");
  });

  it("create inside a session makes an agent-owned channel", async () => {
    employeeInSession("dev1");
    expect(await cli(["org", "channel", "create", "site", "--json"])).toBe(0);
    expect(lastRequest("POST", "/channels")?.body).toEqual({
      channelId: "site",
      sessionId: DESK_SESSION,
    });
    expect(JSON.parse(out())).toMatchObject({ channelId: "site", createdBy: "agent:dev1" });
    expect(org().channels.get("site")!.members).toEqual(["agent:dev1"]);
  });

  it("invite posts one principal at a time and prints each; a stranger is refused", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    server.addEmployee("acme", { agentId: "hr" });
    server.addChannel("acme", "site", { members: ["user:admin"] });
    expect(await cli(["org", "channel", "invite", "site", "agent:dev1", "agent:hr"])).toBe(0);
    expect(
      server.requests.filter(
        (r) => r.method === "POST" && r.path.endsWith("/channels/site/members"),
      ),
    ).toHaveLength(2);
    expect(out()).toBe(
      `${t.org.channelInvited("site", "agent:dev1")}\n${t.org.channelInvited("site", "agent:hr")}\n`,
    );
    expect(org().channels.get("site")!.members).toEqual(["user:admin", "agent:dev1", "agent:hr"]);

    // Only an employee or a Project member can be in a channel.
    expect(await cli(["org", "channel", "invite", "site", "agent:nobody"])).toBe(1);
    expect(err()).toContain("invalid_principal");
    // The all-hands channel already holds everyone.
    expect(await cli(["org", "channel", "invite", DEFAULT, "agent:dev1"])).toBe(1);
    expect(err()).toContain("all_hands_immutable");
  });

  it("join adds the person itself; the principal is always the caller's own", async () => {
    server.addChannel("acme", "site", { members: ["agent:ceo"], createdBy: "agent:ceo" });
    expect(await cli(["org", "channel", "join", "site"])).toBe(0);
    // Outside a session the caller is the signed-in person, whom only the server knows.
    expect(lastRequest("GET", "/api/me")).toBeDefined();
    expect(lastRequest("POST", "/channels/site/members")?.body).toEqual({
      principal: "user:admin",
    });
    expect(org().channels.get("site")!.members).toEqual(["agent:ceo", "user:admin"]);
    expect(out()).toBe(`${t.org.channelJoined("site")}\n`);
  });

  it("an employee's join asks for itself and is refused, whether or not it is already in", async () => {
    employeeInSession("dev1");
    server.addChannel("acme", "marketing", { members: ["agent:ceo"] });
    expect(await cli(["org", "channel", "join", "marketing"])).toBe(1);
    // The body names the employee, never the token's user: joining can never invite someone else.
    expect(lastRequest("POST", "/channels/marketing/members")?.body).toEqual({
      principal: "agent:dev1",
      sessionId: DESK_SESSION,
    });
    expect(err()).toContain("An employee joins a channel only when a member invites it.");
    expect(org().channels.get("marketing")!.members).toEqual(["agent:ceo"]);

    // Already a member changes nothing: an employee is still refused, and the person the
    // token belongs to is not dragged into the channel behind its back.
    server.addChannel("acme", "site", { members: ["agent:dev1"] });
    expect(await cli(["org", "channel", "join", "site"])).toBe(1);
    expect(err()).toContain("An employee joins a channel only when a member invites it.");
    expect(org().channels.get("site")!.members).toEqual(["agent:dev1"]);
  });

  it("leave removes the caller's own principal: the employee's in a session, the person's outside one", async () => {
    employeeInSession("dev1");
    server.addChannel("acme", "site", { members: ["user:admin", "agent:dev1"] });
    expect(await cli(["org", "channel", "leave", "site"])).toBe(0);
    const asEmployee = lastRequest("DELETE", `/members/${encodeURIComponent("agent:dev1")}`);
    expect(asEmployee?.search).toBe(`?sessionId=${DESK_SESSION}`);
    expect(org().channels.get("site")!.members).toEqual(["user:admin"]);
    expect(out()).toBe(`${t.org.channelLeft("site")}\n`);

    delete process.env.PENGUIN_SESSION_ID;
    stdout.length = 0;
    expect(await cli(["org", "channel", "leave", "site"])).toBe(0);
    expect(lastRequest("DELETE", `/members/${encodeURIComponent("user:admin")}`)?.search).toBe("");
    expect(org().channels.get("site")!.members).toEqual([]);

    // Nobody leaves the all-hands channel.
    expect(await cli(["org", "channel", "leave", DEFAULT])).toBe(1);
    expect(err()).toContain("all_hands_immutable");
  });

  it("remove takes another member out; an employee may only remove itself", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    server.addSession({ sessionId: DESK_SESSION, agentId: "dev1" });
    server.addChannel("acme", "site", { members: ["user:admin", "agent:dev1"] });
    expect(await cli(["org", "channel", "remove", "site", "agent:dev1"])).toBe(0);
    expect(out()).toBe(`${t.org.channelMemberRemoved("site", "agent:dev1")}\n`);
    expect(org().channels.get("site")!.members).toEqual(["user:admin"]);

    server.addChannel("acme", "marketing", { members: ["user:admin", "agent:dev1"] });
    process.env.PENGUIN_SESSION_ID = DESK_SESSION;
    expect(await cli(["org", "channel", "remove", "marketing", "user:admin"])).toBe(1);
    expect(err()).toContain("An employee removes only itself from a channel.");
    expect(org().channels.get("marketing")!.members).toEqual(["user:admin", "agent:dev1"]);
  });

  it("archive makes a channel read-only, unarchive lifts it; the all-hands channel and employees are refused", async () => {
    server.addChannel("acme", "site", { members: ["user:admin"] });
    expect(await cli(["org", "channel", "archive", "site"])).toBe(0);
    expect(lastRequest("PATCH", "/channels/site")?.body).toEqual({ archived: true });
    expect(org().channels.get("site")!.archived).toBe(true);
    expect(out()).toBe(`${t.org.channelArchived("site")}\n`);

    // An archived channel takes no messages until it is unarchived.
    expect(await cli(["org", "channel", "send", "--channel", "site", "-m", "hello"])).toBe(1);
    expect(err()).toContain("channel_archived");

    stdout.length = 0;
    expect(await cli(["org", "channel", "unarchive", "site"])).toBe(0);
    expect(lastRequest("PATCH", "/channels/site")?.body).toEqual({ archived: false });
    expect(org().channels.get("site")!.archived).toBe(false);
    expect(out()).toBe(`${t.org.channelUnarchived("site")}\n`);

    expect(await cli(["org", "channel", "archive", DEFAULT])).toBe(1);
    expect(err()).toContain("all_hands_immutable");

    employeeInSession("dev1");
    expect(await cli(["org", "channel", "archive", "site"])).toBe(1);
    expect(err()).toContain("Only people archive a channel.");
  });

  it("notify sets a channel's default recipients from its members, --none clears them, show prints them", async () => {
    server.addChannel("acme", "site", { members: ["user:admin", "agent:dev1"] });
    expect(await cli(["org", "channel", "notify", "site", "agent:dev1", "user:admin"])).toBe(0);
    expect(lastRequest("PATCH", "/channels/site")?.body).toEqual({
      notify: ["agent:dev1", "user:admin"],
    });
    expect(org().channels.get("site")!.notify).toEqual(["agent:dev1", "user:admin"]);
    expect(out()).toBe(`${t.org.channelNotifySet("site", "agent:dev1, user:admin")}\n`);

    stdout.length = 0;
    expect(await cli(["org", "channel", "show", "site"])).toBe(0);
    expect(out()).toContain(t.org.channelNotifyLine("agent:dev1, user:admin"));

    // An outsider refuses the whole list; the old one stands.
    expect(await cli(["org", "channel", "notify", "site", "agent:ghost"])).toBe(1);
    expect(err()).toContain("notify_not_member");
    expect(org().channels.get("site")!.notify).toEqual(["agent:dev1", "user:admin"]);

    // A bare `notify <id>` is not a request to clear.
    expect(await cli(["org", "channel", "notify", "site"])).toBe(1);
    expect(err()).toContain(t.org.channelNotifyNeedsList);

    stdout.length = 0;
    expect(await cli(["org", "channel", "notify", "site", "--none"])).toBe(0);
    expect(lastRequest("PATCH", "/channels/site")?.body).toEqual({ notify: [] });
    expect(org().channels.get("site")!.notify).toBeUndefined();
    expect(out()).toBe(`${t.org.channelNotifyCleared("site")}\n`);
  });

  it("tail prints the day's last messages as `time  sender  text`; -n limits, --date picks the day, --json carries it", async () => {
    for (let i = 1; i <= 3; i++) {
      server.addMessage("acme", {
        sender: "agent:ceo",
        text: `message ${i}`,
        time: `2026-09-02T10:0${i}:00.000Z`,
      });
    }
    server.addMessage("acme", {
      sender: "user:admin",
      text: "yesterday",
      time: "2026-09-01T09:00:00.000Z",
    });
    expect(await cli(["org", "channel", "tail"])).toBe(0);
    expect(out()).toBe(
      [
        "2026-09-02T10:01:00.000Z  agent:ceo  message 1",
        "2026-09-02T10:02:00.000Z  agent:ceo  message 2",
        "2026-09-02T10:03:00.000Z  agent:ceo  message 3",
        "",
      ].join("\n"),
    );

    stdout.length = 0;
    expect(await cli(["org", "channel", "tail", "-n", "1"])).toBe(0);
    expect(out()).toBe("2026-09-02T10:03:00.000Z  agent:ceo  message 3\n");

    stdout.length = 0;
    expect(await cli(["org", "channel", "tail", "--date", "2026-09-01", "--json"])).toBe(0);
    const parsed = JSON.parse(out()) as {
      channelId: string;
      date: string;
      messages: Array<{ text: string }>;
    };
    expect(parsed.channelId).toBe(DEFAULT);
    expect(parsed.date).toBe("2026-09-01");
    expect(parsed.messages.map((m) => m.text)).toEqual(["yesterday"]);

    expect(await cli(["org", "channel", "tail", "-n", "0"])).toBe(1);
    stdout.length = 0;
    expect(await cli(["org", "channel", "tail", "--date", "2026-08-01"])).toBe(0);
    expect(out()).toBe(`${t.org.channelEmpty(DEFAULT, "2026-08-01")}\n`);
  });

  it("tail reads the channel --channel names and names it above the messages; the default one says nothing", async () => {
    server.addChannel("acme", "site", { members: ["user:admin"] });
    server.addMessage("acme", { sender: "user:admin", text: "kickoff" }, "site");
    server.addMessage("acme", { sender: "user:admin", text: "all hands" });
    expect(await cli(["org", "channel", "tail", "--channel", "site"])).toBe(0);
    expect(out()).toContain(t.org.channelHeader("site"));
    expect(out()).toContain("2026-09-02T10:00:00.000Z  user:admin  kickoff");
    expect(out()).not.toContain("all hands");

    stdout.length = 0;
    expect(await cli(["org", "channel", "tail"])).toBe(0);
    expect(out()).toBe("2026-09-02T10:00:00.000Z  user:admin  all hands\n");

    // The empty line names the channel it read.
    stdout.length = 0;
    server.addChannel("acme", "quiet", { members: ["user:admin"] });
    expect(await cli(["org", "channel", "tail", "--channel", "quiet"])).toBe(0);
    expect(out()).toBe(`${t.org.channelEmpty("quiet", "2026-09-02")}\n`);
  });

  it("renders a system line from its structured notice, and falls back to the text", async () => {
    server.addMessage("acme", {
      sender: "system",
      text: "agent:acme_hr joined as HR, reporting to agent:acme_ceo.",
      notice: {
        kind: "employee_joined",
        params: { agent: "agent:acme_hr", title: "HR", reportsTo: "agent:acme_ceo" },
      },
      time: "2026-09-02T10:01:00.000Z",
    });
    // A kind this build does not know, and a line from before the field existed.
    server.addMessage("acme", {
      sender: "system",
      text: "The office moved to Berlin.",
      notice: { kind: "office_moved", params: { to: "Berlin" } },
      time: "2026-09-02T10:02:00.000Z",
    });
    server.addMessage("acme", {
      sender: "system",
      text: "Something old.",
      time: "2026-09-02T10:03:00.000Z",
    });
    expect(await cli(["org", "channel", "tail"])).toBe(0);
    expect(out()).toBe(
      [
        `2026-09-02T10:01:00.000Z  system  ${t.org.notices.employee_joined({
          agent: "agent:acme_hr",
          title: "HR",
          reportsTo: "agent:acme_ceo",
        })}`,
        "2026-09-02T10:02:00.000Z  system  The office moved to Berlin.",
        "2026-09-02T10:03:00.000Z  system  Something old.",
        "",
      ].join("\n"),
    );
  });

  it("send posts the text with refs and the calling session; --channel picks the channel", async () => {
    employeeInSession("dev1");
    expect(
      await cli([
        "org",
        "channel",
        "send",
        "-m",
        "@agent:ceo the site is up",
        "--ref-ticket",
        "2026-09-02-site",
      ]),
    ).toBe(0);
    expect(lastRequest("POST", `/channels/${DEFAULT}/messages`)?.body).toEqual({
      text: "@agent:ceo the site is up",
      refs: { ticket: "2026-09-02-site" },
      sessionId: DESK_SESSION,
    });
    const msg = org().channels.get(DEFAULT)!.messages[0]!;
    expect(msg).toMatchObject({ sender: "agent:dev1", mentions: ["agent:ceo"] });
    expect(out()).toBe(`${t.org.messageSent(String(msg.id))}\n`);

    server.addChannel("acme", "site", { members: ["agent:dev1", "agent:ceo"] });
    stdout.length = 0;
    expect(
      await cli(["org", "channel", "send", "--channel", "site", "-m", "@agent:ceo look"]),
    ).toBe(0);
    expect(lastRequest("POST", "/channels/site/messages")?.body).toEqual({
      text: "@agent:ceo look",
      sessionId: DESK_SESSION,
    });
    expect(org().channels.get("site")!.messages).toHaveLength(1);
    expect(org().channels.get(DEFAULT)!.messages).toHaveLength(1);

    delete process.env.PENGUIN_SESSION_ID;
    expect(await cli(["org", "channel", "send", "-m", "plain"])).toBe(0);
    expect(lastRequest("POST", `/channels/${DEFAULT}/messages`)?.body).toEqual({ text: "plain" });
  });

  it("the server's refusals surface verbatim: a mention outside the membership, a channel the caller is not in, an id no channel carries", async () => {
    server.addEmployee("acme", { agentId: "dev1" });
    server.addSession({ sessionId: DESK_SESSION, agentId: "dev1" });
    server.addChannel("acme", "site", { members: ["user:admin"] });

    // A message naming a non-member is refused before anything is written.
    expect(
      await cli(["org", "channel", "send", "--channel", "site", "-m", "@agent:dev1 look"]),
    ).toBe(1);
    expect(err()).toContain("mention_not_member");
    expect(org().channels.get("site")!.messages).toEqual([]);

    // An employee reads and posts only in the channels it belongs to.
    process.env.PENGUIN_SESSION_ID = DESK_SESSION;
    expect(await cli(["org", "channel", "tail", "--channel", "site"])).toBe(1);
    expect(err()).toContain("not_a_member");
    expect(await cli(["org", "channel", "show", "site"])).toBe(1);
    expect(err()).toContain("not_a_member");
    expect(await cli(["org", "channel", "send", "--channel", "site", "-m", "hi"])).toBe(1);
    expect(err()).toContain("not_a_member");
    delete process.env.PENGUIN_SESSION_ID;

    // An unknown channel is a 404, and so is an id no channel could carry.
    expect(await cli(["org", "channel", "show", "nope"])).toBe(1);
    expect(err()).toContain("channel_not_found");
    expect(await cli(["org", "channel", "tail", "--channel", "Bad-Id"])).toBe(1);
    expect(err()).toContain("channel_not_found");

    // A malformed id in a body is the create route's bad_request; the CLI adds no rule of its own.
    expect(await cli(["org", "channel", "create", "Bad-Id"])).toBe(1);
    expect(err()).toContain("Invalid channel id");
  });
});

describe("penguin org finance", () => {
  it("renders employees along the tree, tickets and the total; unpriced usage is noted on stderr", async () => {
    org().employees[0]!.spend = { own: 1, cumulative: 6 };
    server.addEmployee("acme", {
      agentId: "dev1",
      title: "Developer",
      budget: 20,
      spend: { own: 5, cumulative: 5, ratio: 0.25 },
    });
    server.addTicket("acme", {
      ticketId: "2026-09-02-site",
      title: "Site",
      status: "in_progress",
      cost: 4,
      rolledUpCost: 4,
    });
    org().unpriced = true;
    expect(await cli(["org", "finance"])).toBe(0);
    const text = out();
    expect(text).toContain("  dev1");
    expect(text).toContain("$5.00");
    expect(text).toContain("$20.00 (25%)");
    expect(text).toContain("2026-09-02-site");
    expect(text).toContain(t.org.financeTotal("2026-09", "$6.00"));
    expect(err()).toContain(t.org.unpriced());

    stdout.length = 0;
    stderr.length = 0;
    expect(await cli(["org", "finance", "--period", "2026-08", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ period: "2026-08", currency: "USD", unpriced: true });
    expect(err()).toBe("");

    expect(await cli(["org", "finance", "--period", "bogus"])).toBe(1);
    expect(err()).toContain("period must be yyyy-mm");
  });

  it("prints a charge below a tenth of a cent as <$0.001, never as zero", async () => {
    org().employees[0]!.spend = { own: 0.0000123, cumulative: 0.00045678 };
    server.addEmployee("acme", { agentId: "dev1", spend: { own: 0.0000071, cumulative: 0.0012 } });
    server.addTicket("acme", {
      ticketId: "2026-09-03-tiny",
      title: "Tiny",
      status: "done",
      cost: 0.00000005,
      rolledUpCost: 0.00000831,
    });
    // No figure may read as zero or carry more than three decimals.
    const neverZeroOrFine = (text: string) => {
      expect(text).not.toMatch(/\$0(?![.\d])/);
      expect(text).not.toMatch(/\$\d+\.\d{4}/);
    };
    expect(await cli(["org", "finance"])).toBe(0);
    const finance = out();
    const row = (id: string) =>
      finance.split("\n").find((l) => l.trimStart().startsWith(`${id} `))!;
    expect(row("ceo").match(/<\$0\.001/g)).toHaveLength(2);
    // From a tenth of a cent up, three decimals.
    expect(row("dev1")).toContain("<$0.001");
    expect(row("dev1")).toContain(" $0.001");
    expect(finance).toContain(t.org.financeTotal("2026-09", "<$0.001"));
    neverZeroOrFine(finance);

    stdout.length = 0;
    expect(await cli(["org", "ticket", "show", "2026-09-03-tiny"])).toBe(0);
    expect(out()).toContain(t.org.ticketFigures("<$0.001", "<$0.001", 0, 0));

    stdout.length = 0;
    expect(await cli(["org", "chart"])).toBe(0);
    const chart = out();
    expect(chart).toContain("<$0.001");
    neverZeroOrFine(chart);

    // The org-wide spend, without a budget and with one.
    org().spend = { period: "2026-09", cost: 0.0000123 };
    stdout.length = 0;
    expect(await cli(["org", "show"])).toBe(0);
    expect(out()).toContain("Spend (2026-09): <$0.001");

    org().spend = { period: "2026-09", cost: 0.0000456, budget: 50, ratio: 0 };
    stdout.length = 0;
    expect(await cli(["org", "ls"])).toBe(0);
    expect(out()).toContain("<$0.001 / $50.00");
  });
});

describe("--org-id resolution", () => {
  it("defaults to PENGUIN_ORG_ID; with neither, the command fails before any request", async () => {
    delete process.env.PENGUIN_ORG_ID;
    expect(await cli(["org", "show"])).toBe(1);
    expect(err()).toContain("PENGUIN_ORG_ID");
    expect(server.requests).toHaveLength(0);

    expect(await cli(["org", "show", "--org-id", "acme"])).toBe(0);
    expect(lastRequest("GET", "/organizations/acme")).toBeDefined();

    // An unknown organization is the server's 404, verbatim.
    expect(await cli(["org", "show", "--org-id", "nope"])).toBe(1);
    expect(err()).toContain("org_not_found");
  });
});

describe("penguin org proposal (the company-proposals plugin's routes)", () => {
  beforeEach(() => {
    server.addEmployee("acme", { agentId: "dev1", title: "Developer" });
    server.addEmployee("acme", { agentId: "impl1", title: "Engineer" });
    server.addSession({ sessionId: DESK_SESSION, agentId: "dev1" });
    process.env.PENGUIN_SESSION_ID = DESK_SESSION;
    process.env.PENGUIN_AGENT_ID = "dev1";
  });

  it("create posts the author and the brief with the caller's identity, then ls lists it", async () => {
    expect(
      await cli([
        "org",
        "proposal",
        "create",
        "--author",
        "dev1",
        "--brief",
        "Batch the ticket notices",
        "--title",
        "Batched notices",
      ]),
    ).toBe(0);
    expect(lastAction("proposal.create")).toEqual(
      fromDesk("organization", {
        author: "dev1",
        brief: "Batch the ticket notices",
        title: "Batched notices",
      }),
    );
    expect(out()).toBe(`${t.org.proposalCreated(1, "Batched notices")}\n`);

    // Without --author the server decides (the calling employee): nothing is sent for it.
    stdout.length = 0;
    expect(await cli(["org", "proposal", "create", "--brief", "Rotate the token"])).toBe(0);
    expect(lastAction("proposal.create")).toEqual(
      fromDesk("organization", { brief: "Rotate the token" }),
    );
    expect(server.orgs.get("acme")!.proposals!.get(2)!.author).toBe("dev1");

    stdout.length = 0;
    expect(await cli(["org", "proposal", "ls"])).toBe(0);
    expect(out()).toContain("#1");
    expect(out()).toContain("drafting");
    expect(out()).toContain("Batched notices");
    stdout.length = 0;
    expect(await cli(["org", "proposal", "ls", "--status", "merged"])).toBe(0);
    expect(out()).toBe(`${t.org.proposalsEmpty()}\n`);
    expect(await cli(["org", "proposal", "ls", "--status", "open"])).toBe(1);
    expect(err()).toContain(t.org.proposalStatusInvalid("open"));
  });

  it("brief rewrites the brief from -m or --file with the caller's identity; show prints the new one", async () => {
    server.addProposal("acme", { number: 7, brief: "Write a proposal for the open PR #812" });
    expect(await cli(["org", "proposal", "brief", "7", "-m", "Batch the ticket notices"])).toBe(0);
    expect(lastAction("proposal.brief")).toEqual(
      fromDesk("proposal:7", { brief: "Batch the ticket notices" }),
    );
    expect(out()).toBe(`${t.org.proposalBriefRewritten(7)}\n`);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-org-test-"));
    const file = path.join(dir, "brief.md");
    fs.writeFileSync(file, "Batch the notices,\nonce per sweep.\n");
    try {
      stdout.length = 0;
      expect(await cli(["org", "proposal", "brief", "7", "--file", file])).toBe(0);
      expect(lastAction("proposal.brief")).toMatchObject({
        params: { brief: "Batch the notices,\nonce per sweep.\n" },
      });
      expect(await cli(["org", "proposal", "brief", "7", "--file", path.join(dir, "no.md")])).toBe(
        1,
      );
      expect(err()).toContain(t.org.bodyFileUnreadable(path.join(dir, "no.md")));
      // Exactly one source: neither, or both, is refused before any request.
      const before = server.requests.length;
      expect(await cli(["org", "proposal", "brief", "7"])).toBe(1);
      expect(await cli(["org", "proposal", "brief", "7", "-m", "x", "--file", file])).toBe(1);
      expect(err()).toContain(t.org.proposalBriefOneSource);
      expect(server.requests.length).toBe(before);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    stdout.length = 0;
    expect(await cli(["org", "proposal", "show", "7"])).toBe(0);
    expect(out()).toContain(t.org.proposalBrief("Batch the notices,\nonce per sweep."));
    expect(out()).toContain("brief_edited: Batch the notices,");
  });

  it("publish sends the file as one Markdown document; show prints the sections back", async () => {
    server.addProposal("acme", { number: 3, title: "Old title" });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-org-test-"));
    const file = path.join(dir, "proposal.md");
    const markdown =
      "---\ntitle: Batched notices\nscope:\n  - file: reconcile.ts\n---\n\n## Change\n\nOne paragraph.\n\n## Purpose\n\nFewer wake-ups.\n\n## Test\n\nOne case.\n";
    fs.writeFileSync(file, markdown);
    try {
      expect(await cli(["org", "proposal", "publish", "3", "--file", file])).toBe(0);
      expect(lastAction("proposal.publish")).toEqual(fromDesk("proposal:3", { markdown }));
      expect(out()).toBe(`${t.org.proposalPublished(3, 1)}\n`);
      expect(
        await cli(["org", "proposal", "publish", "3", "--file", path.join(dir, "no.md")]),
      ).toBe(1);
      expect(await cli(["org", "proposal", "publish", "x", "--file", file])).toBe(1);
      expect(err()).toContain(t.org.proposalNumberInvalid("x"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    stdout.length = 0;
    expect(await cli(["org", "proposal", "show", "#3"])).toBe(0);
    const text = out();
    expect(text).toContain(t.org.proposalHead(3, "Batched notices", "drafting", 1));
    expect(text).toContain("## Change\n\nOne paragraph.");
    expect(text).toContain("## Test\n\nOne case.");
    expect(text).toContain(`${t.org.proposalEvents()}\n`);
    expect(text).toContain("revised r1");
  });

  it("show prints the tests after the sections, grouped unit, integration, e2e, bench, then the rest", async () => {
    server.addProposal("acme", {
      number: 5,
      sections: [{ id: "s1", heading: "Change", paragraphs: [{ id: "p1", text: "One." }] }],
      tests: [
        {
          kind: "new",
          group: "e2e",
          file: "e2e/flow.spec.ts",
          description: "the whole flow",
          state: "new",
        },
        {
          kind: "existing",
          group: "a11y",
          file: "test/axe.test.ts",
          description: "no violations",
          state: "exists",
        },
        {
          kind: "existing",
          group: "unit",
          file: "test/a.test.ts",
          name: "^batches",
          description: "batches the notices",
          state: "exists",
        },
      ],
    });
    expect(await cli(["org", "proposal", "show", "5"])).toBe(0);
    const text = out();
    const block = [
      t.org.proposalTests(),
      "  unit (1):",
      "    existing test/a.test.ts [^batches] — batches the notices (exists)",
      "  e2e (1):",
      "    new e2e/flow.spec.ts — the whole flow (new)",
      "  a11y (1):",
      "    existing test/axe.test.ts — no violations (exists)",
    ].join("\n");
    expect(text).toContain(block);
    expect(text.indexOf("## Change")).toBeLessThan(text.indexOf(block));
  });

  it("show orders the test groups as declared and marks one no longer declared; groups lists the declaration", async () => {
    server.addProposal("acme", {
      number: 6,
      tests: [
        {
          kind: "existing",
          group: "unit",
          file: "test/a.test.ts",
          description: "a",
          state: "exists",
        },
        {
          kind: "existing",
          group: "perf",
          file: "test/p.bench.ts",
          description: "p",
          state: "exists",
        },
        { kind: "new", group: "e2e", file: "e2e/f.spec.ts", description: "f", state: "new" },
      ],
      testGroups: [
        { id: "e2e", description: "the product end to end" },
        { id: "unit", description: "one module" },
      ],
    });
    expect(await cli(["org", "proposal", "show", "6"])).toBe(0);
    const text = out();
    expect(text).toContain(
      [
        "  e2e (1):",
        "    new e2e/f.spec.ts — f (new)",
        "  unit (1):",
        "    existing test/a.test.ts — a (exists)",
        `  perf (1) ${t.org.proposalGroupUndeclared()}:`,
      ].join("\n"),
    );
    expect(await cli(["org", "proposal", "groups"])).toBe(0);
    expect(
      out().endsWith("unit: one module in isolation, no I/O\ne2e: the product end to end\n"),
    ).toBe(true);
    expect(lastRequest("GET", "/proposals/test-groups")).toBeDefined();
  });

  it("show prints the root and each scope entry as its kind, file and state; publish prints the server's hints", async () => {
    server.addProposal("acme", {
      number: 4,
      root: "typst.ts",
      scope: [
        { kind: "edit", file: "src/a.ts", state: "exists" },
        { kind: "new", file: "src/b.ts", state: "new", name: "Batch" },
        { kind: "delete", file: "src/c.ts", state: "deleted" },
        { kind: "rename", from: "src/d.ts", file: "src/e.ts", state: "renamed" },
      ],
      hints: ["src/b.ts is listed as new but already exists — is it an edit?"],
    });
    expect(await cli(["org", "proposal", "show", "4"])).toBe(0);
    const text = out();
    expect(text).toContain(
      [
        t.org.proposalScope("typst.ts"),
        "  edit src/a.ts  [exists]",
        "  new src/b.ts  [new]  /Batch/",
        "  delete src/c.ts  [deleted]",
        "  rename src/d.ts → src/e.ts  [renamed]",
      ].join("\n"),
    );

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-org-test-"));
    const file = path.join(dir, "proposal.md");
    fs.writeFileSync(file, "---\ntitle: T\n---\n\n## Change\n\nOne.\n");
    try {
      stdout.length = 0;
      expect(await cli(["org", "proposal", "publish", "4", "--file", file])).toBe(0);
      expect(out()).toBe(
        `${t.org.proposalPublished(4, 1)}\n${t.org.proposalHint("src/b.ts is listed as new but already exists — is it an edit?")}\n`,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("implement names the implementer as the agent parameter beside the caller's own identity, and prints the session", async () => {
    server.addProposal("acme", { number: 2 });
    expect(
      await cli(["org", "proposal", "implement", "2", "--agent", "impl1", "-m", "Branch off dev"]),
    ).toBe(0);
    expect(lastAction("proposal.implement")).toEqual(
      fromDesk("proposal:2", { agent: "impl1", message: "Branch off dev" }),
    );
    const sessions = server.orgs.get("acme")!.proposals!.get(2)!.sessions as string[];
    expect(sessions).toHaveLength(1);
    expect(out()).toBe(`${t.org.proposalImplementing(2, "impl1", sessions[0]!)}\n`);
  });

  it("implement without --agent sends no implementer: the author builds its own proposal", async () => {
    server.addProposal("acme", { number: 3, author: "dev1" });
    stdout.length = 0;
    expect(await cli(["org", "proposal", "implement", "3"])).toBe(0);
    expect(lastAction("proposal.implement")).toEqual(fromDesk("proposal:3", {}));
    const sessions = server.orgs.get("acme")!.proposals!.get(3)!.sessions as string[];
    expect(out()).toBe(`${t.org.proposalImplementing(3, "dev1", sessions[0]!)}\n`);
  });

  it("impl puts the PR URL with the caller's identity, and show prints the impl PR", async () => {
    server.addProposal("acme", { number: 4 });
    const url = "https://github.com/acme/site/pull/12";
    expect(await cli(["org", "proposal", "impl", "4", url])).toBe(0);
    expect(lastAction("proposal.impl")).toEqual(fromDesk("proposal:4", { url }));
    expect(out()).toBe(`${t.org.proposalImplSet(4, url)}\n`);
    stdout.length = 0;
    expect(await cli(["org", "proposal", "show", "4"])).toBe(0);
    expect(out()).toContain(t.org.proposalImplPr("acme/site#12", url));
    stdout.length = 0;
    expect(await cli(["org", "proposal", "impl", "4"])).toBe(1);
  });

  it("impl --head/--base send the branch pair, each exactly a remote and a branch; show prints the impl branch", async () => {
    server.addProposal("acme", { number: 5 });
    expect(
      await cli([
        "org",
        "proposal",
        "impl",
        "5",
        "--head",
        "origin",
        "feat/x",
        "--base",
        "origin",
        "main",
      ]),
    ).toBe(0);
    expect(lastAction("proposal.impl")).toEqual(
      fromDesk("proposal:5", {
        head: { remote: "origin", branch: "feat/x" },
        base: { remote: "origin", branch: "main" },
      }),
    );
    expect(out()).toBe(`${t.org.proposalImplBranchSet(5, "origin/feat/x", "origin/main", null)}\n`);
    stdout.length = 0;
    expect(await cli(["org", "proposal", "show", "5"])).toBe(0);
    expect(out()).toContain(t.org.proposalImplBranch("origin/feat/x", "origin/main", null));
    // The PR with the pair, in one request.
    const url = "https://github.com/acme/site/pull/13";
    stdout.length = 0;
    expect(
      await cli([
        "org",
        "proposal",
        "impl",
        "5",
        url,
        "--head",
        "origin",
        "feat/x",
        "--base",
        "origin",
        "main",
      ]),
    ).toBe(0);
    expect(lastAction("proposal.impl")).toMatchObject({
      params: { url, head: { branch: "feat/x" } },
    });
    expect(out()).toBe(`${t.org.proposalImplBranchSet(5, "origin/feat/x", "origin/main", url)}\n`);
    // One without the other, or the wrong number of values, is refused before any request.
    const before = server.requests.length;
    expect(await cli(["org", "proposal", "impl", "5", "--head", "origin", "feat/x"])).toBe(1);
    expect(
      await cli(["org", "proposal", "impl", "5", "--head", "origin", "--base", "origin", "main"]),
    ).toBe(1);
    expect(
      await cli([
        "org",
        "proposal",
        "impl",
        "5",
        "--head",
        "origin",
        "feat/x",
        "extra",
        "--base",
        "origin",
        "main",
      ]),
    ).toBe(1);
    expect(server.requests.length).toBe(before);
  });

  it("diff prints the impl branch's patch, or with --stat its files and the total", async () => {
    server.addProposal("acme", {
      number: 6,
      implDiff: {
        head: { remote: "origin", repo: "acme/site", branch: "feat/x" },
        base: { remote: "origin", repo: "acme/site", branch: "main" },
        headSha: "a".repeat(40),
        mergeBase: "b".repeat(40),
        ahead: 2,
        behind: 0,
        files: [
          {
            path: "a.ts",
            status: "modified",
            from: null,
            additions: 3,
            deletions: 1,
            patch: "@@ -1 +1 @@\n-x\n+y",
          },
          {
            path: "new.ts",
            status: "renamed",
            from: "old.ts",
            additions: 0,
            deletions: 0,
            patch: null,
          },
        ],
        truncated: false,
        compareUrl: "https://github.com/acme/site/compare/main...feat/x",
        pr: null,
      },
    });
    const header = t.org.proposalDiffHead(
      "origin/feat/x",
      "origin/main",
      2,
      0,
      "https://github.com/acme/site/compare/main...feat/x",
    );
    expect(await cli(["org", "proposal", "diff", "6"])).toBe(0);
    expect(lastRequest("GET", "/proposals/6/impl/diff")).toBeDefined();
    expect(out()).toBe(
      [
        header,
        "diff --git a/a.ts b/a.ts",
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -1 +1 @@",
        "-x",
        "+y",
        "diff --git a/old.ts b/new.ts",
        "Binary or large file not shown (+0 −0)",
        "",
      ].join("\n"),
    );
    stdout.length = 0;
    expect(await cli(["org", "proposal", "diff", "6", "--stat"])).toBe(0);
    expect(out()).toBe(
      [
        header,
        "  +3 −1  a.ts",
        "  +0 −0  old.ts → new.ts",
        t.org.proposalDiffStat(2, 3, 1),
        "",
      ].join("\n"),
    );
    // No impl: the server's 409.
    server.addProposal("acme", { number: 7 });
    expect(await cli(["org", "proposal", "diff", "7"])).toBe(1);
  });

  it("graph prints the server's smartlog rows, each node's with its PR, proposal, origins and marks, then what it cannot draw and why", async () => {
    server.addProposal("acme", { number: 1 });
    const node = (n: Record<string, unknown>) => ({
      key: n.branch,
      url: `https://github.com/acme/site/pull/${String(n.number)}`,
      title: `PR ${String(n.number)}`,
      draft: false,
      relation: "ahead",
      behind: 0,
      via: [],
      stacked: true,
      stale: false,
      onChain: true,
      off: null,
      fork: false,
      proposal: null,
      origins: [],
      ...n,
    });
    server.orgs.get("acme")!.proposalGraph = {
      repo: "acme/site",
      base: { branch: "dev", head: "aaaaaaaaaaaa", fork: false },
      origins: [{ name: "origin", repo: "up/site" }],
      nodes: [
        node({
          number: 11,
          branch: "feat/a",
          head: "bbbbbbbbbbbb",
          base: "dev",
          parent: "",
          ahead: 2,
          // The base moved on after the stack was built: the bottom layer is stale against it.
          behind: 3,
          relation: "diverged",
          stale: true,
          proposal: { number: 1, title: "A", status: "ready" },
          origins: [
            {
              origin: "origin",
              number: 801,
              url: "u",
              draft: false,
              head: "c",
              relation: "behind",
            },
          ],
        }),
        node({
          number: 12,
          branch: "feat/b",
          head: "cccccccccccc",
          base: "feat/gone",
          parent: "feat/a",
          ahead: 1,
          behind: 2,
          via: [{ number: 9, state: "closed" }],
          stale: true,
        }),
        // An impl branch no PR is open on yet: a node with no number.
        node({
          number: null,
          url: null,
          title: "D",
          branch: "impl/d",
          head: "eeeeeeeeeeee",
          base: "feat/a",
          parent: "feat/a",
          ahead: 1,
          proposal: { number: 3, title: "D", status: "drafting" },
        }),
        node({
          number: 13,
          branch: "feat/c",
          head: "dddddddddddd",
          base: "feat/a",
          parent: "feat/a",
          ahead: 3,
          behind: 4,
          relation: "diverged",
          stacked: false,
          onChain: false,
          off: { reason: "old-line", at: null },
        }),
        // Its declared base leads nowhere: the graph cannot draw it.
        node({
          number: 14,
          branch: "feat/x",
          head: "ffffffffffff",
          base: "gone",
          parent: null,
          ahead: null,
          relation: "unknown",
          stacked: false,
          onChain: false,
          off: { reason: "no-base", at: null },
        }),
      ],
      top: null,
      tops: ["feat/b", "impl/d"],
      rows: [
        { kind: "node", key: "feat/b", cells: ["○ "], behind: null, connector: false },
        { kind: "node", key: "impl/d", cells: ["│ ", "○ "], behind: null, connector: false },
        { kind: "join", key: "feat/a", cells: ["├─", "╯ "], behind: null, connector: false },
        { kind: "node", key: "feat/c", cells: ["│ ", "× "], behind: null, connector: false },
        { kind: "join", key: "feat/a", cells: ["├─", "╯ "], behind: null, connector: false },
        { kind: "node", key: "feat/a", cells: ["○ "], behind: null, connector: false },
        { kind: "base", key: "", cells: ["~ "], behind: 3, connector: false },
      ],
      // The own view: #1's layer and impl/d (proposal #3); #12 and #13 are nobody's proposal.
      ownRows: [
        { kind: "node", key: "impl/d", cells: ["○ "], behind: null, connector: false },
        { kind: "node", key: "feat/a", cells: ["○ "], behind: null, connector: false },
        { kind: "base", key: "", cells: ["~ "], behind: 3, connector: false },
      ],
      unplaced: [
        {
          number: 2,
          title: "B",
          status: "approved",
          implPr: "https://github.com/acme/site/pull/5",
          reason: "merged",
          at: null,
          into: "feat/a",
        },
      ],
      errors: [],
      checkedAt: "2026-09-30T00:00:00.000Z",
      deployments: [],
    };
    expect(await cli(["org", "proposal", "graph", "--all"])).toBe(0);
    expect(out()).toBe(
      [
        // Base on top: the smartlog rows reversed, each join drawn as `├─╮`.
        "acme/site",
        `~  dev aaaaaaaaa ${t.org.graphBaseBehind(3)}`,
        "○  #11 feat/a bbbbbbbbb +2 -3  [stale, behind dev by 3, restack pending]  proposal #1 ready  origin #801 behind",
        "├─╮",
        `│ ×  #13 feat/c ddddddddd +3 -4  [${t.org.graphOffReason("old-line", "#11", "diverged", "feat/a")}]  ${t.org.graphNoProposal()}`,
        "├─╮",
        "│ ○  branch impl/d eeeeeeeee +1  [top]  proposal #3 drafting",
        `○  #12 feat/b ccccccccc +1 -2  [top, via closed #9, stale, restack pending]  ${t.org.graphNoProposal()}`,
        "",
        t.org.graphOffChain(),
        `  #14 feat/x fffffffff  [${t.org.graphOffReason("no-base", "?", "unknown", "gone")}]  ${t.org.graphNoProposal()}`,
        "",
        t.org.graphUnplaced(),
        `  proposal #2 approved  https://github.com/acme/site/pull/5  [${t.org.graphUnplacedReason("merged", "?", "feat/a", "dev")}]`,
        "",
      ].join("\n"),
    );
    // By default only the organization's own part: #12 and #13 are left out and counted, and
    // #14, which carries no proposal, is not listed apart either.
    stdout.length = 0;
    expect(await cli(["org", "proposal", "graph"])).toBe(0);
    expect(out()).toBe(
      [
        `acme/site  ${t.org.graphOthersHidden(2)}`,
        `~  dev aaaaaaaaa ${t.org.graphBaseBehind(3)}`,
        "○  #11 feat/a bbbbbbbbb +2 -3  [stale, behind dev by 3, restack pending]  proposal #1 ready  origin #801 behind",
        "○  branch impl/d eeeeeeeee +1  [top]  proposal #3 drafting",
        "",
        t.org.graphUnplaced(),
        `  proposal #2 approved  https://github.com/acme/site/pull/5  [${t.org.graphUnplacedReason("merged", "?", "feat/a", "dev")}]`,
        "",
      ].join("\n"),
    );
  });

  it("deployment add registers under the caller's identity, with or without a url; a repeat fails, and deployment ls lists what was registered and nothing else", async () => {
    server.addProposal("acme", { number: 1 });
    // Nothing is on the registry by default: this server does not register itself.
    expect(await cli(["org", "proposal", "deployment", "ls"])).toBe(0);
    expect(out()).toBe("");
    expect(
      await cli([
        "org",
        "proposal",
        "deployment",
        "add",
        "desk",
        "--url",
        "http://localhost:53531",
      ]),
    ).toBe(0);
    expect(out()).toContain(t.org.deploymentRegistered("desk", "http://localhost:53531"));
    const post = server.requests.find(
      (r) => r.method === "POST" && r.path.endsWith("/actions/target.register/runs"),
    );
    expect(post?.body).toMatchObject({
      subject: "organization",
      params: { id: "desk", url: "http://localhost:53531" },
      agentId: "dev1",
    });
    stdout.length = 0;
    // A deployment that is not a penguin server: an id and nothing else.
    expect(await cli(["org", "proposal", "deployment", "add", "firmware"])).toBe(0);
    expect(out()).toContain(t.org.deploymentRegistered("firmware", null));
    const bare = server.requests.filter(
      (r) => r.method === "POST" && r.path.endsWith("/actions/target.register/runs"),
    )[1];
    expect(bare?.body).toMatchObject({ params: { id: "firmware" }, agentId: "dev1" });
    expect((bare?.body as { params: object }).params).not.toHaveProperty("url");
    stdout.length = 0;
    expect(
      await cli([
        "org",
        "proposal",
        "deployment",
        "add",
        "desk",
        "--url",
        "http://127.0.0.1:53531",
      ]),
    ).toBe(1);
    stdout.length = 0;
    expect(await cli(["org", "proposal", "deployment", "ls"])).toBe(0);
    expect(out()).toBe(
      [
        "desk  http://localhost:53531  desk-id  agent:dev1  2026-09-02T10:00:00.000Z",
        "firmware  -  -  agent:dev1  2026-09-02T10:00:00.000Z",
        "",
      ].join("\n"),
    );
  });

  it("graph marks each deployment on its layer and lists the ones on no layer", async () => {
    server.addProposal("acme", { number: 1 });
    server.orgs.get("acme")!.proposalGraph = {
      repo: "acme/site",
      base: { branch: "dev", head: "aaaaaaaaaaaa", fork: false },
      origins: [],
      nodes: [
        {
          key: "feat/a",
          number: 11,
          url: "https://github.com/acme/site/pull/11",
          title: "PR 11",
          draft: false,
          branch: "feat/a",
          head: "bbbbbbbbbbbb",
          base: "dev",
          parent: "",
          relation: "ahead",
          ahead: 2,
          behind: 0,
          via: [],
          stacked: true,
          stale: false,
          onChain: true,
          off: null,
          fork: false,
          proposal: null,
          origins: [],
        },
      ],
      top: "feat/a",
      tops: ["feat/a"],
      rows: [
        { kind: "node", key: "feat/a", cells: ["○ "], behind: null, connector: false },
        { kind: "base", key: "", cells: ["~ "], behind: null, connector: false },
      ],
      // feat/a carries no proposal but a proposal's PR is stacked on it: a connector.
      ownRows: [
        { kind: "node", key: "feat/a", cells: ["○ "], behind: null, connector: true },
        { kind: "base", key: "", cells: ["~ "], behind: null, connector: false },
      ],
      unplaced: [],
      errors: [],
      checkedAt: "2026-09-30T00:00:00.000Z",
      deployments: [
        {
          id: "here",
          url: "http://h:0",
          commit: "bbbbbbbbbbbb",
          describe: "v1-1-gbbbbbbb",
          at: "feat/a",
          relation: "same",
          ahead: 0,
          error: null,
        },
        {
          id: "old",
          url: "http://h:1",
          commit: "aaaaaaaaaaaa",
          describe: "v1",
          at: "",
          relation: "same",
          ahead: 0,
          error: null,
        },
        {
          id: "late",
          url: "http://h:2",
          commit: "eeeeeeeeeeee",
          describe: "v1-9-geeeeeee",
          at: "feat/a",
          relation: "ahead",
          ahead: 3,
          error: null,
        },
        {
          id: "local",
          url: "http://h:3",
          commit: "fffffffff",
          describe: "v1-5-gfffffffff",
          at: null,
          relation: null,
          ahead: null,
          error: null,
        },
        {
          id: "firmware",
          url: null,
          commit: null,
          describe: null,
          at: null,
          relation: null,
          ahead: null,
          error: "the deployment has no url, so nothing reports the commit it runs",
        },
        {
          id: "dark",
          url: "http://h:4",
          commit: null,
          describe: null,
          at: null,
          relation: null,
          ahead: null,
          error: "/api/install answered 404",
        },
      ],
    };
    expect(await cli(["org", "proposal", "graph"])).toBe(0);
    expect(out()).toBe(
      [
        "acme/site",
        "~  dev aaaaaaaaa  @old aaaaaaaaa",
        `○  #11 feat/a bbbbbbbbb +2  [top]  ${t.org.graphNoProposal()}  [connector]  @here bbbbbbbbb  @late eeeeeeeee +3`,
        "",
        t.org.graphDeploymentsOff(),
        "  @local fffffffff  v1-5-gfffffffff  http://h:3",
        "  @firmware ?  -  -  (the deployment has no url, so nothing reports the commit it runs)",
        "  @dark ?  -  http://h:4  (/api/install answered 404)",
        "",
      ].join("\n"),
    );
  });

  it("material add, feedback and the status commands post their bodies with the caller's identity", async () => {
    server.addProposal("acme", { number: 5 });
    expect(
      await cli([
        "org",
        "proposal",
        "material",
        "add",
        "5",
        "pr=https://github.com/acme/site/pull/9",
        "--label",
        "PR 9",
      ]),
    ).toBe(0);
    expect(lastAction("proposal.material")).toEqual(
      fromDesk("proposal:5", {
        kind: "pr",
        url: "https://github.com/acme/site/pull/9",
        label: "PR 9",
      }),
    );
    expect(out()).toBe(`${t.org.proposalMaterialAdded(5, "pr")}\n`);
    expect(await cli(["org", "proposal", "material", "add", "5", "video=https://x"])).toBe(1);
    expect(err()).toContain(t.org.proposalMaterialInvalid("video=https://x"));

    stdout.length = 0;
    expect(
      await cli(["org", "proposal", "feedback", "5", "-m", "Crashes on boot", "--runtime"]),
    ).toBe(0);
    expect(lastAction("proposal.feedback")).toEqual(
      fromDesk("proposal:5", { text: "Crashes on boot", runtime: true }),
    );
    expect(out()).toBe(`${t.org.proposalFeedbackRecorded(5)}\n`);

    for (const [command, status] of [
      ["ready", "ready"],
      ["approve", "approved"],
      ["merged", "merged"],
    ] as const) {
      stdout.length = 0;
      expect(await cli(["org", "proposal", command, "5"])).toBe(0);
      expect(lastAction(`proposal.${command}`)).toEqual(fromDesk("proposal:5", {}));
      expect(out()).toBe(`${t.org.proposalStatusSet(5, status)}\n`);
    }
    stdout.length = 0;
    expect(await cli(["org", "proposal", "reject", "5", "--reason", "Out of scope"])).toBe(0);
    // An employee rejects as itself: the desk's identity rides with the reason.
    expect(lastAction("proposal.reject")).toEqual(
      fromDesk("proposal:5", { reason: "Out of scope" }),
    );
    expect(out()).toBe(`${t.org.proposalStatusSet(5, "rejected")}\n`);
    expect(t.org.proposalRejectDesc).not.toContain("(a person)");
  });

  it("conclude sends the discussion's conclusion from inside it, or from a person naming it", async () => {
    // The CLI runs inside the discussion: PENGUIN_SESSION_ID is the discussion's session.
    server.addProposal("acme", {
      number: 6,
      discussions: [
        { sessionId: DESK_SESSION, agentId: "dev1", by: "user:admin", at: "x", concluded: null },
        { sessionId: "disc-2", agentId: "dev1", by: "user:admin", at: "x", concluded: null },
      ],
    });
    expect(await cli(["org", "proposal", "conclude", "6", "-m", "Keep the digest."])).toBe(0);
    expect(lastAction("proposal.conclude")).toEqual(
      fromDesk(`discussion:6/${DESK_SESSION}`, { text: "Keep the digest." }),
    );
    expect(out()).toBe(`${t.org.proposalConcluded(6, "dev1")}\n`);

    // A person outside any session names the discussion; without it nothing is sent.
    delete process.env.PENGUIN_SESSION_ID;
    delete process.env.PENGUIN_AGENT_ID;
    const before = server.requests.length;
    expect(await cli(["org", "proposal", "conclude", "6", "-m", "x"])).toBe(1);
    expect(err()).toContain(t.org.proposalDiscussionMissing);
    expect(server.requests.length).toBe(before);
    stdout.length = 0;
    expect(
      await cli(["org", "proposal", "conclude", "6", "--discussion", "disc-2", "-m", "Agreed."]),
    ).toBe(0);
    expect(lastAction("proposal.conclude")).toEqual({
      subject: "discussion:6/disc-2",
      params: { text: "Agreed." },
      via: "cli",
    });
    // An unknown discussion is the server's 404, passed through.
    expect(await cli(["org", "proposal", "conclude", "6", "--discussion", "nope", "-m", "x"])).toBe(
      1,
    );
    expect(err()).toContain("discussion_not_found");
  });

  it("comments prints the text with the passages marked under --pending, and resolve posts the note", async () => {
    server.addProposal("acme", {
      number: 4,
      revision: 1,
      sections: [{ id: "s1", heading: "Change", paragraphs: [{ id: "p1", text: "Alpha\nmore" }] }],
      comments: [
        {
          id: "c1",
          sectionId: "s1",
          range: { start: 0, end: 5 },
          quote: "Alpha",
          paragraphId: "p1",
          revision: 1,
          text: "Say who calls it",
          by: "user:admin",
          at: "2026-09-21T00:00:00Z",
          batchId: "b1",
        },
        {
          id: "c2",
          sectionId: "s1",
          range: { start: 6, end: 10 },
          quote: "more",
          paragraphId: "p1",
          revision: 1,
          text: "Pending one",
          by: "user:admin",
          at: "2026-09-21T00:00:00Z",
          batchId: null,
        },
        {
          id: "c3",
          sectionId: "s1",
          range: { start: 0, end: 5 },
          quote: "Older",
          revision: 0,
          text: "Done already",
          by: "user:admin",
          at: "2026-09-21T00:00:00Z",
          batchId: "b0",
          resolved: { by: "agent:dev1", at: "2026-09-21T00:00:00Z", text: "Rewritten" },
        },
      ],
    });
    expect(await cli(["org", "proposal", "comments", "4", "--pending"])).toBe(0);
    expect(lastRequest("GET", "/proposals/4/comments")?.search).toContain("pending=1");
    expect(out()).toBe(
      "## Change\n\n⟦c1⟧Alpha⟦/c1⟧\nmore\n\n### Comments\n\n⟦c1⟧ user:admin (open): Say who calls it\n",
    );

    stdout.length = 0;
    expect(await cli(["org", "proposal", "comments", "4"])).toBe(0);
    const text = out();
    expect(text).toContain("⟦c1⟧Alpha⟦/c1⟧\n⟦c2⟧more⟦/c2⟧");
    expect(text).toContain("⟦c2⟧ user:admin (pending): Pending one");
    expect(text).toContain("⟦c3⟧ user:admin (resolved: Rewritten): Done already");
    expect(text).not.toContain("range");

    stdout.length = 0;
    expect(await cli(["org", "proposal", "resolve", "4", "c1", "-m", "Named the caller"])).toBe(0);
    expect(lastAction("proposal.resolve")).toEqual(
      fromDesk("comment:4/c1", { text: "Named the caller" }),
    );
    expect(out()).toBe(`${t.org.proposalCommentResolved(4, "c1")}\n`);
    expect(await cli(["org", "proposal", "resolve", "4", "nope"])).toBe(1);
    expect(err()).toContain("comment_not_found");
  });

  it("an ambiguous Action key fails with the exact invocation of each contribution answering it", async () => {
    server.addProposal("acme", { number: 5 });
    org().actionConflicts = {
      "proposal.approve": ["company-proposals.action.approve", "acme.action.approve"],
    };
    expect(await cli(["org", "proposal", "approve", "5"])).toBe(1);
    expect(err()).toContain("action_ambiguous");
    expect(err()).toContain(`  penguin org action exec company-proposals.action.approve\n`);
    expect(err()).toContain(`  penguin org action exec acme.action.approve\n`);
  });

  it("says the plugin is missing when the proposals routes answer a plain 404", async () => {
    delete org().proposals;
    expect(await cli(["org", "proposal", "ls"])).toBe(1);
    expect(err()).toBe(`${t.error(t.org.proposalsPluginMissing())}\n`);
    // A 404 that names an organization thing is that thing's, not the plugin's absence.
    server.orgs.clear();
    expect(await cli(["org", "proposal", "ls"])).toBe(1);
    expect(err()).toContain("org_not_found");
  });
});
