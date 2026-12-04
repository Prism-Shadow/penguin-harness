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
 * - Given a pull-capable source, AdapterClient posts eval.run with the decrypted control token,
 *   receives a 202 job id, and polls eval.jobs until the completed result.
 * - Given a wrong eval control token, the adapter's 401 maps to RsiError unauthorized for both
 *   eval.run and eval.jobs.
 * - Given a source without a control token, without the eval capability, or push-only, eval calls
 *   are refused before any network request.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { RsiError, type HarnessCapabilities } from "@prismshadow/rsi-protocol";
import { afterEach, beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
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
  let server: ReturnType<typeof createServer>;
  let port = 0;
  let evalRunMethod = "";
  let evalJobMethod = "";
  let evalRunAuth: string | undefined;
  let evalJobAuth: string | undefined;

  beforeAll(async () => {
    server = createServer((req, res) => {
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
      if (req.url === "/v1/eval/run") {
        evalRunMethod = req.method ?? "";
        evalRunAuth = req.headers.authorization;
        if (req.headers.authorization !== "Bearer adapter-secret") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "unauthorized", message: "missing token" } }));
          return;
        }
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ job_id: "job-1", state: "queued" }));
        return;
      }
      if (req.url === "/v1/eval/jobs/job-1") {
        evalJobMethod = req.method ?? "";
        evalJobAuth = req.headers.authorization;
        if (req.headers.authorization !== "Bearer adapter-secret") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "unauthorized", message: "missing token" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            job_id: "job-1",
            state: "completed",
            created_at: "2026-12-03T00:00:00.000Z",
            updated_at: "2026-12-03T00:00:01.000Z",
            result: {
              status: "completed",
              session_id: "eval-session-1",
              duration_ms: 1000,
              artifacts: [],
              candidate_hashes: {},
            },
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  beforeEach(() => {
    evalRunMethod = "";
    evalJobMethod = "";
    evalRunAuth = undefined;
    evalJobAuth = undefined;
  });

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
  });

  it("runs and polls eval jobs through the authenticated adapter channel", async () => {
    const masterKey = randomBytes(32);
    const client = new AdapterClient({ masterKey });
    const evalCaps: HarnessCapabilities = { ...CAPS, eval: { run: true } };
    const evalSrc = source("src-eval", "p1", {
      connectionModes: ["push", "pull"],
      endpointUrl: `http://127.0.0.1:${port}`,
      controlTokenEnc: encryptControlToken(masterKey, "src-eval", "adapter-secret"),
      capabilities: evalCaps,
    });

    const accepted = await client.runEval(evalSrc, {
      case_id: "CASE-001",
      prompt: "Do the task.",
      async: true,
    });
    expect(accepted).toEqual({ job_id: "job-1", state: "queued" });
    const job = await client.getEvalJob(evalSrc, "job-1");
    expect(job).toMatchObject({
      job_id: "job-1",
      state: "completed",
      result: { status: "completed", session_id: "eval-session-1" },
    });
    expect(evalRunMethod).toBe("POST");
    expect(evalJobMethod).toBe("GET");
    expect(evalRunAuth).toBe("Bearer adapter-secret");
    expect(evalJobAuth).toBe("Bearer adapter-secret");
  });

  it("maps a wrong eval token to unauthorized", async () => {
    const masterKey = randomBytes(32);
    const client = new AdapterClient({ masterKey });
    const evalCaps: HarnessCapabilities = { ...CAPS, eval: { run: true } };
    const wrongAuthSrc = source("src-eval", "p1", {
      connectionModes: ["push", "pull"],
      endpointUrl: `http://127.0.0.1:${port}`,
      controlTokenEnc: encryptControlToken(masterKey, "src-eval", "wrong-secret"),
      capabilities: evalCaps,
    });

    await expect(
      client.runEval(wrongAuthSrc, { case_id: "CASE-001", prompt: "Do the task." }),
    ).rejects.toMatchObject({ name: "RsiError", code: "unauthorized", status: 401 });
    await expect(client.getEvalJob(wrongAuthSrc, "job-1")).rejects.toMatchObject({
      name: "RsiError",
      code: "unauthorized",
      status: 401,
    });
    expect(evalRunMethod).toBe("POST");
    expect(evalJobMethod).toBe("GET");
  });

  it("refuses eval before dispatch without a control token, eval capability, or pull mode", async () => {
    const masterKey = randomBytes(32);
    const client = new AdapterClient({ masterKey });
    const evalCaps: HarnessCapabilities = { ...CAPS, eval: { run: true } };

    const noTokenSrc = source("src-eval", "p1", {
      connectionModes: ["push", "pull"],
      endpointUrl: `http://127.0.0.1:${port}`,
      capabilities: evalCaps,
    });
    await expect(
      client.runEval(noTokenSrc, { case_id: "CASE-001", prompt: "Do the task." }),
    ).rejects.toMatchObject({ name: "RsiError", code: "unauthorized" });

    const noEvalSrc = source("src-eval", "p1", {
      connectionModes: ["push", "pull"],
      endpointUrl: `http://127.0.0.1:${port}`,
      controlTokenEnc: encryptControlToken(masterKey, "src-eval", "adapter-secret"),
      capabilities: CAPS,
    });
    await expect(
      client.runEval(noEvalSrc, { case_id: "CASE-001", prompt: "Do the task." }),
    ).rejects.toMatchObject({ code: "unsupported_capability" });

    const pushOnly = source("src-eval-push", "p1", {
      connectionModes: ["push"],
      endpointUrl: `http://127.0.0.1:${port}`,
    });
    await expect(
      client.runEval(pushOnly, { case_id: "CASE-001", prompt: "Do the task." }),
    ).rejects.toMatchObject({ code: "unsupported_capability" });
    expect(evalRunMethod).toBe("");
  });
});
