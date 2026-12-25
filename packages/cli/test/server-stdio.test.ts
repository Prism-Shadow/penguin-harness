/**
 * Unit and real E2E tests for `penguin server stdio` (MCP over stdio):
 *
 * - Given `createServerStdioMcp` connected over `StdioServerTransport` (JSON-RPC 2.0 / NDJSON),
 *   an MCP `Client` discovers `server_start`, `server_status`, and `server_stop`, receives
 *   structured outputs, and sees `isError: true` on failures.
 * - Given the built CLI spawned via `StdioClientTransport` (`penguin.js server stdio --root ...`),
 *   `server_start` with P-384 TLS 1.3 bootstrap credentials returns `{ ok: true, pid, port, tls: true }`
 *   immediately on bind (zero polling), enforces 401/403 pre-auth over real TLS 1.3, rejects a
 *   second bootstrap start with `already_running`, and `server_stop` cleanly stops the daemon.
 */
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

const SYS_TLS_GROUPS = "SecP384r1MLKEM1024:MLKEM1024:MLKEM768";
const SYS_TLS_CIPHERS = "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";

const CLI_BIN = fileURLToPath(new URL("../dist/penguin.js", import.meta.url));
const TOKEN = "m".repeat(64);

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

function makeP384Cert(dir: string) {
  const keyFile = path.join(dir, "p384.key");
  const certFile = path.join(dir, "p384.crt");
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-384",
    "-keyout",
    keyFile,
    "-out",
    certFile,
    "-days",
    "1",
    "-nodes",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1",
  ]);
  return { keyPem: fs.readFileSync(keyFile, "utf8"), certPem: fs.readFileSync(certFile, "utf8") };
}

function tlsGet(
  port: number,
  ca: string,
  headers: Record<string, string>,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined> }> {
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
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("createServerStdioMcp (MCP over stdio unit)", () => {
  it("exposes server_start, server_status, and server_stop over StdioServerTransport", async () => {
    const startDetached = vi.fn(async () => ({
      ok: true as const,
      pid: 4242,
      port: 7399,
      tls: true,
    }));
    const readStatus = vi.fn(async () => ({
      running: true,
      pid: 4242,
      port: 7399,
      machineId: "m-1",
    }));
    const stop = vi.fn(async () => ({ ok: true, pid: 4242 }));

    const mcp = createServerStdioMcp({
      defaultRoot: "/tmp/test-root",
      startDetached,
      readStatus,
      stop,
    });

    const clientToServer = new PassThrough();
    const serverToClient = new PassThrough();
    const serverTransport = new StdioServerTransport(clientToServer, serverToClient);
    await mcp.connect(serverTransport);

    // Pair the opposite ends of the same PassThrough streams via a minimal MCP client transport.
    const client = new Client({ name: "unit-test", version: "1.0.0" });
    const clientTransport = new StdioServerTransport(serverToClient, clientToServer);
    await client.connect(clientTransport);

    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        "server_start",
        "server_status",
        "server_stop",
      ]);

      const started = await client.callTool({
        name: "server_start",
        arguments: {
          host: "127.0.0.1",
          port: 7399,
          machine: true,
          bootstrap: { keyPem: "KEY", certPem: "CERT", token: TOKEN },
        },
      });
      expect(started.isError).toBeFalsy();
      expect(started.structuredContent).toEqual({ ok: true, pid: 4242, port: 7399, tls: true });
      expect(startDetached).toHaveBeenCalledWith(
        expect.objectContaining({
          root: "/tmp/test-root",
          host: "127.0.0.1",
          port: 7399,
          machine: true,
          bootstrap: { keyPem: "KEY", certPem: "CERT", token: TOKEN },
        }),
      );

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

describe.runIf(hasPqTlsRuntime && fs.existsSync(CLI_BIN))(
  "penguin server stdio E2E (MCP over stdio -> detached TLS 1.3 server)",
  () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-mcp-stdio-e2e-"));
    let spawnedPid: number | null = null;

    afterAll(() => {
      if (spawnedPid !== null) {
        try {
          process.kill(spawnedPid, "SIGTERM");
        } catch {
          // Already stopped.
        }
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it("starts a detached TLS 1.3 server via MCP stdio, enforces pre-auth, and stops cleanly", async () => {
      const cert = makeP384Cert(tmpDir);
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [CLI_BIN, "server", "stdio", "--root", tmpDir],
        stderr: "pipe",
      });
      const client = new Client({ name: "e2e-hub", version: "1.0.0" });
      await client.connect(transport);

      try {
        const before = await client.callTool({ name: "server_status", arguments: {} });
        expect(before.structuredContent).toMatchObject({ running: false });

        const started = await client.callTool({
          name: "server_start",
          arguments: {
            host: "127.0.0.1",
            port: 0,
            bootstrap: { ...cert, token: TOKEN },
          },
        });
        expect(started.isError).toBeFalsy();
        const bound = started.structuredContent as {
          ok: boolean;
          pid: number;
          port: number;
          tls: boolean;
        };
        expect(bound.ok).toBe(true);
        expect(bound.tls).toBe(true);
        expect(bound.port).toBeGreaterThan(0);
        spawnedPid = bound.pid;

        const noAuth = await tlsGet(bound.port, cert.certPem, {});
        expect(noAuth.status).toBe(401);
        expect(noAuth.headers["cache-control"]).toBe("no-store");

        const withOrigin = await tlsGet(bound.port, cert.certPem, {
          Origin: "null",
          Authorization: `Bearer ${TOKEN}`,
        });
        expect(withOrigin.status).toBe(403);

        const authed = await tlsGet(bound.port, cert.certPem, {
          Authorization: `Bearer ${TOKEN}`,
        });
        expect(authed.status).not.toBe(401);
        expect(authed.status).not.toBe(403);

        const dup = await client.callTool({
          name: "server_start",
          arguments: {
            host: "127.0.0.1",
            port: 0,
            bootstrap: { ...cert, token: TOKEN },
          },
        });
        expect(dup.isError).toBe(true);
        expect(dup.structuredContent).toMatchObject({ ok: false, error: "already_running" });

        const stopped = await client.callTool({ name: "server_stop", arguments: {} });
        expect(stopped.isError).toBeFalsy();
        expect(stopped.structuredContent).toMatchObject({ ok: true, pid: bound.pid });
        spawnedPid = null;
      } finally {
        await client.close();
      }
    }, 30_000);
  },
);
