/**
 * Integration tests for TLS 1.3 bootstrap and listener-boundary pre-auth in `hmr/listener.ts`:
 *
 * - Given `bindServer({ tls, authorize })`, `server.tls` is true and HTTPS serves TLS 1.3.
 * - Given unauthorized HTTP requests (missing Bearer, any `Origin`, disallowed `Host`), the
 *   listener fails closed with `401`/`403` and `Cache-Control: no-store` without invoking `target`.
 * - Given authorized HTTP requests, the listener forwards to `target.fetch`.
 * - Given unauthorized WebSocket `upgrade` requests, the listener refuses with `401`/`403` before
 *   any downstream `upgrade` listener runs; authorized upgrades reach downstream listeners.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  SYS_TLS_CIPHERS,
  SYS_TLS_GROUPS,
  createSysAuthorizer,
  sysHttpsServerOptions,
  validateSysBootstrap,
} from "@prismshadow/penguin-library-sys/bootstrap";
import { bindServer, type BoundServer } from "../src/hmr/listener.js";

const TOKEN = "t".repeat(64);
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

function tlsRequest(
  port: number,
  ca: string,
  headers: Record<string, string>,
  requestPath = "/probe",
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: "127.0.0.1",
        port,
        path: requestPath,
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
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function tlsUpgrade(
  port: number,
  ca: string,
  headers: Record<string, string>,
): Promise<{ upgraded: boolean; status: number }> {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: "127.0.0.1",
      port,
      path: "/ws",
      agent: false,
      servername: "localhost",
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": Buffer.from("0123456789abcdef").toString("base64"),
        "Sec-WebSocket-Version": "13",
        ...headers,
      },
      ca,
      minVersion: "TLSv1.3",
      maxVersion: "TLSv1.3",
      ecdhCurve: SYS_TLS_GROUPS,
      ciphers: SYS_TLS_CIPHERS,
    });
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      resolve({ upgraded: true, status: res.statusCode ?? 101 });
    });
    req.on("response", (res) => {
      res.resume();
      res.on("end", () => resolve({ upgraded: false, status: res.statusCode ?? 0 }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe.runIf(hasPqTlsRuntime)("bindServer TLS 1.3 + pre-auth gate", () => {
  let tmpDir: string;
  let ca: string;
  let server: BoundServer;
  const fetchSpy = vi.fn(() => new Response("served", { status: 200 }));
  const upgradeSpy = vi.fn((_req, socket) => {
    socket.end(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
  });

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-server-tls-"));
    const cert = makeP384Cert(tmpDir);
    ca = cert.certPem;
    const bootstrap = validateSysBootstrap({ ...cert, token: TOKEN });
    server = await bindServer({
      host: "127.0.0.1",
      port: 0,
      root: tmpDir,
      tls: sysHttpsServerOptions(bootstrap),
      authorize: createSysAuthorizer(bootstrap),
    });
    server.serve({ fetch: fetchSpy });
    for (const listener of server.listeners) {
      listener.on("upgrade", upgradeSpy);
    }
  });

  afterAll(async () => {
    await server?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("enforces fail-closed HTTP pre-auth before forwarding to target.fetch", async () => {
    expect(server.tls).toBe(true);
    fetchSpy.mockClear();

    const noAuth = await tlsRequest(server.port, ca, {});
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(noAuth.body)).toEqual({ error: "unauthorized" });

    const withOrigin = await tlsRequest(server.port, ca, {
      Origin: "null",
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(withOrigin.status).toBe(403);
    expect(withOrigin.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(withOrigin.body)).toEqual({ error: "origin_forbidden" });

    const badHost = await tlsRequest(server.port, ca, {
      Host: "evil.example:8443",
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(badHost.status).toBe(403);
    expect(JSON.parse(badHost.body)).toEqual({ error: "host_forbidden" });

    expect(fetchSpy).not.toHaveBeenCalled();

    const ok = await tlsRequest(server.port, ca, { Authorization: `Bearer ${TOKEN}` });
    expect(ok.status).toBe(200);
    expect(ok.body).toBe("served");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("refuses unauthorized WebSocket upgrades before downstream listeners run", async () => {
    upgradeSpy.mockClear();

    const noAuth = await tlsUpgrade(server.port, ca, {});
    expect(noAuth).toEqual({ upgraded: false, status: 401 });

    const withOrigin = await tlsUpgrade(server.port, ca, {
      Origin: "https://evil.example",
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(withOrigin).toEqual({ upgraded: false, status: 403 });

    const badHost = await tlsUpgrade(server.port, ca, {
      Host: "evil.example:8443",
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(badHost).toEqual({ upgraded: false, status: 403 });

    expect(upgradeSpy).not.toHaveBeenCalled();

    const ok = await tlsUpgrade(server.port, ca, { Authorization: `Bearer ${TOKEN}` });
    expect(ok).toEqual({ upgraded: true, status: 101 });
    expect(upgradeSpy).toHaveBeenCalledTimes(1);
  });
});
