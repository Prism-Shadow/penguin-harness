/**
 * Master key encryption and SSRF-safe outbound AdapterClient:
 * - Given a dataDir without master.key, loadOrCreateMasterKey creates a 32-byte key on disk;
 *   given RSI_MASTER_KEY, the environment key overrides and does not touch disk.
 * - Given a control token encrypted under sourceId AAD, decrypting returns the plaintext only
 *   for the same master key and sourceId, rejecting tampered ciphertext or another sourceId.
 * - Given metadata, unspecified, link-local, unallowlisted private, or plain-HTTP remote URLs
 *   or embedded credentials, validateAdapterUrl / assertAllowedIp reject them, and cloud
 *   metadata cannot be bypassed even by allowedCidrs.
 * - Given allowedCidrs / allowedHosts, permitted corporate private targets resolve cleanly,
 *   while DNS resolution returning any blocked IP or a 3xx redirect is refused.
 * - Given a real loopback adapter endpoint, AdapterClient decrypts the control token, attaches
 *   Bearer auth, parses /v1/info, maps RsiErrorEnvelope back to RsiError, and refuses
 *   push-only sources without making a network call.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { RsiError, type HarnessCapabilities } from "@prismshadow/rsi-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { AdapterClient } from "../src/client/adapter-client.js";
import {
  assertAllowedIp,
  resolveAndValidateHost,
  SsrfError,
  validateAdapterUrl,
} from "../src/client/ssrf.js";
import {
  ControlTokenCryptoError,
  decryptControlToken,
  encryptControlToken,
  loadOrCreateMasterKey,
  masterKeyPath,
  parseMasterKey,
} from "../src/service/crypto.js";
import { AVAILABLE, source } from "./helpers.js";

const CAPS: HarnessCapabilities = {
  traces: { list: true, pull: true, push: true, source_replay: false },
  skills: {
    pull: true,
    push: true,
    rollback: true,
    needs_manual_approval: false,
    scopes: [],
    writable: true,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};

describe("control token crypto and master key lifecycle", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  it("loads or creates a persistent 32-byte master.key and lets env override without writing disk", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-master-"));
    dirs.push(dir);

    const envRaw = randomBytes(32).toString("hex");
    const envKey = loadOrCreateMasterKey(dir, envRaw);
    expect(envKey).toEqual(parseMasterKey(envRaw));
    expect(existsSync(masterKeyPath(dir))).toBe(false);

    const created = loadOrCreateMasterKey(dir);
    expect(created).toHaveLength(32);
    expect(existsSync(masterKeyPath(dir))).toBe(true);
    expect(await readFile(masterKeyPath(dir), "utf8")).toMatch(/^[A-Za-z0-9_-]{43}\r?\n$/);
    expect(loadOrCreateMasterKey(dir)).toEqual(created);

    expect(() => parseMasterKey("too-short")).toThrow(/32-byte key/);
  });

  it("round-trips AES-256-GCM envelopes and rejects tampering or cross-source AAD misuse", () => {
    const key = randomBytes(32);
    const otherKey = randomBytes(32);
    const encrypted = encryptControlToken(key, "src-a", "ctl-secret-value");
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain("ctl-secret-value");
    expect(decryptControlToken(key, "src-a", encrypted)).toBe("ctl-secret-value");

    expect(() => decryptControlToken(key, "src-b", encrypted)).toThrow(ControlTokenCryptoError);
    expect(() => decryptControlToken(otherKey, "src-a", encrypted)).toThrow(
      ControlTokenCryptoError,
    );

    const parts = encrypted.split(".");
    const flipped = `${parts[0]}.${parts[1]!.slice(0, -2)}AA.${parts[2]}`;
    expect(() => decryptControlToken(key, "src-a", flipped)).toThrow(ControlTokenCryptoError);
    expect(() => decryptControlToken(key, "src-a", "bad-envelope")).toThrow(
      ControlTokenCryptoError,
    );
  });
});

describe("SSRF guard and AdapterClient", () => {
  it("blocks metadata, link-local, private CIDRs, IPv4-mapped IPv6, credentials, and plain remote HTTP", () => {
    for (const ip of [
      "169.254.169.254",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "0.0.0.0",
      "fe80::1",
      "10.1.2.3",
      "172.16.5.4",
      "192.168.1.50",
      "fc00::1",
      "100.64.0.1",
      "fe80::1%eth0",
    ]) {
      expect(() => assertAllowedIp(ip)).toThrow(SsrfError);
    }

    // Cloud metadata stays blocked even if allowedCidrs tries to permit 169.254.0.0/16.
    expect(() => assertAllowedIp("169.254.169.254", { allowedCidrs: ["169.254.0.0/16"] })).toThrow(
      SsrfError,
    );

    // Explicit enterprise CIDR and host allowlists unlock matching private hosts only.
    expect(assertAllowedIp("10.20.0.15", { allowedCidrs: ["10.20.0.0/16"] })).toEqual({
      address: "10.20.0.15",
      family: 4,
    });
    expect(() => assertAllowedIp("10.21.0.1", { allowedCidrs: ["10.20.0.0/16"] })).toThrow(
      SsrfError,
    );

    expect(() => validateAdapterUrl("http://adapter.example.com")).toThrow(SsrfError);
    expect(() => validateAdapterUrl("https://user:pass@adapter.example.com")).toThrow(SsrfError);
    expect(() => validateAdapterUrl("ftp://adapter.example.com")).toThrow(SsrfError);
    expect(() =>
      validateAdapterUrl("https://evil.com", { allowedHosts: ["*.corp.internal"] }),
    ).toThrow(SsrfError);
    expect(
      validateAdapterUrl("https://node1.corp.internal:7374", {
        allowedHosts: ["*.corp.internal"],
      }).hostname,
    ).toBe("node1.corp.internal");
    expect(validateAdapterUrl("http://127.0.0.1:7374").hostname).toBe("127.0.0.1");
  });

  it("blocks DNS resolutions containing private IPs and succeeds on public or allowlisted DNS", async () => {
    await expect(
      resolveAndValidateHost(new URL("https://rebind.example:7374"), {}, async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ]),
    ).rejects.toThrow(SsrfError);

    const allowed = await resolveAndValidateHost(
      new URL("https://node1.corp.internal:7374"),
      { allowedCidrs: ["10.0.0.0/8"] },
      async () => [{ address: "10.0.0.5", family: 4 }],
    );
    expect(allowed).toEqual({ address: "10.0.0.5", family: 4 });
  });

  it("sends decrypted bearer tokens via pinned loopback lookup, rejects 3xx redirects, maps RsiError, and guards push-only sources", async () => {
    const masterKey = randomBytes(32);
    const server = createServer((req, res) => {
      if (req.url === "/v1/info") {
        if (req.headers.authorization !== "Bearer adapter-secret") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: {
                code: "unauthorized",
                message: "missing token",
                phase: "discovery",
                retryable: false,
                repair_hint: "token",
              },
            }),
          );
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            protocol_version: "v1",
            source_id: "src-pull",
            harness_type: "penguin",
            connection_modes: ["push", "pull"],
            access_level: "white_box",
            capabilities: CAPS,
            default_visibility: AVAILABLE,
          }),
        );
        return;
      }
      if (req.url === "/v1/skills/pull") {
        res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const client = new AdapterClient({ masterKey });
      const pullSrc = source("src-pull", "p1", {
        connectionModes: ["push", "pull"],
        endpointUrl: `http://127.0.0.1:${port}`,
        controlTokenEnc: encryptControlToken(masterKey, "src-pull", "adapter-secret"),
      });

      const info = await client.getInfo(pullSrc);
      expect(info.source_id).toBe("src-pull");

      const wrongAuthSrc = source("src-pull", "p1", {
        connectionModes: ["push", "pull"],
        endpointUrl: `http://127.0.0.1:${port}`,
        controlTokenEnc: encryptControlToken(masterKey, "src-pull", "wrong-secret"),
      });
      await expect(client.getInfo(wrongAuthSrc)).rejects.toMatchObject({
        name: "RsiError",
        code: "unauthorized",
        status: 401,
      });

      await expect(client.pullSkills(pullSrc, {})).rejects.toMatchObject({
        name: "SsrfError",
        code: "redirect_disallowed",
      });

      const pushOnly = source("src-push", "p1", {
        connectionModes: ["push"],
        endpointUrl: `http://127.0.0.1:${port}`,
      });
      await expect(client.getInfo(pushOnly)).rejects.toBeInstanceOf(RsiError);
      await expect(client.getInfo(pushOnly)).rejects.toMatchObject({
        code: "unsupported_capability",
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
