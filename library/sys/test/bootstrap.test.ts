/**
 * Behavior tests for `@prismshadow/penguin-library-sys/bootstrap`:
 *
 * - Given short or non-ASCII tokens, `validateSysBootstrap` fails before touching TLS.
 * - Given empty or malformed `allowedHosts`, `normalizeAllowedHosts` fails closed; valid entries
 *   normalize hostnames and preserve explicit `:443` pinning.
 * - Given `stdin` payloads, `readSysBootstrapStdin` rejects empty input and >256 KiB payloads,
 *   and parses valid JSON credentials.
 * - Given HTTP/upgrade headers, `createSysAuthorizer` rejects any `Origin` (including `"null"`)
 *   with `403 origin_forbidden`, rejects disallowed `Host` (including `:443`-pinned mismatch) with
 *   `403 host_forbidden`, rejects missing/wrong Bearer with `401 unauthorized`, and accepts valid
 *   headers.
 * - Given TLS 1.3 + PQ-KEX certificates on a supporting OpenSSL runtime, ECDSA P-384 is accepted
 *   and completes a real TLS 1.3 handshake, while P-256, RSA, and mismatched cert/key pairs fail.
 */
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

  it("normalizes allowedHosts and rejects empty or malformed authorities", () => {
    expect(normalizeAllowedHosts(undefined)).toEqual(["127.0.0.1", "localhost", "[::1]"]);
    expect(normalizeAllowedHosts(["LocalHost:443", "127.0.0.1:8443", "[::1]"])).toEqual([
      "localhost:443",
      "127.0.0.1:8443",
      "[::1]",
    ]);
    expect(() => normalizeAllowedHosts([])).toThrow(/allowedHosts/);
    expect(() => normalizeAllowedHosts(["bad host"])).toThrow(/invalid authority/);
    expect(() => normalizeAllowedHosts(["user@localhost"])).toThrow(/invalid authority/);
    expect(() => normalizeAllowedHosts(["localhost/path"])).toThrow(/invalid authority/);
    expect(() => normalizeAllowedHosts(["local\nhost"])).toThrow(/invalid authority/);
    expect(() => normalizeAllowedHosts(["localhost:"])).toThrow(/invalid authority/);
    expect(() => normalizeAllowedHosts(["[::1]:"])).toThrow(/invalid authority/);
    expect(() => normalizeAllowedHosts(["0177.0.0.1"])).toThrow(/invalid authority/);
  });

  it("enforces Origin rejection, Host allowlist (incl. :443 pin), and constant-time Bearer", () => {
    const authorize = createSysAuthorizer({
      token: TOKEN,
      allowedHosts: ["127.0.0.1", "localhost:443"],
    });

    expect(
      authorize({ origin: "null", host: "127.0.0.1:8443", authorization: `Bearer ${TOKEN}` }),
    ).toEqual({ ok: false, status: 403, code: "origin_forbidden" });

    expect(
      authorize({
        origin: "https://evil.example",
        host: "127.0.0.1:8443",
        authorization: `Bearer ${TOKEN}`,
      }),
    ).toEqual({ ok: false, status: 403, code: "origin_forbidden" });

    expect(
      authorize({ origin: undefined, host: "evil.example:8443", authorization: `Bearer ${TOKEN}` }),
    ).toEqual({ ok: false, status: 403, code: "host_forbidden" });

    // `localhost:443` accepts `localhost` (implicit 443) and `localhost:443`, but not `localhost:8443`.
    expect(
      authorize({ origin: undefined, host: "localhost:8443", authorization: `Bearer ${TOKEN}` }),
    ).toEqual({ ok: false, status: 403, code: "host_forbidden" });
    expect(
      authorize({ origin: undefined, host: "localhost", authorization: `Bearer ${TOKEN}` }),
    ).toEqual({ ok: true });
    expect(
      authorize({ origin: undefined, host: "localhost:443", authorization: `Bearer ${TOKEN}` }),
    ).toEqual({ ok: true });

    expect(
      authorize({ origin: undefined, host: "127.0.0.1:8443", authorization: undefined }),
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });
    expect(
      authorize({
        origin: undefined,
        host: "127.0.0.1:8443",
        authorization: `Bearer ${"b".repeat(64)}`,
      }),
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });

    expect(
      authorize({
        origin: undefined,
        host: "127.0.0.1:8443",
        authorization: `Bearer ${TOKEN}`,
      }),
    ).toEqual({ ok: true });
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
    p384 = makeSelfSigned(tmpDir, "p384", ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-384"]);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("accepts ECDSA P-384 and rejects P-256, RSA, and mismatched cert/key pairs", async () => {
    const validated = validateSysBootstrap({ ...p384, token: TOKEN });
    expect(validated.allowedHosts).toEqual(["127.0.0.1", "localhost", "[::1]"]);

    const fromStdin = await readSysBootstrapStdin(
      Readable.from([JSON.stringify({ ...p384, token: TOKEN })]),
    );
    expect(fromStdin.token).toBe(TOKEN);

    const p256 = makeSelfSigned(tmpDir, "p256", [
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:P-256",
    ]);
    expect(() => validateSysBootstrap({ ...p256, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);

    const rsa = makeSelfSigned(tmpDir, "rsa", ["-newkey", "rsa:2048"]);
    expect(() => validateSysBootstrap({ ...rsa, token: TOKEN })).toThrow(/P-384 or ML-DSA-65/);

    const otherP384 = makeSelfSigned(tmpDir, "p384-b", [
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:P-384",
    ]);
    expect(() =>
      validateSysBootstrap({ keyPem: p384.keyPem, certPem: otherP384.certPem, token: TOKEN }),
    ).toThrow();
  });

  it("completes a real TLS 1.3 handshake with sysHttpsServerOptions", async () => {
    const server = https.createServer(sysHttpsServerOptions(p384), (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const result = await new Promise<{ status: number; body: string; protocol: string | null }>(
        (resolve, reject) => {
          const req = https.request(
            {
              host: "127.0.0.1",
              port,
              path: "/",
              agent: false,
              ca: p384.certPem,
              minVersion: "TLSv1.3",
              maxVersion: "TLSv1.3",
              ecdhCurve: SYS_TLS_GROUPS,
              ciphers: SYS_TLS_CIPHERS,
            },
            (res) => {
              const protocol = (res.socket as tls.TLSSocket | null)?.getProtocol() ?? null;
              const chunks: Buffer[] = [];
              res.on("data", (chunk: Buffer) => chunks.push(chunk));
              res.on("end", () => {
                resolve({
                  status: res.statusCode ?? 0,
                  body: Buffer.concat(chunks).toString("utf8"),
                  protocol,
                });
              });
            },
          );
          req.on("error", reject);
          req.end();
        },
      );
      expect(result).toEqual({ status: 200, body: "ok", protocol: "TLSv1.3" });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
