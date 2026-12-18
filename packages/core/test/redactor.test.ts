import { describe, expect, it } from "vitest";
import { createRedactor } from "../src/security/redactor.js";
import type { JsonValue } from "../src/security/redactor.js";

describe("createRedactor (PRFC-0044 §4.7)", () => {
  it("redacts vault values across raw, URL-encoded, JSON-escaped, and base64 forms longest-first", () => {
    const secret = 's3cr3t/with"quotes&spaces';
    const prefixSecret = "s3cr3t";
    const redactor = createRedactor({
      vault: {
        SHORT_KEY: prefixSecret,
        LONG_KEY: secret,
      },
    });

    const raw = `val=${secret} short=${prefixSecret}`;
    const urlEnc = `url=${encodeURIComponent(secret)}`;
    const jsonEsc = `json=${JSON.stringify(secret).slice(1, -1)}`;
    const b64 = `b64=${Buffer.from(secret, "utf8").toString("base64")}`;

    expect(redactor.redactText(raw)).toBe("val=<VAULT:LONG_KEY> short=<VAULT:SHORT_KEY>");
    expect(redactor.redactText(urlEnc)).toBe("url=<VAULT:LONG_KEY>");
    expect(redactor.redactText(jsonEsc)).toBe("json=<VAULT:LONG_KEY>");
    expect(redactor.redactText(b64)).toBe("b64=<VAULT:LONG_KEY>");
  });

  it("redacts Bearer/Basic headers, provider keys, named assignments, URL credentials, PEM, and cml_* leases", () => {
    const redactor = createRedactor();
    const sample = [
      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
      "api_key='my_super_secret_value'",
      "openai=sk-proj-1234567890abcdefghij",
      "github=ghp_1234567890abcdef1234567890abcdef1234",
      "url=https://admin:hunter2@example.com/api",
      "lease1=cml_abcDEF123_-xyz",
      "lease2=cml_rec_987654321_-abc",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----",
    ].join("\n");

    const out = redactor.redactText(sample);
    expect(out).not.toContain("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9");
    expect(out).not.toContain("my_super_secret_value");
    expect(out).not.toContain("sk-proj-1234567890abcdefghij");
    expect(out).not.toContain("ghp_1234567890abcdef1234567890abcdef1234");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("cml_abcDEF123_-xyz");
    expect(out).not.toContain("cml_rec_987654321_-abc");
    expect(out).not.toContain("MIIEpAIBAAKCAQEA");
    expect(out).toContain("[REDACTED_LEASE]");
    expect(out).toContain("[REDACTED_PEM]");
  });

  it("preserves correlation IDs listed in keep even when they resemble tokens", () => {
    const sessionId = "session-2026-12-02-sk-1234567890abcdef";
    const executionId = "cm_exec_ghp_1234567890abcdef";
    const toolCallId = `${executionId}_c1`;
    const redactor = createRedactor({
      keep: [sessionId, executionId, toolCallId],
    });

    const text = `session=${sessionId} exec=${executionId} call=${toolCallId} leak=sk-9999999999999999`;
    const out = redactor.redactText(text);
    expect(out).toContain(sessionId);
    expect(out).toContain(executionId);
    expect(out).toContain(toolCallId);
    expect(out).not.toContain("sk-9999999999999999");
  });

  it("cleans host paths and internal QuickJS/Node stack frames while preserving <codemode> frames", () => {
    const redactor = createRedactor({
      hostPaths: ["D:\\orca\\penguin-harness-chasen", "/Users/alice/workspace"],
    });

    const stack = [
      "TypeError: Cannot read properties of null (reading 'foo') at D:\\orca\\penguin-harness-chasen\\file.ts",
      "    at helper (<codemode>:12:9)",
      "    at <codemode>:24:3",
      "    at evalScript (wasm-function[412]:0x1a2b3)",
      "    at MessagePort.<anonymous> (file:///D:/orca/penguin-harness-chasen/packages/core/dist/codemode/worker.js:88:13)",
      "    at node:internal/worker:294:15",
    ].join("\n");

    const cleaned = redactor.redactStack(stack);
    expect(cleaned).toContain("TypeError: Cannot read properties of null");
    expect(cleaned).toContain("<host_path>");
    expect(cleaned).toContain("at helper (<codemode>:12:9)");
    expect(cleaned).toContain("at <codemode>:24:3");
    expect(cleaned).not.toContain("wasm-function");
    expect(cleaned).not.toContain("node:internal");
    expect(cleaned).not.toContain("worker.js");
  });

  it("handles circular references and enforces UTF-8 byte caps without splitting multi-byte characters", () => {
    const redactor = createRedactor({
      vault: { SECRET: "top-secret-value" },
    });

    const emojiText = "😀😀😀😀😀 top-secret-value 😀😀😀😀😀";
    const capped = redactor.redactStringWithCap(emojiText, 14);
    expect(capped.truncated).toBe(true);
    expect(Buffer.byteLength(capped.text, "utf8")).toBeLessThanOrEqual(14);
    // Must not end with replacement character U+FFFD or lone surrogate
    expect(capped.text).not.toContain("\uFFFD");
    expect(Buffer.from(capped.text, "utf8").toString("utf8")).toBe(capped.text);

    const circular: Record<string, unknown> = {
      name: "root",
      token: "my-secret-token",
      note: "contains top-secret-value inside",
    };
    circular.self = circular;

    const jsonRes = redactor.redactJson(circular as unknown as JsonValue, 1024);
    expect(jsonRes.truncated).toBe(false);
    expect(jsonRes.value).toEqual({
      name: "root",
      token: "[REDACTED]",
      note: "contains <VAULT:SECRET> inside",
      self: "[Circular]",
    });

    const largeObj: JsonValue = {
      items: Array.from({ length: 100 }, (_, i) => `item-${i}-😀-top-secret-value`),
    };
    const truncatedJson = redactor.redactJson(largeObj, 120);
    expect(truncatedJson.truncated).toBe(true);
    const serialized = JSON.stringify(truncatedJson.value);
    expect(Buffer.byteLength(serialized, "utf8")).toBeLessThanOrEqual(120);
    expect(serialized).not.toContain("top-secret-value");
  });
});
