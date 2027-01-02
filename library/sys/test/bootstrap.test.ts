import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import tls from "node:tls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SYS_TLS_CIPHERS,
  SYS_TLS_GROUPS,
  createSysAuthorizer,
  normalizeAllowedHosts,
  readSysBootstrapStdin,
  sysHttpsServerOptions,
  validateSysBootstrap,
} from "../src/bootstrap.js";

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

function makeCert(dir: string, name: string, keyArgs: string[]) {
  const key = path.join(dir, `${name}.key`);
  const cert = path.join(dir, `${name}.crt`);
  execFileSync("openssl", [
    "req",
    "-x509",
    ...keyArgs,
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
  return { keyPem: fs.readFileSync(key, "utf8"), certPem: fs.readFileSync(cert, "utf8") };
}

describe("Sys bootstrap validation and authorizer", () => {
  it("rejects short, whitespace, or non-ASCII tokens before touching TLS", () => {
    expect(() => validateSysBootstrap({ keyPem: "k", certPem: "c", token: "short" })).toThrow(
      /32 chars/,
    );
    expect(() =>
      validateSysBootstrap({
        keyPem: "k",
        certPem: "c",
        token: `${"a".repeat(20)} ${"b".repeat(20)}`,
      }),
    ).toThrow(/ASCII/);
    expect(() =>
      validateSysBootstrap({ keyPem: "k", certPem: "c", token: `${"a".repeat(40)}é` }),
    ).toThrow(/ASCII/);
  });

  it("normalizes allowedHosts via WHATWG URL.parse and rejects malformed authorities", () => {
    expect(normalizeAllowedHosts(undefined)).toEqual(["127.0.0.1", "localhost", "[::1]"]);
    expect(normalizeAllowedHosts(["LocalHost:443", "127.0.0.1:8443", "[::1]"])).toEqual([
      "localhost:443",
      "127.0.0.1:8443",
      "[::1]",
    ]);
    for (const bad of [
      "bad host",
      "user@localhost",
      "localhost/path",
      "local\nhost",
      "localhost:",
      "[::1]:",
      "0177.0.0.1",
      "127.0.0.1,evil.example",
    ]) {
      expect(() => normalizeAllowedHosts([bad]), bad).toThrow(/invalid authority/);
    }
    expect(() => normalizeAllowedHosts([])).toThrow(/allowedHosts/);
  });

  it("enforces Origin rejection, Host allowlist (incl. :443 pin), and constant-time bootstrapToken", () => {
    const auth = createSysAuthorizer({
      token: TOKEN,
      allowedHosts: ["127.0.0.1", "localhost:443", "app.local:8443"],
    });

    expect(auth({ origin: "null", host: "127.0.0.1:8443", bootstrapToken: TOKEN })).toEqual({
      ok: false,
      status: 403,
      code: "origin_forbidden",
    });
    expect(auth({ origin: undefined, host: "evil.example:8443", bootstrapToken: TOKEN })).toEqual({
      ok: false,
      status: 403,
      code: "host_forbidden",
    });
    expect(auth({ origin: undefined, host: "localhost:9999", bootstrapToken: TOKEN })).toEqual({
      ok: false,
      status: 403,
      code: "host_forbidden",
    });
    expect(auth({ origin: undefined, host: "localhost", bootstrapToken: TOKEN })).toEqual({
      ok: true,
    });
    expect(auth({ origin: undefined, host: "localhost:443", bootstrapToken: TOKEN })).toEqual({
      ok: true,
    });
    expect(auth({ origin: undefined, host: "127.0.0.1:8443", bootstrapToken: undefined })).toEqual({
      ok: false,
      status: 401,
      code: "unauthorized",
    });
    expect(
      auth({ origin: undefined, host: "127.0.0.1:8443", bootstrapToken: "b".repeat(64) }),
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });
    expect(auth({ origin: undefined, host: "app.local:8443", bootstrapToken: TOKEN })).toEqual({
      ok: true,
    });
    expect(auth({ origin: undefined, host: "127.0.0.1:9999", bootstrapToken: TOKEN })).toEqual({
      ok: true,
    });
  });

  it("rejects empty and oversized stdin payloads", async () => {
    await expect(readSysBootstrapStdin(Readable.from([""]))).rejects.toThrow(/empty/);
    await expect(
      readSysBootstrapStdin(Readable.from([Buffer.alloc(256 * 1024 + 1, 0x61)])),
    ).rejects.toThrow(/256 KiB/);
  });
});

describe.runIf(hasPqTlsRuntime)("Sys bootstrap TLS 1.3 + PQ-KEX certificates", () => {
  let tmpDir: string;
  let p384: { keyPem: string; certPem: string };

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-sys-bootstrap-"));
    p384 = makeCert(tmpDir, "p384", ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-384"]);
  });

  afterAll(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it("allowlists ECDSA P-384 and rejects P-256, RSA, and mismatched pairs", async () => {
    const fromStdin = await readSysBootstrapStdin(
      Readable.from([JSON.stringify({ ...p384, token: TOKEN })]),
    );
    expect(fromStdin.token).toBe(TOKEN);

    const p256 = makeCert(tmpDir, "p256", ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256"]);
    const rsa = makeCert(tmpDir, "rsa", ["-newkey", "rsa:2048"]);
    const other = makeCert(tmpDir, "p384-b", [
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:P-384",
    ]);

    expect(() => validateSysBootstrap({ ...p256, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);
    expect(() => validateSysBootstrap({ ...rsa, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);
    expect(() =>
      validateSysBootstrap({ keyPem: p384.keyPem, certPem: other.certPem, token: TOKEN }),
    ).toThrow();
  });

  it("completes a real TLS 1.3 handshake with sysHttpsServerOptions", async () => {
    const server = https.createServer(sysHttpsServerOptions(p384), (_req, res) => res.end("ok"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const { port } = server.address() as AddressInfo;
      const res = await new Promise<{ status: number; body: string; protocol: string | null }>(
        (resolve, reject) => {
          const req = https.request(
            {
              host: "127.0.0.1",
              port,
              agent: false,
              ca: p384.certPem,
              minVersion: "TLSv1.3",
              maxVersion: "TLSv1.3",
              ecdhCurve: SYS_TLS_GROUPS,
              ciphers: SYS_TLS_CIPHERS,
            },
            (r) => {
              const protocol = (r.socket as tls.TLSSocket | null)?.getProtocol() ?? null;
              const chunks: Buffer[] = [];
              r.on("data", (c: Buffer) => chunks.push(c));
              r.on("end", () =>
                resolve({
                  status: r.statusCode ?? 0,
                  body: Buffer.concat(chunks).toString("utf8"),
                  protocol,
                }),
              );
            },
          );
          req.on("error", reject);
          req.end();
        },
      );
      expect(res).toEqual({ status: 200, body: "ok", protocol: "TLSv1.3" });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
