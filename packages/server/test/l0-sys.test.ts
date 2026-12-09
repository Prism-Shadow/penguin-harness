import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
const hasOpenssl = spawnSync("openssl", ["version"], { stdio: "ignore" }).status === 0;

function makeSelfSigned(dir: string, name: string, args: string[]) {
  const keyFile = path.join(dir, `${name}.key`);
  const certFile = path.join(dir, `${name}.crt`);
  execFileSync("openssl", [
    "req",
    "-x509",
    ...args,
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

describe("L0 bootstrap token & host policy", () => {
  it("rejects short, non-canonical, or empty-allowlist inputs before touching TLS", () => {
    expect(() => validateL0Bootstrap({ keyPem: "k", certPem: "c", token: "short" })).toThrow(
      /32 bytes/i,
    );
    expect(() => validateL0Bootstrap({ keyPem: "k", certPem: "c", token: "a".repeat(45) })).toThrow(
      /canonical/i,
    );
    expect(() =>
      validateL0Bootstrap({ keyPem: "k", certPem: "c", token: `${"a".repeat(60)}\r\n` }),
    ).toThrow(/header-safe/i);
  });
});

describe.runIf(hasOpenssl)("L0 TLS 1.3 bootstrap, HTTP surface, and WebSocket control", () => {
  let tmpDir = "";
  let p384: { keyPem: string; certPem: string };
  let p256: { keyPem: string; certPem: string };
  let rsa: { keyPem: string; certPem: string };
  let otherP384: { keyPem: string; certPem: string };

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "l0-sys-test-"));
    p384 = makeSelfSigned(tmpDir, "p384", [
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:secp384r1",
    ]);
    p256 = makeSelfSigned(tmpDir, "p256", [
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
    ]);
    rsa = makeSelfSigned(tmpDir, "rsa", ["-newkey", "rsa:2048"]);
    otherP384 = makeSelfSigned(tmpDir, "p384-other", [
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:secp384r1",
    ]);
  });

  afterAll(() => {
    if (tmpDir !== "") fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("allowlists P-384, rejects P-256 / RSA / mismatched pairs, and rejects invalid allowedHosts", () => {
    expect(() => validateL0Bootstrap({ ...p384, token: TOKEN })).not.toThrow();
    expect(() => validateL0Bootstrap({ ...p256, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);
    expect(() => validateL0Bootstrap({ ...rsa, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);
    expect(() =>
      validateL0Bootstrap({ keyPem: p384.keyPem, certPem: otherP384.certPem, token: TOKEN }),
    ).toThrow();
    expect(() => validateL0Bootstrap({ ...p384, token: TOKEN, allowedHosts: [] })).toThrow(
      /non-empty/,
    );
    expect(() =>
      validateL0Bootstrap({ ...p384, token: TOKEN, allowedHosts: ["127.0.0.1:evil"] }),
    ).toThrow(/invalid authority/);
  });

  it("enforces Origin, Host, Bearer, direct HMR push routes + body cap, and promote isolation", async () => {
    let promoted = false;
    let probeHits = 0;
    let blobHits = 0;
    const surface = createL0SysSurface(
      { ...p384, token: TOKEN, allowedHosts: ["127.0.0.1"] },
      {
        hmrProbe: async () => {
          probeHits += 1;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
        hmrBlob: async () => {
          blobHits += 1;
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
    expect(
      (await req(L0_SYS_HEALTH_PATH, { headers: { ...auth, host: "evil.test" } })).status,
    ).toBe(403);
    expect(
      (await req(L0_SYS_HEALTH_PATH, { headers: { ...auth, host: "127.0.0.1:notaport" } })).status,
    ).toBe(403);

    // Explicit :443 allowlist entry must not widen to arbitrary ports on that hostname.
    const pinned443 = createL0SysSurface({
      ...p384,
      token: TOKEN,
      allowedHosts: ["127.0.0.1:443"],
    });
    expect(
      (
        await pinned443.fetch(
          new Request(`https://127.0.0.1${L0_SYS_HEALTH_PATH}`, {
            headers: { host: "127.0.0.1:8080", authorization: `Bearer ${TOKEN}` },
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await pinned443.fetch(
          new Request(`https://127.0.0.1${L0_SYS_HEALTH_PATH}`, {
            headers: { host: "127.0.0.1:443", authorization: `Bearer ${TOKEN}` },
          }),
        )
      ).status,
    ).toBe(200);
    // Standard HTTPS clients omit default port 443 in Host header; must match :443 pin.
    expect(
      (
        await pinned443.fetch(
          new Request(`https://127.0.0.1${L0_SYS_HEALTH_PATH}`, {
            headers: { host: "127.0.0.1", authorization: `Bearer ${TOKEN}` },
          }),
        )
      ).status,
    ).toBe(200);
    await pinned443.dispose();

    const health = await req(L0_SYS_HEALTH_PATH, { headers: auth });
    expect(health.status).toBe(200);
    expect(health.headers.get("cache-control")).toBe("no-store");
    expect(((await health.json()) as { mode: string }).mode).toBe("l0");

    // Upgrade route is unreachable in bare L0; probe & blob go straight to dedicated handlers with body limits.
    expect((await req("/api/hmr/upgrade", { method: "POST", headers: auth })).status).toBe(404);
    expect(promoted).toBe(false);
    expect((await req("/api/hmr/assets/probe", { method: "POST", headers: auth })).status).toBe(
      200,
    );
    expect(
      (
        await req("/api/hmr/assets/probe", {
          method: "POST",
          headers: auth,
          body: "x".repeat(1024 * 1024 + 8),
        })
      ).status,
    ).toBe(413);
    expect((await req("/api/hmr/blobs/deadbeef", { method: "PUT", headers: auth })).status).toBe(
      200,
    );
    expect(probeHits).toBe(1);
    expect(blobHits).toBe(1);

    const promoteRes = await req(L0_SYS_PROMOTE_PATH, { method: "POST", headers: auth });
    expect(promoteRes.status).toBe(200);
    expect(promoted).toBe(true);
    expect(
      ((await (await req(L0_SYS_HEALTH_PATH, { headers: auth })).json()) as { mode: string }).mode,
    ).toBe("full");
    expect((await req("/api/hmr/assets/probe", { method: "POST", headers: auth })).status).toBe(
      404,
    );
    await surface.dispose();
  });

  it("runs spawn (catching sync errors) and loopback forward over TLS 1.3", async () => {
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

      // Spawn: normal execution with stripped L0 env.
      const out = await new Promise<{ stdout: string; exitCode: number | null }>(
        (resolve, reject) => {
          const ws = new WebSocket(`wss://127.0.0.1:${port}${L0_SYS_SPAWN_PATH}`, wsOpts);
          const chunks: Buffer[] = [];
          let exitCode: number | null = null;
          ws.on("open", () => {
            ws.send(
              JSON.stringify({
                file: process.execPath,
                args: [
                  "-e",
                  "process.stdout.write(String(process.env.PENGUIN_L0_MODE ?? 'stripped'))",
                ],
              }),
            );
          });
          ws.on("message", (data: Buffer, isBinary: boolean) => {
            if (isBinary && data[0] === 0x01) chunks.push(data.subarray(1));
            else if (!isBinary) exitCode = JSON.parse(data.toString("utf8")).code;
          });
          ws.on("close", () =>
            resolve({ stdout: Buffer.concat(chunks).toString("utf8"), exitCode }),
          );
          ws.on("error", reject);
        },
      );
      expect(out).toEqual({ stdout: "stripped", exitCode: 0 });

      // Spawn: synchronous NUL-byte argument error is caught locally instead of crashing the server.
      const syncErrClose = await new Promise<number>((resolve, reject) => {
        const ws = new WebSocket(`wss://127.0.0.1:${port}${L0_SYS_SPAWN_PATH}`, wsOpts);
        ws.on("open", () => ws.send(JSON.stringify({ file: "bad\0bin" })));
        ws.on("close", (code) => resolve(code));
        ws.on("error", reject);
      });
      expect(syncErrClose).toBe(1011);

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
      await surface.dispose();
      await Promise.all([
        new Promise<void>((r) => server.close(() => r())),
        new Promise<void>((r) => echoServer.close(() => r())),
      ]);
    }
  });
});
