import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  SYS_BOOTSTRAP_HEADER,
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

function tlsOpts(port: number, ca: string, headers: Record<string, string>) {
  return {
    host: "127.0.0.1",
    port,
    agent: false,
    servername: "localhost",
    headers,
    ca,
    minVersion: "TLSv1.3" as const,
    maxVersion: "TLSv1.3" as const,
    ecdhCurve: SYS_TLS_GROUPS,
    ciphers: SYS_TLS_CIPHERS,
  };
}

function tlsGet(port: number, ca: string, headers: Record<string, string>) {
  return new Promise<{ status: number; cacheControl: string | undefined; body: string }>(
    (resolve, reject) => {
      const req = https.request({ ...tlsOpts(port, ca, headers), path: "/probe" }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            cacheControl: res.headers["cache-control"] as string | undefined,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      });
      req.on("error", reject);
      req.end();
    },
  );
}

function tlsUpgrade(port: number, ca: string, headers: Record<string, string>) {
  return new Promise<{ upgraded: boolean; status: number }>((resolve, reject) => {
    const req = https.request({
      ...tlsOpts(port, ca, {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": Buffer.from("0123456789abcdef").toString("base64"),
        "Sec-WebSocket-Version": "13",
        ...headers,
      }),
      path: "/ws",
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
  const fetchSpy = vi.fn(
    (req: Request, env: { incoming: { headers: Record<string, unknown> } }) =>
      new Response(
        JSON.stringify({
          auth: req.headers.get("authorization"),
          reqBootstrap: req.headers.get(SYS_BOOTSTRAP_HEADER),
          rawBootstrap: env.incoming.headers[SYS_BOOTSTRAP_HEADER] ?? null,
        }),
        { status: 200 },
      ),
  );
  const upgradeSpy = vi.fn((req: { headers: Record<string, unknown> }, socket) => {
    expect(req.headers[SYS_BOOTSTRAP_HEADER]).toBeUndefined();
    socket.end(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
  });

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-server-tls-"));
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
    ca = fs.readFileSync(cert, "utf8");
    const bootstrap = validateSysBootstrap({
      keyPem: fs.readFileSync(key, "utf8"),
      certPem: ca,
      token: TOKEN,
    });
    server = await bindServer({
      host: "127.0.0.1",
      port: 0,
      root: tmpDir,
      tls: sysHttpsServerOptions(bootstrap),
      authorize: createSysAuthorizer(bootstrap),
    });
    server.serve({ fetch: fetchSpy });
    for (const listener of server.listeners) listener.on("upgrade", upgradeSpy);
  });

  afterAll(async () => {
    await server?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("enforces fail-closed HTTP pre-auth and keeps app Authorization header separate", async () => {
    expect(server.tls).toBe(true);
    fetchSpy.mockClear();
    expect(await tlsGet(server.port, ca, {})).toMatchObject({
      status: 401,
      cacheControl: "no-store",
    });
    expect(
      await tlsGet(server.port, ca, { Origin: "null", [SYS_BOOTSTRAP_HEADER]: TOKEN }),
    ).toMatchObject({ status: 403, cacheControl: "no-store" });
    expect(
      await tlsGet(server.port, ca, {
        Host: "evil.example:8443",
        [SYS_BOOTSTRAP_HEADER]: TOKEN,
      }),
    ).toMatchObject({ status: 403 });
    expect(fetchSpy).not.toHaveBeenCalled();

    const authed = await tlsGet(server.port, ca, {
      [SYS_BOOTSTRAP_HEADER]: TOKEN,
      Authorization: "Bearer app-api-token",
    });
    expect(authed.status).toBe(200);
    expect(JSON.parse(authed.body)).toEqual({
      auth: "Bearer app-api-token",
      reqBootstrap: null,
      rawBootstrap: null,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("refuses unauthorized WebSocket upgrades before downstream listeners run", async () => {
    upgradeSpy.mockClear();
    expect(await tlsUpgrade(server.port, ca, {})).toEqual({ upgraded: false, status: 401 });
    expect(
      await tlsUpgrade(server.port, ca, {
        Origin: "https://evil.example",
        [SYS_BOOTSTRAP_HEADER]: TOKEN,
      }),
    ).toEqual({ upgraded: false, status: 403 });
    expect(
      await tlsUpgrade(server.port, ca, {
        Host: "evil.example:8443",
        [SYS_BOOTSTRAP_HEADER]: TOKEN,
      }),
    ).toEqual({ upgraded: false, status: 403 });
    expect(upgradeSpy).not.toHaveBeenCalled();

    expect(await tlsUpgrade(server.port, ca, { [SYS_BOOTSTRAP_HEADER]: TOKEN })).toEqual({
      upgraded: true,
      status: 101,
    });
    expect(upgradeSpy).toHaveBeenCalledTimes(1);
  });

  it("destroys raw sockets stuck mid-TLS-handshake promptly on close()", async () => {
    const raw = net.connect({ host: "127.0.0.1", port: server.port });
    await new Promise<void>((resolve) => raw.once("connect", resolve));
    raw.on("error", () => {});
    const startedAt = Date.now();
    await server.close();
    expect(Date.now() - startedAt).toBeLessThan(3_000);
    raw.destroy();
  });
});
