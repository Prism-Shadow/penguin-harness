import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream";
import tls from "node:tls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWebSocketStream, WebSocketServer } from "ws";
import {
  K8S_CHANNEL_V5_PROTOCOL,
  SYS_TLS_CIPHERS,
  SYS_TLS_GROUPS,
  SysClient,
  type MachineEndpoint,
} from "../src/transport/index.js";

const TOKEN = "s".repeat(64);
const hasPqTlsRuntime = (() => {
  if (spawnSync("openssl", ["version"], { stdio: "ignore" }).status !== 0) return false;
  try {
    tls.createSecureContext({
      minVersion: "TLSv1.3",
      maxVersion: "TLSv1.3",
      ecdhCurve: SYS_TLS_GROUPS,
      ciphers: SYS_TLS_CIPHERS,
    });
    return true;
  } catch {
    return false;
  }
})();

function makeSelfSignedP384(dir: string) {
  const keyFile = path.join(dir, "k.pem");
  const certFile = path.join(dir, "c.pem");
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:secp384r1",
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

describe.runIf(hasPqTlsRuntime)("SysClient (PQ TLS 1.3 + v5.channel.k8s.io + forward)", () => {
  let tmpDir = "";
  let keyPem = "";
  let certPem = "";
  let server: https.Server;
  let targetHttp: http.Server;
  let port = 0;
  let targetPort = 0;
  let mode: "bare" | "full" = "bare";
  let opCount = 0;
  let spawnCount = 0;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sys-client-test-"));
    const pair = makeSelfSignedP384(tmpDir);
    keyPem = pair.keyPem;
    certPem = pair.certPem;

    targetHttp = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("tunneled-ok");
    });
    await new Promise<void>((r) => targetHttp.listen(0, "127.0.0.1", r));
    targetPort = (targetHttp.address() as net.AddressInfo).port;

    const spawnWss = new WebSocketServer({
      noServer: true,
      handleProtocols: (p) => (p.has(K8S_CHANNEL_V5_PROTOCOL) ? K8S_CHANNEL_V5_PROTOCOL : false),
    });
    const fwdWss = new WebSocketServer({ noServer: true });

    server = https.createServer(
      {
        key: pair.keyPem,
        cert: pair.certPem,
        minVersion: "TLSv1.3",
        maxVersion: "TLSv1.3",
        ecdhCurve: SYS_TLS_GROUPS,
        ciphers: SYS_TLS_CIPHERS,
      },
      (req, res) => {
        if (req.headers.origin !== undefined || req.headers.authorization !== `Bearer ${TOKEN}`) {
          res.writeHead(401).end();
          return;
        }
        if (req.url === "/api/v1/sys/health" && req.method === "GET") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              ok: true,
              mode,
              node: process.version,
              openssl: process.versions.openssl,
            }),
          );
          return;
        }
        if (req.url === "/api/v1/sys/promote" && req.method === "POST") {
          mode = "full";
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true, mode: "full" }));
          return;
        }
        if (req.url === "/api/v1/sys/op" && req.method === "GET") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ count: opCount }));
          return;
        }
        if (req.url === "/api/v1/sys/op" && req.method === "POST") {
          opCount += 1;
          if (req.headers["x-drop"] === "mid-body") {
            res.writeHead(200, { "content-type": "application/json", "content-length": "64" });
            res.write('{"partial":');
            setImmediate(() => req.socket.destroy());
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ count: opCount }));
          return;
        }
        res.writeHead(404).end();
      },
    );

    server.on("upgrade", (req, socket, head) => {
      if (req.headers.origin !== undefined || req.headers.authorization !== `Bearer ${TOKEN}`) {
        socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
        return;
      }
      const url = new URL(req.url ?? "/", "https://localhost");
      if (url.pathname === "/api/v1/sys/spawn") {
        spawnWss.handleUpgrade(req, socket, head, (ws) => {
          const cmd = url.searchParams.getAll("command");
          const env: NodeJS.ProcessEnv = { ...process.env };
          for (const e of url.searchParams.getAll("env")) {
            const idx = e.indexOf("=");
            if (idx > 0) env[e.slice(0, idx)] = e.slice(idx + 1);
          }
          spawnCount += 1;
          if (env.TEST_DROP_WS === "1") {
            ws.send(Buffer.concat([Buffer.from([1]), Buffer.from("started")]), { binary: true });
            setImmediate(() => ws.terminate());
            return;
          }
          const proc = spawn(cmd[0]!, cmd.slice(1), {
            cwd: url.searchParams.get("cwd") || undefined,
            env,
            stdio: [url.searchParams.get("stdin") === "true" ? "pipe" : "ignore", "pipe", "pipe"],
          });
          proc.stdout?.on("data", (c: Buffer) => {
            if (ws.readyState === ws.OPEN) {
              ws.send(Buffer.concat([Buffer.from([1]), c]), { binary: true });
            }
          });
          proc.stderr?.on("data", (c: Buffer) => {
            if (ws.readyState === ws.OPEN) {
              ws.send(Buffer.concat([Buffer.from([2]), c]), { binary: true });
            }
          });
          proc.on("error", (err) => {
            if (ws.readyState !== ws.OPEN) return;
            ws.send(
              Buffer.concat([
                Buffer.from([3]),
                Buffer.from(JSON.stringify({ status: "Failure", message: err.message })),
              ]),
              { binary: true },
            );
            ws.close(1000);
          });
          proc.once("close", (code) => {
            if (ws.readyState !== ws.OPEN) return;
            const status =
              code === 0
                ? { metadata: {}, status: "Success" }
                : {
                    metadata: {},
                    status: "Failure",
                    reason: "NonZeroExitCode",
                    details: { causes: [{ reason: "ExitCode", message: String(code ?? 1) }] },
                  };
            ws.send(Buffer.concat([Buffer.from([3]), Buffer.from(JSON.stringify(status))]), {
              binary: true,
            });
            ws.close(1000);
          });
          ws.on("message", (raw: Buffer) => {
            if (raw[0] === 0 && raw.length > 1) proc.stdin?.write(raw.subarray(1));
            else if (raw[0] === 255 && raw[1] === 0) proc.stdin?.end();
          });
          ws.on("close", () => proc.kill("SIGTERM"));
        });
        return;
      }
      if (url.pathname === "/api/v1/sys/forward") {
        fwdWss.handleUpgrade(req, socket, head, (ws) => {
          const sock = net.connect({
            host: "127.0.0.1",
            port: Number(url.searchParams.get("port")),
          });
          const stream = createWebSocketStream(ws);
          pipeline(stream, sock, () => {});
          pipeline(sock, stream, () => {});
        });
      }
    });

    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as net.AddressInfo).port;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((r) => server.close(() => r())),
      new Promise<void>((r) => targetHttp.close(() => r())),
    ]);
    if (tmpDir !== "") fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("supports health, promote, v5 spawn (binary stdin/stdout/stderr, exit codes, timeout), and MachineEndpoint", async () => {
    const client = new SysClient({
      url: `https://127.0.0.1:${port}`,
      certPem,
      token: TOKEN,
    });
    const endpoint: MachineEndpoint = client;
    try {
      expect(endpoint.address).toBe(`sys:127.0.0.1:${port}`);
      expect((await client.health()).mode).toBe("bare");
      expect(await client.promote()).toEqual({ ok: true, mode: "full" });
      expect((await client.health()).mode).toBe("full");

      // Binary stdin + [255, 0] half-close + separated stdout/stderr + env.
      const bin = Buffer.from([0x00, 0x68, 0x69, 0xff]);
      const ok = await client.spawn(process.execPath, {
        args: [
          "-e",
          "const c=[]; process.stdin.on('data',d=>c.push(d)); process.stdin.on('end',()=>{ process.stdout.write(Buffer.concat(c)); process.stderr.write(process.env.SYS_VAR ?? ''); });",
        ],
        input: bin,
        env: { SYS_VAR: "err-ok" },
      });
      expect(ok.code).toBe(0);
      expect(ok.stdout).toEqual(bin);
      expect(ok.stderr.toString("utf8")).toBe("err-ok");

      // Non-zero exit code & spawn failure.
      const nz = await client.spawn(process.execPath, { args: ["-e", "process.exit(42)"] });
      expect(nz.code).toBe(42);
      const missing = await client.spawn("/nonexistent-sys-client-bin");
      expect(missing.code).toBe(1);
      expect(missing.error).toMatch(/ENOENT/);

      // Timeout terminates remote child cleanly.
      const timed = await client.spawn(process.execPath, {
        args: ["-e", "setTimeout(() => {}, 10000)"],
        timeoutMs: 120,
      });
      expect(timed.timedOut).toBe(true);
      expect(timed.code).toBe(1);

      // MachineEndpoint: stream() with onLine + agent() tunneling HTTP over /forward.
      if (process.platform !== "win32") {
        const lines: string[] = [];
        const streamed = await endpoint.stream("cat", {
          input: Buffer.from("line-1\nline-2\n"),
          onLine: (l) => lines.push(l),
        });
        expect(streamed.code).toBe(0);
        expect(lines).toEqual(["line-1", "line-2"]);
      }

      const body = await new Promise<string>((resolve, reject) => {
        const agent = endpoint.agent(targetPort);
        http
          .get({ host: "127.0.0.1", port: targetPort, path: "/", agent }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => {
              agent.destroy();
              resolve(Buffer.concat(chunks).toString("utf8"));
            });
          })
          .on("error", reject);
      });
      expect(body).toBe("tunneled-ok");
    } finally {
      client.close();
    }
  });

  it("rejects interrupted calls without replay, preserves stderr with spawn error, and scopes address per endpoint", async () => {
    const tunnelGet = (endpoint: MachineEndpoint) =>
      new Promise<string>((resolve, reject) => {
        const agent = endpoint.agent(targetPort);
        const fail = (err: Error) => {
          agent.destroy();
          reject(err);
        };
        http
          .get({ host: "127.0.0.1", port: targetPort, path: "/", agent }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => {
              agent.destroy();
              resolve(Buffer.concat(chunks).toString("utf8"));
            });
            res.on("error", fail);
          })
          .on("error", fail);
      });

    const client = new SysClient({
      url: `https://127.0.0.1:${port}`,
      certPem,
      token: TOKEN,
    });
    const fwdWss2 = new WebSocketServer({ noServer: true });
    const server2 = https.createServer(
      {
        key: keyPem,
        cert: certPem,
        minVersion: "TLSv1.3",
        maxVersion: "TLSv1.3",
        ecdhCurve: SYS_TLS_GROUPS,
        ciphers: SYS_TLS_CIPHERS,
      },
      (_req, res) => res.writeHead(404).end(),
    );
    server2.on("upgrade", (req, socket, head) => {
      if (req.headers.origin !== undefined || req.headers.authorization !== `Bearer ${TOKEN}`) {
        socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
        return;
      }
      const url = new URL(req.url ?? "/", "https://localhost");
      if (url.pathname === "/api/v1/sys/forward") {
        fwdWss2.handleUpgrade(req, socket, head, (ws) => {
          const sock = net.connect({
            host: "127.0.0.1",
            port: Number(url.searchParams.get("port")),
          });
          const stream = createWebSocketStream(ws);
          pipeline(stream, sock, () => {});
          pipeline(sock, stream, () => {});
        });
      }
    });
    await new Promise<void>((r) => server2.listen(0, "127.0.0.1", r));
    const port2 = (server2.address() as net.AddressInfo).port;
    const client2 = new SysClient({
      url: `https://127.0.0.1:${port2}`,
      certPem,
      token: TOKEN,
    });

    try {
      // Compare one successful call, one interrupted mutating call, and the same logical
      // resource after reconnect: the interruption must fail and must not replay the write.
      opCount = 0;
      const first = await client.request("POST", "/api/v1/sys/op");
      expect(first.status).toBe(200);
      expect(JSON.parse(first.body.toString("utf8"))).toEqual({ count: 1 });
      await expect(
        client.request("POST", "/api/v1/sys/op", { headers: { "x-drop": "mid-body" } }),
      ).rejects.toThrow(/closed mid-body|aborted|ECONNRESET/);
      expect((await client.health()).ok).toBe(true);
      const after = await client.request("GET", "/api/v1/sys/op");
      expect(after.status).toBe(200);
      expect(JSON.parse(after.body.toString("utf8"))).toEqual({ count: 2 });

      // Abrupt WebSocket drop after partial stdout fails and does not replay spawn().
      const spawnsBefore = spawnCount;
      const dropped = await client.spawn(process.execPath, { env: { TEST_DROP_WS: "1" } });
      expect(dropped.code).toBe(1);
      expect(dropped.stdout.toString("utf8")).toBe("started");
      expect(dropped.error).toBe("remote exec closed unexpectedly (1006)");
      expect(spawnCount).toBe(spawnsBefore + 1);
      const afterDrop = await client.spawn(process.execPath, {
        args: ["-e", "process.stdout.write('ok')"],
      });
      expect(afterDrop.code).toBe(0);
      expect(afterDrop.stdout.toString("utf8")).toBe("ok");
      expect(spawnCount).toBe(spawnsBefore + 2);

      // Abort settles promptly via ws.terminate() once the remote process has started.
      const ac = new AbortController();
      const aborted = await client.spawn(process.execPath, {
        args: ["-e", "process.stdout.write('ready\\n'); setTimeout(() => {}, 10000);"],
        signal: ac.signal,
        onStdout: () => ac.abort(),
      });
      expect(aborted.code).toBe(1);
      expect(aborted.timedOut).toBe(false);
      expect(aborted.error).toBe("aborted");

      // stream() keeps partial stderr together with timeout error instead of dropping error.
      if (process.platform !== "win32") {
        const timed = await client.stream("printf 'partial-stderr' >&2; sleep 10", {
          input: Buffer.alloc(0),
          timeoutMs: 250,
        });
        expect(timed.timedOut).toBe(true);
        expect(timed.code).toBe(1);
        expect(timed.stderr).toContain("partial-stderr");
        expect(timed.stderr).toContain("timed out");
      }

      // Same MachineEndpoint caller works across a restarted endpoint on a new port;
      // endpoint.address tracks the transport coordinate, not a machine identity.
      expect(await tunnelGet(client)).toBe("tunneled-ok");
      expect(await tunnelGet(client2)).toBe("tunneled-ok");
      expect(client.address).toBe(`sys:127.0.0.1:${port}`);
      expect(client2.address).toBe(`sys:127.0.0.1:${port2}`);
      expect(client.address).not.toBe(client2.address);
    } finally {
      client.close();
      client2.close();
      await new Promise<void>((r) => server2.close(() => r()));
    }
  });
});
