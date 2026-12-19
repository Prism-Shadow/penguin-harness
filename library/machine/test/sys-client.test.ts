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
  let certPem = "";
  let server: https.Server;
  let targetHttp: http.Server;
  let port = 0;
  let targetPort = 0;
  let mode: "bare" | "full" = "bare";

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sys-client-test-"));
    const pair = makeSelfSignedP384(tmpDir);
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
          const proc = spawn(cmd[0]!, cmd.slice(1), {
            cwd: url.searchParams.get("cwd") || undefined,
            env,
            stdio: [url.searchParams.get("stdin") === "true" ? "pipe" : "ignore", "pipe", "pipe"],
          });
          proc.stdout?.on("data", (c: Buffer) =>
            ws.send(Buffer.concat([Buffer.from([1]), c]), { binary: true }),
          );
          proc.stderr?.on("data", (c: Buffer) =>
            ws.send(Buffer.concat([Buffer.from([2]), c]), { binary: true }),
          );
          proc.on("error", (err) => {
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
});
