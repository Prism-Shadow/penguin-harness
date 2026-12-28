import { describe, expect, it } from "vitest";
import {
  emptyMcpForm,
  enableAllTools,
  enablesNoTool,
  entryToTest,
  formToServer,
  parseKeyValueLines,
  permissionOf,
  serverToForm,
} from "@prismshadow/penguin-library-agent/web/agents/mcp-servers-form";

describe("serverToForm", () => {
  it("loads a stdio entry, inferring the transport from command", () => {
    const form = serverToForm({
      name: "fs",
      config: {
        command: "npx",
        args: ["-y", "pkg"],
        env: { A: "1", B: "2" },
        cwd: "/srv",
        timeoutMs: 500,
      },
    });
    expect(form.transport).toBe("stdio");
    expect(form.command).toBe("npx");
    expect(form.argsText).toBe("-y\npkg");
    expect(form.envText).toBe("A=1\nB=2");
    expect(form.cwd).toBe("/srv");
    expect(form.timeoutMs).toBe("500");
    expect(form.extras).toEqual({});
  });

  it("loads the permission override, defaulting an absent or unrecognized value to auto", () => {
    expect(serverToForm({ name: "a", config: { command: "x", permission: "r" } }).permission).toBe(
      "r",
    );
    expect(serverToForm({ name: "a", config: { command: "x" } }).permission).toBe("auto");
    const bad = serverToForm({ name: "a", config: { command: "x", permission: "readonly" } });
    expect(bad.permission).toBe("auto");
    // permission is a known key, so even a bad value stays out of extras.
    expect(bad.extras).toEqual({});
  });

  it("loads an http entry and keeps unknown config keys as extras", () => {
    const form = serverToForm({
      name: "web",
      config: { url: "https://x/mcp", headers: { "x-k": "v" }, futureKey: { nested: true } },
    });
    expect(form.transport).toBe("http");
    expect(form.url).toBe("https://x/mcp");
    expect(form.headersText).toBe("x-k: v");
    expect(form.extras).toEqual({ futureKey: { nested: true } });
  });
});

describe("formToServer", () => {
  it("builds a stdio entry and round-trips through serverToForm", () => {
    const server = {
      name: "fs",
      config: {
        transport: "stdio",
        command: "npx",
        args: ["-y", "pkg"],
        env: { A: "1" },
        cwd: "/srv",
        connectTimeoutMs: 2000,
      },
    };
    const built = formToServer(serverToForm(server));
    expect(built).toEqual({ ok: true, server });
  });

  it("defaults new entries to http, with budget defaults prefilled", () => {
    const form = emptyMcpForm();
    expect(form.transport).toBe("http");
    expect(form.connectTimeoutMs).toBe("10000");
    expect(form.timeoutMs).toBe("120000");
    expect(form.maxOutputLength).toBe("16000");
  });

  it("normalizes budgets equal to the defaults away on save (the entry keeps following default changes)", () => {
    const built = formToServer({
      ...emptyMcpForm(),
      name: "a",
      url: "https://x/mcp",
    });
    expect(built).toEqual({
      ok: true,
      server: { name: "a", config: { transport: "http", url: "https://x/mcp" } },
    });
  });

  it("writes an explicit permission and normalizes auto away", () => {
    const base = { ...emptyMcpForm(), name: "a", url: "https://x/mcp" };
    expect(formToServer({ ...base, permission: "r" as const })).toEqual({
      ok: true,
      server: { name: "a", config: { transport: "http", url: "https://x/mcp", permission: "r" } },
    });
    expect(formToServer({ ...base, permission: "auto" as const })).toEqual({
      ok: true,
      server: { name: "a", config: { transport: "http", url: "https://x/mcp" } },
    });
  });

  it("keeps an entry a plugin installed as the plugin's through an edit, its OAuth block and vault references included", () => {
    const entry = {
      name: "gmail",
      plugin: "gmail",
      config: {
        transport: "http",
        url: "https://gmailmcp.googleapis.com/mcp/v1",
        headers: { "X-Client": "${GMAIL_CLIENT_ID}" },
        oauth: { client_id: "${GMAIL_CLIENT_ID}", client_secret: "${GMAIL_CLIENT_SECRET}" },
      },
    };
    const form = serverToForm(entry);
    expect(form.headersText).toBe("X-Client: ${GMAIL_CLIENT_ID}");
    const saved = formToServer({ ...form, permission: "r" });
    expect(saved.ok && saved.server).toEqual({
      ...entry,
      config: { ...entry.config, permission: "r" },
    });
    // The user's own entry stays the user's.
    const own = formToServer(serverToForm({ name: "mine", config: { url: "https://x.example" } }));
    expect(own.ok && own.server).not.toHaveProperty("plugin");
  });

  it("merges extras back and lets known fields win", () => {
    const form = {
      ...emptyMcpForm(),
      transport: "stdio" as const,
      name: "a",
      command: "x",
      extras: { custom: 1, command: "stale" },
    };
    const built = formToServer(form);
    expect(built).toEqual({
      ok: true,
      server: { name: "a", config: { custom: 1, transport: "stdio", command: "x" } },
    });
  });

  it("requires url for http and validates the scheme", () => {
    const missing = formToServer({ ...emptyMcpForm(), name: "a", transport: "http" });
    expect(missing).toMatchObject({ ok: false, errors: { url: { code: "required" } } });
    const bad = formToServer({ ...emptyMcpForm(), name: "a", transport: "http", url: "ftp://x" });
    expect(bad).toMatchObject({ ok: false, errors: { url: { code: "url_invalid" } } });
  });

  it("collects name, command and budget errors", () => {
    const built = formToServer({
      ...emptyMcpForm(),
      transport: "stdio",
      name: "no spaces",
      timeoutMs: "-3",
    });
    expect(built).toMatchObject({
      ok: false,
      errors: {
        name: { code: "name_charset" },
        command: { code: "required" },
        timeoutMs: { code: "number" },
      },
    });
  });

  it("reports the offending env line", () => {
    const built = formToServer({
      ...emptyMcpForm(),
      transport: "stdio",
      name: "a",
      command: "x",
      envText: "GOOD=1\nbroken-line",
    });
    expect(built).toMatchObject({ ok: false, errors: { env: { code: "kv_line", line: 2 } } });
  });
});

describe("how the model gets at the tools", () => {
  const base = { transport: "http", url: "https://x/mcp" };
  const saved = (config: Record<string, unknown>) => {
    const built = formToServer(serverToForm({ name: "a", config: { ...base, ...config } }));
    return built.ok ? built.server.config : null;
  };

  it("keeps an entry as it is, whether it says so or not", () => {
    for (const config of [
      {},
      { exposure: "direct" },
      { exposure: "on-demand", description: "Issues", enabledTools: ["a", "b"] },
      // No tool at all is something else than no list.
      { enabledTools: [], disabledTools: ["x"], oauth: { scopes: ["read"] } },
      { enabledTools: ["wipe, all"], disabledTools: ["a,b", "c"] },
    ]) {
      expect(saved(config)).toEqual({ ...base, ...config });
    }
  });

  it("writes what was chosen and typed", () => {
    const built = formToServer({
      ...serverToForm({ name: "a", config: { ...base, enabledTools: [] } }),
      exposure: "on-demand",
      description: "  Issues ",
      enabledToolsText: "list\n\n get \nlist",
      disabledToolsText: "",
    });
    expect(built).toEqual({
      ok: true,
      server: {
        name: "a",
        config: {
          ...base,
          exposure: "on-demand",
          description: "Issues",
          enabledTools: ["list", "get"],
        },
      },
    });
  });
});

describe("an entry whose list of enabled tools is empty", () => {
  const form = (config: Record<string, unknown>) =>
    serverToForm({ name: "a", config: { url: "https://x/mcp", ...config } });

  it("is told from one that enables all, until a tool is named or all are enabled", () => {
    expect(enablesNoTool(form({}))).toBe(false);
    expect(enablesNoTool(form({ enabledTools: ["a"] }))).toBe(false);
    const none = form({ enabledTools: [], oauth: {} });
    expect(enablesNoTool(none)).toBe(true);
    expect(enablesNoTool({ ...none, enabledToolsText: "a" })).toBe(false);
    const all = { ...none, extras: enableAllTools(none) };
    expect(enablesNoTool(all)).toBe(false);
    const built = formToServer(all);
    expect(built.ok && built.server.config).toEqual({
      transport: "http",
      url: "https://x/mcp",
      oauth: {},
    });
  });
});

describe("entryToTest", () => {
  // Saved without an explicit transport and with the default permission spelled out: the
  // form's own rebuild of it names the transport and leaves the default out.
  const saved = {
    name: "web",
    config: {
      url: "https://mcp.example.com/mcp",
      headers: { Authorization: "Bearer ${WEB_TOKEN}" },
      permission: "auto",
    },
  };

  it("tests a saved entry as saved while its form still says what it says", () => {
    expect(entryToTest(serverToForm(saved), saved)).toEqual({ ok: true, server: saved });
  });

  it("tests the form's entry once anything changed, and a new entry as the form builds it", () => {
    const moved = entryToTest(
      { ...serverToForm(saved), url: "https://elsewhere.example/mcp" },
      saved,
    );
    expect(moved).toEqual({
      ok: true,
      server: {
        name: "web",
        config: {
          transport: "http",
          url: "https://elsewhere.example/mcp",
          headers: { Authorization: "Bearer ${WEB_TOKEN}" },
        },
      },
    });
    const renamed = entryToTest({ ...serverToForm(saved), name: "web-2" }, saved);
    expect(renamed.ok && renamed.server.name).toBe("web-2");
    expect(entryToTest(serverToForm(saved), undefined)).toEqual(formToServer(serverToForm(saved)));
  });
});

describe("parseKeyValueLines", () => {
  it("parses, trims and skips blank lines", () => {
    expect(parseKeyValueLines(" A=1 \n\nB = 2 ", "=")).toEqual({
      ok: true,
      map: { A: "1", B: "2" },
    });
    expect(parseKeyValueLines("X-Header: a: b", ":")).toEqual({
      ok: true,
      map: { "X-Header": "a: b" },
    });
  });

  it("rejects lines without a separator or key", () => {
    expect(parseKeyValueLines("A=1\nnope", "=")).toEqual({ ok: false, line: 2 });
    expect(parseKeyValueLines("=v", "=")).toEqual({ ok: false, line: 1 });
  });
});

describe("permissionOf", () => {
  it("reports the effective mode of a stored entry", () => {
    expect(permissionOf({ name: "a", config: { command: "x", permission: "rw" } })).toBe("rw");
    expect(permissionOf({ name: "a", config: { command: "x", permission: "auto" } })).toBe("auto");
    expect(permissionOf({ name: "a", config: { command: "x" } })).toBe("auto");
  });
});
