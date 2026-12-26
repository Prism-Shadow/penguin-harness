import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  browserCommand,
  appPagePath,
  browserUrl,
  cliEntryFor,
  describeReadinessFailure,
  registerServerCommand,
  registerWebCommand,
  resolvePort,
  supervisorDecision,
  waitForReady,
} from "../src/commands/serve.js";
import { getMessages } from "../src/messages/index.js";

describe("resolvePort (option > env var > default)", () => {
  it("uses the default port when neither is given", () => {
    expect(resolvePort(undefined, undefined)).toBe(DEFAULT_PORT);
    expect(resolvePort(undefined, "")).toBe(DEFAULT_PORT); // an empty string counts as unset
  });
  it("takes the env var when only the env var is set", () => {
    expect(resolvePort(undefined, "8080")).toBe(8080);
  });
  it("the option beats the env var", () => {
    expect(resolvePort("9000", "8080")).toBe(9000);
  });
  it("throws on invalid values (non-integer / out of range)", () => {
    expect(() => resolvePort("abc", undefined)).toThrow(/abc/);
    expect(() => resolvePort("3.14", undefined)).toThrow();
    expect(() => resolvePort("-1", undefined)).toThrow();
    expect(() => resolvePort("65536", undefined)).toThrow();
    expect(() => resolvePort(undefined, "not-a-port")).toThrow(/not-a-port/);
  });
});

describe("browserCommand (picks the open command per platform)", () => {
  const url = "http://127.0.0.1:7364/";
  it("darwin → open", () => {
    expect(browserCommand("darwin", url)).toEqual({ command: "open", args: [url] });
  });
  it("win32 -> cmd /c start (empty title placeholder before the URL)", () => {
    expect(browserCommand("win32", url)).toEqual({
      command: "cmd",
      args: ["/c", "start", "", url],
    });
  });
  it("other platforms (linux etc.) -> xdg-open", () => {
    expect(browserCommand("linux", url)).toEqual({ command: "xdg-open", args: [url] });
    expect(browserCommand("freebsd", url)).toEqual({ command: "xdg-open", args: [url] });
  });
});

describe("browserUrl (wildcard listen addresses map to 127.0.0.1)", () => {
  it("a regular host is joined as-is", () => {
    expect(browserUrl(DEFAULT_HOST, 7364)).toBe("http://127.0.0.1:7364/");
    expect(browserUrl("192.168.1.2", 8080)).toBe("http://192.168.1.2:8080/");
  });
  it("the browser URL uses 127.0.0.1 for 0.0.0.0 / ::", () => {
    expect(browserUrl("0.0.0.0", 7364)).toBe("http://127.0.0.1:7364/");
    expect(browserUrl("::", 7364)).toBe("http://127.0.0.1:7364/");
  });
});

describe("registerServerCommand / registerWebCommand (command registration)", () => {
  it("fills in the server and web nodes; web defaults to open=true (--no-open turns it off)", () => {
    const program = new Command();
    const t = getMessages("en");
    const server = program.command("server");
    registerServerCommand(server, t);
    const web = program.command("web");
    registerWebCommand(web, t);
    expect(server.options.map((o) => o.long)).toEqual(["--port", "--host"]);
    expect(web.options.map((o) => o.long)).toContain("--no-open");
    expect(web.opts().open).toBe(true);
  });
});

describe("cliEntryFor (the entry advertised for the web self-update)", () => {
  it("advertises only entries plain node can re-run (.js/.mjs/.cjs), resolved absolute", () => {
    // Expectations go through path.resolve too: on win32 an absolute POSIX-style input
    // gains a drive prefix and backslashes, and the contract is "resolved", not a literal.
    expect(cliEntryFor("/opt/penguin/lib/dist/index.js")).toBe(
      path.resolve("/opt/penguin/lib/dist/index.js"),
    );
    expect(cliEntryFor("/x/cli.MJS")).toBe(path.resolve("/x/cli.MJS"));
    expect(cliEntryFor("/x/cli.cjs")).toBe(path.resolve("/x/cli.cjs"));
  });
  it("refuses a tsx dev entry and a missing argv[1] (the endpoint then reports unsupported)", () => {
    expect(cliEntryFor("/repo/packages/cli/src/index.ts")).toBeNull();
    expect(cliEntryFor(undefined)).toBeNull();
    expect(cliEntryFor("")).toBeNull();
  });
});

describe("supervisorDecision (the service child's exit → respawn or exit)", () => {
  it("relaunches the service only on the restart code, and only while not stopping", () => {
    expect(supervisorDecision({ code: 75, signal: null }, false)).toEqual({ action: "respawn" });
    // The supervisor was told to stop (Ctrl+C reached it too): the child's last word is moot.
    expect(supervisorDecision({ code: 75, signal: null }, true)).toEqual({
      action: "exit",
      code: 75,
    });
  });

  it("passes every other exit through, and reads a signal death as failure", () => {
    expect(supervisorDecision({ code: 0, signal: null }, false)).toEqual({
      action: "exit",
      code: 0,
    });
    expect(supervisorDecision({ code: 3, signal: null }, false)).toEqual({
      action: "exit",
      code: 3,
    });
    expect(supervisorDecision({ code: null, signal: "SIGKILL" }, false)).toEqual({
      action: "exit",
      code: 1,
    });
    expect(supervisorDecision({ code: null, signal: null }, true)).toEqual({
      action: "exit",
      code: 0,
    });
  });
});

describe("readiness probe diagnostics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports a successful HTTP response as ready regardless of its status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));

    await expect(waitForReady("http://127.0.0.1:7364/", 0, 0)).resolves.toEqual({
      ready: true,
    });
  });

  it("keeps polling after failed probes and reports ready once a response arrives", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(new Response(null, { status: 200 }));

    await expect(waitForReady("http://127.0.0.1:7364/", 5_000, 0)).resolves.toEqual({
      ready: true,
    });
  });

  it("retains the nested undici error from the last failed probe", async () => {
    const cause = Object.assign(new Error("Connect Timeout Error"), {
      code: "UND_ERR_CONNECT_TIMEOUT",
    });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      Object.assign(new TypeError("fetch failed"), { cause }),
    );

    await expect(waitForReady("http://127.0.0.1:7364/", 0, 0)).resolves.toEqual({
      ready: false,
      failure: {
        kind: "timeout",
        detail: "UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error",
      },
    });
  });

  it.each([
    ["ECONNREFUSED", "refused"],
    ["ECONNRESET", "reset"],
    ["EACCES", "permission"],
    ["ENOTFOUND", "dns"],
  ] as const)("classifies %s failures as %s", (code, kind) => {
    expect(describeReadinessFailure(Object.assign(new Error("probe failed"), { code }))).toEqual({
      kind,
      detail: `${code}: probe failed`,
    });
  });

  it("classifies the probe's own 1s abort (DOMException TimeoutError) as a timeout", () => {
    expect(
      describeReadinessFailure(
        new DOMException("The operation was aborted due to timeout", "TimeoutError"),
      ),
    ).toEqual({
      kind: "timeout",
      detail: "TimeoutError: The operation was aborted due to timeout",
    });
  });

  it("digs the connect error out of an empty-message AggregateError (multi-address host)", () => {
    const aggregate = Object.assign(
      new AggregateError([
        Object.assign(new Error("connect ECONNREFUSED ::1:7364"), { code: "ECONNREFUSED" }),
        Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:7364"), { code: "ECONNREFUSED" }),
      ]),
      { code: "ECONNREFUSED" },
    );
    const error = Object.assign(new TypeError("fetch failed"), { cause: aggregate });

    expect(describeReadinessFailure(error)).toEqual({
      kind: "refused",
      detail: "ECONNREFUSED: connect ECONNREFUSED ::1:7364",
    });
  });

  it("includes actionable localized firewall guidance for connection timeouts", () => {
    const detail = "UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error";
    const url = "http://127.0.0.1:7364/";
    for (const lang of ["en", "zh"] as const) {
      const timeout = getMessages(lang).webProbeFailed(url, detail, "timeout", 7364);
      // Actionable means naming the port the user has to let through, not just reporting a
      // timeout; the probe error stays visible either way.
      expect(timeout, lang).toContain("7364");
      expect(timeout, lang).toContain(detail);
      // The kind picks the hint: a timeout must not read like a refused connection.
      expect(timeout, lang).not.toBe(
        getMessages(lang).webProbeFailed(url, detail, "refused", 7364),
      );
    }
  });
});

describe("appPagePath (--app <project>/<agent>/<workflow>[/<tab>])", () => {
  it("maps the spec to the Web App's full-page route, segments encoded", () => {
    expect(appPagePath("default_project/default_agent/todo")).toBe(
      "app/default_project/default_agent/todo",
    );
    expect(appPagePath("p 1/a/w")).toBe("app/p%201/a/w");
    // A workflow contributes its tabs; a fourth segment names one by its key.
    expect(appPagePath("p/a/todo/stats")).toBe("app/p/a/todo/stats");
  });
  it("refuses anything but three or four non-empty segments", () => {
    for (const bad of ["todo", "p/a", "p/a/w/x/y", "p//w", "/a/w", "p/a/w/"]) {
      expect(() => appPagePath(bad)).toThrow(/Invalid --app/);
    }
  });
});

describe("starting and no-platform 503 handling", () => {
  const servers: Array<http.Server | net.Server> = [];
  const dirs: string[] = [];
  const origHome = process.env.PENGUIN_HOME;
  const STARTING_HTTP =
    "HTTP/1.1 503 Service Unavailable\r\n" +
    "Retry-After: 1\r\n" +
    "Cache-Control: no-store\r\n" +
    "Content-Type: text/plain; charset=utf-8\r\n" +
    "Content-Length: 26\r\n" +
    "Connection: close\r\n\r\n" +
    "penguin-server is starting";

  afterEach(async () => {
    vi.restoreAllMocks();
    if (origHome === undefined) delete process.env.PENGUIN_HOME;
    else process.env.PENGUIN_HOME = origHome;
    process.exitCode = undefined;
    for (const s of servers.splice(0)) {
      if ("closeAllConnections" in s) s.closeAllConnections();
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  async function listen(handler: http.RequestListener): Promise<{ url: string; port: number }> {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    return { url: `http://127.0.0.1:${port}/`, port };
  }

  async function freePort(): Promise<number> {
    const reserved = net.createServer();
    await new Promise<void>((resolve) => reserved.listen(0, "127.0.0.1", resolve));
    const { port } = reserved.address() as { port: number };
    await new Promise<void>((resolve) => reserved.close(() => resolve()));
    return port;
  }

  function makeRoot(prefix: string, lockPort?: number): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dirs.push(root);
    if (lockPort !== undefined) {
      fs.writeFileSync(
        path.join(root, "server.lock"),
        JSON.stringify({ pid: process.pid, port: lockPort, startedAt: new Date().toISOString() }),
      );
    }
    process.env.PENGUIN_HOME = root;
    return root;
  }

  function send503(res: http.ServerResponse, body: string, retryAfter?: string): void {
    res.writeHead(503, {
      ...(retryAfter ? { "retry-after": retryAfter } : {}),
      "cache-control": "no-store",
      "content-type": "text/plain; charset=utf-8",
    });
    res.end(body);
  }

  async function runWeb(args: string[]): Promise<{ out: string; err: string }> {
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const program = new Command();
      registerWebCommand(program.command("web"), getMessages("en"));
      await program.parseAsync(["node", "penguin", "web", ...args]);
      return {
        out: stdout.mock.calls.map(([s]) => String(s)).join(""),
        err: stderr.mock.calls.map(([s]) => String(s)).join(""),
      };
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  }

  it("recovers from a transient reset and repeated starting 503 responses, announcing once", async () => {
    let hits = 0;
    const server = net.createServer((socket) => {
      hits += 1;
      socket.once("data", () => {
        if (hits === 1) return socket.resetAndDestroy();
        if (hits <= 3) return socket.end(STARTING_HTTP);
        socket.end(
          "HTTP/1.1 200 OK\r\nContent-Length: 15\r\nConnection: close\r\n\r\n<!doctype html>",
        );
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    const announced = vi.fn();

    const result = await waitForReady(`http://127.0.0.1:${port}/`, 5_000, 10, {
      startingTimeoutMs: 5_000,
      onStarting: announced,
    });

    expect(result).toEqual({ ready: true });
    expect(hits).toBe(4);
    expect(announced).toHaveBeenCalledTimes(1);
  });

  it("recovers from a transient refused port once a listener binds the same port", async () => {
    const port = await freePort();
    let rebound = false;
    const reopen = setTimeout(() => {
      rebound = true;
      const server = http.createServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<!doctype html>");
      });
      servers.push(server);
      server.listen(port, "127.0.0.1");
    }, 60);
    try {
      const result = await waitForReady(`http://127.0.0.1:${port}/`, 5_000, 20, {
        startingTimeoutMs: 5_000,
      });
      expect(rebound).toBe(true);
      expect(result).toEqual({ ready: true });
    } finally {
      clearTimeout(reopen);
    }
  });

  it("fails immediately on no-platform 503 and reports starting detail at deadline", async () => {
    let hits = 0;
    const noPlatform = await listen((_req, res) => {
      hits += 1;
      send503(res, "penguin-server has no running platform: boot failed");
    });
    expect(await waitForReady(noPlatform.url, 5_000, 10, { startingTimeoutMs: 5_000 })).toEqual({
      ready: false,
      failure: {
        kind: "unknown",
        detail: "HTTP 503: penguin-server has no running platform: boot failed",
      },
    });
    expect(hits).toBe(1);

    const stillStarting = await listen((_req, res) =>
      send503(res, "penguin-server is starting", "1"),
    );
    expect(await waitForReady(stillStarting.url, 0, 0)).toEqual({
      ready: false,
      failure: { kind: "unknown", detail: "HTTP 503: penguin-server is starting" },
    });
  });

  it("stops within timeoutMs if the server dies after answering starting", async () => {
    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits += 1;
      res.writeHead(503, {
        "retry-after": "1",
        "cache-control": "no-store",
        "content-type": "text/plain; charset=utf-8",
      });
      res.end("penguin-server is starting", () => {
        server.close();
        server.closeAllConnections();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };

    const result = await waitForReady(`http://127.0.0.1:${port}/`, 150, 10, {
      startingTimeoutMs: 5_000,
    });
    expect(hits).toBe(1);
    expect(result.ready).toBe(false);
    if (!result.ready) expect(result.failure.kind).toBe("refused");
  });

  it("waits on the reuse path when starting and fails cleanly on no-platform 503", async () => {
    let hits = 0;
    const starting = await listen((_req, res) => {
      hits += 1;
      if (hits <= 2) return send503(res, "penguin-server is starting", "1");
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html>");
    });
    const t = getMessages("en");
    makeRoot("penguin-web-reuse-", starting.port);
    const ok = await runWeb(["--no-open"]);
    expect(hits).toBe(3);
    expect(ok.out).toContain(t.webAlreadyRunning(`http://localhost:${starting.port}/`));
    expect(ok.err).toContain(t.client.serverStarting(`http://localhost:${starting.port}/`));
    expect(process.exitCode).toBeUndefined();

    const broken = await listen((_req, res) =>
      send503(res, "penguin-server has no running platform: boom"),
    );
    makeRoot("penguin-web-fail-", broken.port);
    const fail = await runWeb(["--no-open"]);
    expect(fail.out).toBe("");
    expect(fail.err).toContain("boom");
    expect(process.exitCode).toBe(1);
  });

  it("fails promptly without opening a page when a supervised child exits before ready", async () => {
    const root = makeRoot("penguin-web-dead-child-");
    const fakeEntry = path.join(root, "fake-cli.mjs");
    fs.writeFileSync(fakeEntry, "process.exit(4);\n");
    const port = await freePort();
    const saved = {
      argv1: process.argv[1],
      entry: process.env.PENGUIN_CLI_ENTRY,
      child: process.env.PENGUIN_SERVE_CHILD,
      port: process.env.PORT,
      host: process.env.HOST,
    };
    const sigintBefore = new Set(process.listeners("SIGINT"));
    const sigtermBefore = new Set(process.listeners("SIGTERM"));
    process.argv[1] = fakeEntry;
    delete process.env.PENGUIN_SERVE_CHILD;
    const started = Date.now();
    try {
      const { out, err } = await runWeb(["--port", String(port), "--no-open"]);
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(out).toBe("");
      expect(err).toContain("exited with code 4");
      expect(process.exitCode).toBe(4);
    } finally {
      if (saved.argv1 === undefined) process.argv.splice(1, 1);
      else process.argv[1] = saved.argv1;
      for (const [k, v] of [
        ["PENGUIN_CLI_ENTRY", saved.entry],
        ["PENGUIN_SERVE_CHILD", saved.child],
        ["PORT", saved.port],
        ["HOST", saved.host],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      for (const l of process.listeners("SIGINT")) {
        if (!sigintBefore.has(l)) process.removeListener("SIGINT", l);
      }
      for (const l of process.listeners("SIGTERM")) {
        if (!sigtermBefore.has(l)) process.removeListener("SIGTERM", l);
      }
    }
  });
});
