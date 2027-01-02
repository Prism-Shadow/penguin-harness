import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createServerStdioMcp } from "../src/commands/server-stdio.js";

const CLI_BIN = fileURLToPath(new URL("../dist/penguin.js", import.meta.url));
const TOKEN = "m".repeat(64);
const SYS_TLS_GROUPS = "SecP384r1MLKEM1024:MLKEM1024:MLKEM768";
const SYS_TLS_CIPHERS = "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";

const hasPqTlsRuntime = (() => {
  if (spawnSync("openssl", ["version"], { stdio: "ignore" }).status !== 0) return false;
  try {
    tls.createSecureContext({
      minVersion: "TLSv1.3",
      maxVersion: "TLSv1.3",
      ecdhCurve: "SecP384r1MLKEM1024",
      ciphers: "TLS_AES_256_GCM_SHA384",
    });
    return true;
  } catch {
    return false;
  }
})();

function tlsStatus(port: number, ca: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: "127.0.0.1",
        port,
        path: "/",
        agent: false,
        servername: "localhost",
        headers,
        ca,
        minVersion: "TLSv1.3",
        maxVersion: "TLSv1.3",
        ecdhCurve: SYS_TLS_GROUPS,
        ciphers: SYS_TLS_CIPHERS,
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("createServerStdioMcp (MCP over stdio unit)", () => {
  it("exposes server_start, server_status, and server_stop with typed outputSchema", async () => {
    const startDetached = vi.fn(async () => ({ ok: true, pid: 4242, port: 7399, tls: true }));
    const mcp = createServerStdioMcp({
      defaultRoot: "/tmp/test-root",
      startDetached,
      readStatus: async () => ({ running: true, pid: 4242, port: 7399, machineId: "m-1" }),
      stop: async () => ({ ok: true, pid: 4242 }),
    });

    const c2s = new PassThrough();
    const s2c = new PassThrough();
    await mcp.connect(new StdioServerTransport(c2s, s2c));
    const client = new Client({ name: "unit-test", version: "1.0.0" });
    await client.connect(new StdioServerTransport(s2c, c2s));

    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        "server_start",
        "server_status",
        "server_stop",
      ]);
      expect(tools.every((t) => t.outputSchema !== undefined)).toBe(true);

      const started = await client.callTool({
        name: "server_start",
        arguments: {
          host: "127.0.0.1",
          port: 7399,
          machine: true,
          bootstrap: { keyPem: "K", certPem: "C", token: TOKEN },
        },
      });
      expect(started.structuredContent).toEqual({ ok: true, pid: 4242, port: 7399, tls: true });

      const status = await client.callTool({ name: "server_status", arguments: {} });
      expect(status.structuredContent).toEqual({
        running: true,
        pid: 4242,
        port: 7399,
        machineId: "m-1",
      });

      const stopped = await client.callTool({ name: "server_stop", arguments: {} });
      expect(stopped.structuredContent).toEqual({ ok: true, pid: 4242 });
    } finally {
      await client.close();
      await mcp.close();
    }
  });
});

describe.runIf(hasPqTlsRuntime && fs.existsSync(CLI_BIN))("penguin server stdio E2E", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-mcp-stdio-e2e-"));
  let spawnedPid: number | null = null;

  afterAll(() => {
    if (spawnedPid !== null)
      try {
        process.kill(spawnedPid, "SIGTERM");
      } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("starts detached TLS 1.3 server via MCP stdio, enforces pre-auth, rejects duplicate via IPC, and stops cleanly", async () => {
    const key = path.join(tmpDir, "p384.key");
    const cert = path.join(tmpDir, "p384.crt");
    execFileSync("openssl", [
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:P-384",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1",
    ]);
    const bootstrap = {
      keyPem: fs.readFileSync(key, "utf8"),
      certPem: fs.readFileSync(cert, "utf8"),
      token: TOKEN,
    };

    const envFile = path.join(tmpDir, "custom.env");
    const wrongHome = path.join(tmpDir, "wrong-parent-home");
    fs.writeFileSync(envFile, `PENGUIN_HOME=${tmpDir}\nDOTENV_CONFIG_QUIET=false\n`);
    const childEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) childEnv[k] = v;
    }
    childEnv.PENGUIN_HOME = wrongHome;
    childEnv.DOTENV_CONFIG_PATH = envFile;
    childEnv.DOTENV_CONFIG_OVERRIDE = "1";
    childEnv.DOTENV_CONFIG_DEBUG = "true";
    childEnv.DOTENV_CONFIG_QUIET = "false";

    const client = new Client({ name: "e2e-hub", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [CLI_BIN, "server", "stdio"],
        env: childEnv,
        stderr: "pipe",
      }),
    );
    try {
      expect(
        (await client.callTool({ name: "server_status", arguments: {} })).structuredContent,
      ).toMatchObject({ running: false });

      const started = await client.callTool({
        name: "server_start",
        arguments: { host: "127.0.0.1", port: 0, bootstrap },
      });
      const bound = started.structuredContent as {
        ok: boolean;
        pid: number;
        port: number;
        tls: boolean;
      };
      expect(bound).toMatchObject({ ok: true, tls: true });
      expect(fs.existsSync(path.join(tmpDir, "logs", "server.log"))).toBe(true);
      expect(fs.existsSync(wrongHome)).toBe(false);
      spawnedPid = bound.pid;

      expect(await tlsStatus(bound.port, bootstrap.certPem, {})).toBe(401);
      expect(
        await tlsStatus(bound.port, bootstrap.certPem, {
          Origin: "null",
          "x-penguin-bootstrap": TOKEN,
        }),
      ).toBe(403);
      const authed = await tlsStatus(bound.port, bootstrap.certPem, {
        "x-penguin-bootstrap": TOKEN,
      });
      expect(authed).not.toBe(401);
      expect(authed).not.toBe(403);

      const dup = await client.callTool({
        name: "server_start",
        arguments: { host: "127.0.0.1", port: 0, bootstrap },
      });
      expect(dup.isError).toBe(true);
      expect(dup.structuredContent).toMatchObject({
        ok: false,
        error: "already_running",
        pid: bound.pid,
        port: bound.port,
      });

      const stopped = await client.callTool({ name: "server_stop", arguments: {} });
      expect(stopped.structuredContent).toMatchObject({ ok: true, pid: bound.pid });
      spawnedPid = null;
    } finally {
      await client.close();
    }
  }, 30_000);
});
