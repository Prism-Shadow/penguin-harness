import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import {
  createL0SysSurface,
  L0_SYS_FORWARD_PATH,
  L0_SYS_HEALTH_PATH,
  L0_SYS_PROMOTE_PATH,
  L0_SYS_SPAWN_PATH,
  L0_TLS_CIPHERS,
  L0_TLS_GROUPS,
  l0HttpsServerOptions,
  validateL0Bootstrap,
} from "../src/hmr/l0-sys.js";

const TOKEN = "a".repeat(64);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "l0-sys-test-"));
afterAll(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

function makeSelfSigned(name: string, curve: "prime256v1" | "secp384r1") {
  const keyFile = path.join(tmpDir, `${name}.key`);
  const certFile = path.join(tmpDir, `${name}.crt`);
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    `ec_paramgen_curve:${curve}`,
    "-keyout",
    keyFile,
    "-out",
    certFile,
    "-days",
    "1",
    "-nodes",
    "-subj",
    "/CN=127.0.0.1",
    "-addext",
    "subjectAltName=IP:127.0.0.1",
  ]);
  return { keyPem: fs.readFileSync(keyFile, "utf8"), certPem: fs.readFileSync(certFile, "utf8") };
}

const p384 = makeSelfSigned("p384", "secp384r1");
const p256 = makeSelfSigned("p256", "prime256v1");
const otherP384 = makeSelfSigned("p384-other", "secp384r1");

describe("L0 bootstrap validation", () => {
  it("accepts P-384 and rejects ECDSA P-256 and mismatched key/cert pairs", () => {
    expect(() => validateL0Bootstrap({ ...p384, token: TOKEN })).not.toThrow();
    expect(() => validateL0Bootstrap({ ...p256, token: TOKEN })).toThrow(/P-256/i);
    expect(() =>
      validateL0Bootstrap({ keyPem: p384.keyPem, certPem: otherP384.certPem, token: TOKEN }),
    ).toThrow();
    expect(() => validateL0Bootstrap({ ...p384, token: "short" })).toThrow(/32 characters/);
  });
});

describe("L0 HTTP surface", () => {
  it("enforces Origin, Host, Bearer, explicit HMR push methods, and promote isolation", async () => {
    let promoted = false;
    let hmrHits = 0;
    const surface = createL0SysSurface(
      { ...p384, token: TOKEN, allowedHosts: ["127.0.0.1"] },
      {
        hmrEndpoint: async () => {
          hmrHits += 1;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
        promote: async () => {
          promoted = true;
        },
        isPromoted: () => promoted,
      },
    );
    const req = (pathname: string, init: RequestInit = {}) =>
      surface.fetch(new Request(`https://127.0.0.1${pathname}`, init));
    const auth = { host: "127.0.0.1:4443", authorization: `Bearer ${TOKEN}` };

    expect((await req(L0_SYS_HEALTH_PATH, { headers: { host: "127.0.0.1" } })).status).toBe(401);
    expect((await req(L0_SYS_HEALTH_PATH, { headers: { ...auth, origin: "null" } })).status).toBe(
      403,
    );
    expect((await req(L0_SYS_HEALTH_PATH, { headers: { ...auth, host: "evil.test" } })).status).toBe(
      403,
    );

    const health = await req(L0_SYS_HEALTH_PATH, { headers: auth });
    expect(health.status).toBe(200);
    expect(health.headers.get("cache-control")).toBe("no-store");
    expect(((await health.json()) as { mode: string }).mode).toBe("l0");

    // GET /api/hmr/upgrade must NOT trigger promote(); only POST probe and PUT blobs are exposed in bare L0.
    expect((await req("/api/hmr/upgrade", { method: "GET", headers: auth })).status).toBe(404);
    expect(promoted).toBe(false);
    expect((await req("/api/hmr/assets/probe", { method: "POST", headers: auth })).status).toBe(200);
    expect((await req("/api/hmr/blobs/deadbeef", { method: "PUT", headers: auth })).status).toBe(200);
    expect(hmrHits).toBe(2);

    const promoteRes = await req(L0_SYS_PROMOTE_PATH, { method: "POST", headers: auth });
    expect(promoteRes.status).toBe(200);
    expect(promoted).toBe(true);
    expect(
      ((await (await req(L0_SYS_HEALTH_PATH, { headers: auth })).json()) as { mode: string }).mode,
    ).toBe("full");
    expect((await req("/api/hmr/assets/probe", { method: "POST", headers: auth })).status).toBe(404);
    surface.dispose();
  });
});

describe("L0 TLS 1.3 WebSocket spawn & forward", () => {
  it("runs spawn over TLS 1.3 without leaking L0 env and forwards loopback TCP", async () => {
    const bootstrap = validateL0Bootstrap({ ...p384, token: TOKEN, allowedHosts: ["127.0.0.1"] });
    const surface = createL0SysSurface(bootstrap);
    const server = https.createServer(l0HttpsServerOptions(bootstrap));
    surface.attachUpgrade(server as unknown as http.Server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as net.AddressInfo;

    const echoServer = net.createServer((s) => s.pipe(s));
    await new Promise<void>((r) => echoServer.listen(0, "127.0.0.1", r));
    const echoPort = (echoServer.address() as net.AddressInfo).port;

    const prevL0 = process.env.PENGUIN_L0_MODE;
    process.env.PENGUIN_L0_MODE = "1";
    try {
      const wsOpts = {
        ca: p384.certPem,
        minVersion: "TLSv1.3" as const,
        ecdhCurve: L0_TLS_GROUPS,
        ciphers: L0_TLS_CIPHERS,
        headers: { Authorization: `Bearer ${TOKEN}`, Host: `127.0.0.1:${port}` },
      };
      // Spawn: echo stdin + report stripped env.
      const out = await new Promise<{ stdout: string; exitCode: number | null }>((resolve, reject) => {
        const ws = new WebSocket(`wss://127.0.0.1:${port}${L0_SYS_SPAWN_PATH}`, wsOpts);
        const chunks: Buffer[] = [];
        let exitCode: number | null = null;
        ws.on("open", () => {
          ws.send(
            JSON.stringify({
              file: process.execPath,
              args: ["-e", "process.stdout.write(String(process.env.PENGUIN_L0_MODE ?? 'stripped'))"],
            }),
          );
        });
        ws.on("message", (data: Buffer, isBinary: boolean) => {
          if (isBinary && data[0] === 0x01) chunks.push(data.subarray(1));
          else if (!isBinary) exitCode = JSON.parse(data.toString("utf8")).code;
        });
        ws.on("close", () => resolve({ stdout: Buffer.concat(chunks).toString("utf8"), exitCode }));
        ws.on("error", reject);
      });
      expect(out).toEqual({ stdout: "stripped", exitCode: 0 });

      // Forward: bounce payload through loopback TCP echo server.
      const echoed = await new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(
          `wss://127.0.0.1:${port}${L0_SYS_FORWARD_PATH}?port=${echoPort}`,
          wsOpts,
        );
        ws.on("open", () => ws.send(Buffer.from("ping-l0"), { binary: true }));
        ws.on("message", (data: Buffer) => {
          ws.close();
          resolve(data.toString("utf8"));
        });
        ws.on("error", reject);
      });
      expect(echoed).toBe("ping-l0");
    } finally {
      if (prevL0 === undefined) delete process.env.PENGUIN_L0_MODE;
      else process.env.PENGUIN_L0_MODE = prevL0;
      surface.dispose();
      await Promise.all([
        new Promise<void>((r) => server.close(() => r())),
        new Promise<void>((r) => echoServer.close(() => r())),
      ]);
    }
  });
});
