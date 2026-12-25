/**
 * Behavior tests for `@prismshadow/penguin-library-sys/bootstrap` and
 * `@prismshadow/penguin-library-sys/control`:
 *
 * - Given short or non-ASCII bootstrap tokens, validation fails before touching TLS.
 * - Given HTTP requests to `/api/v1/sys/*`, missing Bearer is 401, any `Origin` (including
 *   `null`) is 403, disallowed `Host` (including `:443`-pinned mismatch) is 403, and valid
 *   requests return `health` (`Cache-Control: no-store`) and drive `promote` (`bare` -> `full`).
 * - Given TLS 1.3 + PQ-KEX certificates, P-384 is accepted while P-256, RSA, mismatched pairs,
 *   and empty `allowedHosts` are rejected.
 * - Given `WS /api/v1/sys/spawn` (`v5.channel.k8s.io`) and `WS /api/v1/sys/forward` over TLS 1.3,
 *   missing subprotocol or `tty=true` is rejected 400, binary `stdin` + `[255, 0]` half-close
 *   delivers separated `stdout`/`stderr` with stripped secrets and `metav1.Status`, non-zero exit
 *   and sync spawn errors report structured channel-3 status, malformed close frames close 1002,
 *   and loopback TCP forwarding relays bytes bidirectionally.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import {
  SYS_TLS_CIPHERS,
  SYS_TLS_GROUPS,
  createSysAuthorizer,
  sysHttpsServerOptions,
  validateSysBootstrap,
} from "../src/bootstrap.js";
import {
  K8S_CHANNEL,
  K8S_CHANNEL_V5_PROTOCOL,
  SYS_FORWARD_PATH,
  SYS_HEALTH_PATH,
  SYS_PREFIX,
  SYS_PROMOTE_PATH,
  SYS_SPAWN_PATH,
  createSysController,
} from "../src/control.js";

const TOKEN = "a".repeat(64);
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
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1",
  ]);
  return { keyPem: fs.readFileSync(keyFile, "utf8"), certPem: fs.readFileSync(certFile, "utf8") };
}

describe("Sys bootstrap validation and HTTP control surface", () => {
  it("rejects short or non-ASCII tokens before touching TLS", () => {
    expect(() => validateSysBootstrap({ keyPem: "k", certPem: "c", token: "short" })).toThrow(
      /32 chars/,
    );
    expect(() =>
      validateSysBootstrap({ keyPem: "k", certPem: "c", token: `${"a".repeat(40)}é` }),
    ).toThrow(/ASCII/);
  });

  it("enforces Origin, Host (incl :443 pin), Bearer, health, and promote state transitions", async () => {
    let promoted = false;
    const controller = createSysController({
      active: true,
      canPromote: true,
      authorize: createSysAuthorizer({ token: TOKEN, allowedHosts: ["127.0.0.1"] }),
      mode: () => (promoted ? "full" : "bare"),
      promote: async () => {
        promoted = true;
      },
    });
    const app = new Hono();
    app.route(SYS_PREFIX, controller.routes);

    const req = (pathname: string, init: RequestInit = {}) =>
      app.fetch(new Request(`https://127.0.0.1${pathname}`, init));
    const auth = { host: "127.0.0.1:4443", authorization: `Bearer ${TOKEN}` };

    expect((await req(SYS_HEALTH_PATH, { headers: { host: "127.0.0.1" } })).status).toBe(401);
    expect((await req(SYS_HEALTH_PATH, { headers: { ...auth, origin: "null" } })).status).toBe(403);
    expect((await req(SYS_HEALTH_PATH, { headers: { ...auth, host: "evil.test" } })).status).toBe(
      403,
    );

    const pinned443 = createSysController({
      active: true,
      canPromote: false,
      authorize: createSysAuthorizer({ token: TOKEN, allowedHosts: ["127.0.0.1:443"] }),
      mode: () => "full",
      promote: async () => {},
    });
    const pinnedApp = new Hono();
    pinnedApp.route(SYS_PREFIX, pinned443.routes);
    expect(
      (
        await pinnedApp.fetch(
          new Request(`https://127.0.0.1${SYS_HEALTH_PATH}`, {
            headers: { host: "127.0.0.1:8080", authorization: `Bearer ${TOKEN}` },
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await pinnedApp.fetch(
          new Request(`https://127.0.0.1${SYS_HEALTH_PATH}`, {
            headers: { host: "127.0.0.1", authorization: `Bearer ${TOKEN}` },
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await pinnedApp.fetch(
          new Request(`https://127.0.0.1${SYS_PROMOTE_PATH}`, {
            method: "POST",
            headers: { host: "127.0.0.1", authorization: `Bearer ${TOKEN}` },
          }),
        )
      ).status,
    ).toBe(501);
    await pinned443.dispose();

    const health = await req(SYS_HEALTH_PATH, { headers: auth });
    expect(health.status).toBe(200);
    expect(health.headers.get("cache-control")).toBe("no-store");
    expect(((await health.json()) as { mode: string }).mode).toBe("bare");

    expect((await req(SYS_PROMOTE_PATH, { method: "POST", headers: auth })).status).toBe(200);
    expect(
      ((await (await req(SYS_HEALTH_PATH, { headers: auth })).json()) as { mode: string }).mode,
    ).toBe("full");
    expect((await req(`${SYS_PREFIX}/unknown`, { headers: auth })).status).toBe(404);
    await controller.dispose();
  });
});

describe.runIf(hasPqTlsRuntime)("Sys TLS 1.3 bootstrap and WebSocket control", () => {
  let tmpDir = "";
  let p384: { keyPem: string; certPem: string };
  let p256: { keyPem: string; certPem: string };
  let rsa: { keyPem: string; certPem: string };
  let otherP384: { keyPem: string; certPem: string };

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sys-control-test-"));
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
    expect(() => validateSysBootstrap({ ...p384, token: TOKEN })).not.toThrow();
    expect(() => validateSysBootstrap({ ...p256, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);
    expect(() => validateSysBootstrap({ ...rsa, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);
    expect(() =>
      validateSysBootstrap({ keyPem: p384.keyPem, certPem: otherP384.certPem, token: TOKEN }),
    ).toThrow();
    expect(() => validateSysBootstrap({ ...p384, token: TOKEN, allowedHosts: [] })).toThrow(
      /non-empty/,
    );
  });

  it("runs v5.channel.k8s.io spawn and loopback TCP forward over TLS 1.3", async () => {
    const bootstrap = validateSysBootstrap({ ...p384, token: TOKEN, allowedHosts: ["127.0.0.1"] });
    const controller = createSysController({
      active: true,
      canPromote: false,
      authorize: createSysAuthorizer(bootstrap),
      mode: () => "full",
      promote: async () => {},
    });
    const server = https.createServer(sysHttpsServerOptions(bootstrap));
    server.on("upgrade", (req, socket, head) => controller.upgrades.upgrade(req, socket, head));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as net.AddressInfo;

    const echoServer = net.createServer((s) => s.pipe(s));
    await new Promise<void>((r) => echoServer.listen(0, "127.0.0.1", r));
    const echoPort = (echoServer.address() as net.AddressInfo).port;

    const prevToken = process.env.PENGUIN_DESKTOP_TOKEN;
    process.env.PENGUIN_DESKTOP_TOKEN = "secret-desktop-token";
    try {
      const wsOpts = {
        ca: p384.certPem,
        minVersion: "TLSv1.3" as const,
        ecdhCurve: SYS_TLS_GROUPS,
        ciphers: SYS_TLS_CIPHERS,
        headers: { Authorization: `Bearer ${TOKEN}`, Host: `127.0.0.1:${port}` },
      };

      const spawnQuery = (args: string[], extra: Record<string, string> = {}) => {
        const params = new URLSearchParams({ stdout: "true", stderr: "true", ...extra });
        for (const arg of args) params.append("command", arg);
        return `wss://127.0.0.1:${port}${SYS_SPAWN_PATH}?${params.toString()}`;
      };

      const runK8sExec = (
        url: string,
        onOpen?: (ws: WebSocket) => void,
      ): Promise<{
        protocol: string;
        stdout: Buffer;
        stderr: Buffer;
        status: Record<string, unknown> | null;
        serverCloseFrames: number[];
        closeCode: number;
      }> =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(url, [K8S_CHANNEL_V5_PROTOCOL], wsOpts);
          const stdoutChunks: Buffer[] = [];
          const stderrChunks: Buffer[] = [];
          const errChunks: Buffer[] = [];
          const serverCloseFrames: number[] = [];
          ws.on("open", () => onOpen?.(ws));
          ws.on("message", (data: Buffer, isBinary: boolean) => {
            expect(isBinary).toBe(true);
            const ch = data[0];
            if (ch === K8S_CHANNEL.STDOUT) stdoutChunks.push(data.subarray(1));
            else if (ch === K8S_CHANNEL.STDERR) stderrChunks.push(data.subarray(1));
            else if (ch === K8S_CHANNEL.ERR) errChunks.push(data.subarray(1));
            else if (ch === K8S_CHANNEL.CLOSE) serverCloseFrames.push(data[1] ?? -1);
          });
          ws.on("close", (closeCode) => {
            const errRaw = Buffer.concat(errChunks).toString("utf8");
            resolve({
              protocol: ws.protocol,
              stdout: Buffer.concat(stdoutChunks),
              stderr: Buffer.concat(stderrChunks),
              status: errRaw ? (JSON.parse(errRaw) as Record<string, unknown>) : null,
              serverCloseFrames,
              closeCode,
            });
          });
          ws.on("error", reject);
        });

      const rejectStatus = (url: string, protocols?: string[]) =>
        new Promise<number>((resolve, reject) => {
          const ws = protocols ? new WebSocket(url, protocols, wsOpts) : new WebSocket(url, wsOpts);
          ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
          ws.on("error", reject);
          ws.on("open", () => {
            ws.close();
            reject(new Error("expected upgrade rejection"));
          });
        });
      expect(await rejectStatus(spawnQuery([process.execPath, "-e", ""]))).toBe(400);
      expect(
        await rejectStatus(spawnQuery([process.execPath, "-e", ""], { tty: "true" }), [
          K8S_CHANNEL_V5_PROTOCOL,
        ]),
      ).toBe(400);

      const binaryPayload = Buffer.from([0x00, 0x68, 0x69, 0xff, 0x0a]);
      const okRun = await runK8sExec(
        spawnQuery(
          [
            process.execPath,
            "-e",
            "const chunks=[]; process.stdin.on('data',c=>chunks.push(c)); process.stdin.on('end',()=>{ process.stdout.write(Buffer.concat(chunks)); process.stderr.write(String(process.env.PENGUIN_DESKTOP_TOKEN ?? 'stripped')); });",
          ],
          { stdin: "true" },
        ),
        (ws) => {
          ws.send(Buffer.concat([Buffer.from([K8S_CHANNEL.STDIN]), binaryPayload]), {
            binary: true,
          });
          ws.send(Buffer.from([K8S_CHANNEL.CLOSE, K8S_CHANNEL.STDIN]), { binary: true });
        },
      );
      expect(okRun.protocol).toBe(K8S_CHANNEL_V5_PROTOCOL);
      expect(okRun.stdout).toEqual(binaryPayload);
      expect(okRun.stderr.toString("utf8")).toBe("stripped");
      expect(okRun.status).toEqual({ metadata: {}, status: "Success" });
      expect(okRun.serverCloseFrames).toEqual([]);
      expect(okRun.closeCode).toBe(1000);

      const nonZero = await runK8sExec(spawnQuery([process.execPath, "-e", "process.exit(42)"]));
      expect(nonZero.status).toMatchObject({
        status: "Failure",
        reason: "NonZeroExitCode",
        details: { causes: [{ reason: "ExitCode", message: "42" }] },
      });
      expect(nonZero.closeCode).toBe(1000);

      const syncErr = await runK8sExec(spawnQuery(["bad\0bin"]));
      expect(syncErr.status).toMatchObject({ status: "Failure" });
      expect(syncErr.closeCode).toBe(1000);

      const badClose = await runK8sExec(
        spawnQuery([process.execPath, "-e", "setTimeout(() => {}, 5000)"], { stdin: "true" }),
        (ws) => ws.send(Buffer.from([K8S_CHANNEL.CLOSE]), { binary: true }),
      );
      expect(badClose.closeCode).toBe(1002);

      const echoed = await new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(
          `wss://127.0.0.1:${port}${SYS_FORWARD_PATH}?port=${echoPort}`,
          wsOpts,
        );
        ws.on("open", () => ws.send(Buffer.from("ping-sys"), { binary: true }));
        ws.on("message", (data: Buffer) => {
          ws.close();
          resolve(data.toString("utf8"));
        });
        ws.on("error", reject);
      });
      expect(echoed).toBe("ping-sys");
    } finally {
      if (prevToken === undefined) delete process.env.PENGUIN_DESKTOP_TOKEN;
      else process.env.PENGUIN_DESKTOP_TOKEN = prevToken;
      await controller.dispose();
      await Promise.all([
        new Promise<void>((r) => server.close(() => r())),
        new Promise<void>((r) => echoServer.close(() => r())),
      ]);
    }
  });
});
