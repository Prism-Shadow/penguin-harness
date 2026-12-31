/**
 * Provider key minting (the OAuth-style flow a catalog group declares), as the service and its
 * helpers speak it — the PKCE derivation, the authorize URL, the code exchange, the flow store,
 * the callback origin and the opened mode.
 *
 * - PKCE: the challenge is the unpadded base64url SHA-256 of a fresh, in-window verifier; the
 *   authorize URL carries the callback, the harness's own app URL and the key name, encoded,
 *   and manual mode omits the callback but still pins S256.
 * - The exchange posts code, verifier and method as JSON and returns the key; a 400, a 403, any
 *   other failure, a 200 without a usable key and an unreachable endpoint each map to their own
 *   reason, never carrying the request's detail.
 * - A flow belongs to one user in one Project, expires after ten minutes and is single use; a
 *   failed exchange or an unstorable key ends it with its reason. A redirect deposits the code
 *   once (a manual flow takes none) and only the owner's poll redeems it; an unpolled deposit
 *   expires with the flow. The callback origin follows the request unless a proxy is trusted.
 * - A redirect opens only to an origin the authorization page accepts — HTTPS, or plain HTTP to
 *   `localhost`, `[::1]` or `127.x.x.x`; asked for anywhere else (a LAN address, a hostname,
 *   `0.0.0.0`), the flow opens in manual mode, says so, and still takes a pasted code.
 *
 * The routes that drive this service (the owner gate, the redirect receiver's session
 * exemption, the group-key write and the default offer) mount the full server app and stay
 * with the server suite. No test here reaches the network: the exchange endpoint is the
 * suite's fetch fake, handed to `exchangeCode` and the service.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { APP_URL } from "@prismshadow/penguin-core";
import { providerInfo } from "../src/model-catalog/catalog.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  buildAuthorizeUrl,
  codeChallenge,
  createVerifier,
  exchangeCode,
  FLOW_TTL_MS,
  ModelOAuthService,
  openedMode,
} from "../src/model-oauth-service.js";
import { publicOrigin } from "@prismshadow/penguin-library-http/public-origin";
import { fakeFetch, jsonResponse } from "./fixtures/fetch.js";
import type { FetchFake } from "./fixtures/fetch.js";

/** The catalog group under test; the flow exists only because this entry declares it. */
const TOKENDANCE = providerInfo("tokendance")!;

describe("PKCE derivation", () => {
  it("challenge is the unpadded base64url SHA-256 of the verifier (RFC 7636 vector)", () => {
    expect(codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("challenge carries no base64 padding or non-url characters", () => {
    const challenge = codeChallenge(createVerifier());
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("verifier is inside the spec's 43-128 window and alphabet, and is not reused", () => {
    const a = createVerifier();
    const b = createVerifier();
    expect(a).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
    expect(a.length).toBe(72);
    expect(a).not.toBe(b);
  });
});

describe("authorize URL", () => {
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("carries the callback URL, the app URL and the key name, all percent-encoded", () => {
    const url = buildAuthorizeUrl({
      oauth: TOKENDANCE.oauth!,
      challenge,
      callbackUrl: "http://127.0.0.1:8123/api/projects/p1/model-oauth/callback?flow=abc-_1",
    });
    expect(url.startsWith(`${TOKENDANCE.oauth!.authorizeUrl}?`)).toBe(true);
    const q = new URL(url).searchParams;
    expect(q.get("callback_url")).toBe(
      "http://127.0.0.1:8123/api/projects/p1/model-oauth/callback?flow=abc-_1",
    );
    expect(q.get("code_challenge")).toBe(challenge);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("app_url")).toBe(APP_URL);
    expect(q.get("key_name")).toBe("PenguinHarness");
    // The two URL-valued parameters travel escaped, never raw.
    expect(url).toContain("app_url=https%3A%2F%2Fpenguin.ooo%2F");
    expect(url).toContain("callback_url=http%3A%2F%2F127.0.0.1%3A8123%2F");
    expect(url).not.toContain("?flow=abc-_1&code_challenge");
  });

  it("app_url is the harness's own stable URL, not the callback's ephemeral port", () => {
    const url = buildAuthorizeUrl({
      oauth: TOKENDANCE.oauth!,
      challenge,
      callbackUrl: "http://127.0.0.1:51234/api/projects/p1/model-oauth/callback?flow=x",
    });
    expect(new URL(url).searchParams.get("app_url")).toBe(APP_URL);
    expect(new URL(url).searchParams.get("app_url")).not.toContain("51234");
  });

  it("manual mode omits the callback and still pins S256", () => {
    const q = new URL(buildAuthorizeUrl({ oauth: TOKENDANCE.oauth!, challenge })).searchParams;
    expect(q.has("callback_url")).toBe(false);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toBe(challenge);
  });
});

describe("code exchange", () => {
  const call = (impl: typeof fetch) =>
    exchangeCode({
      exchangeUrl: TOKENDANCE.oauth!.exchangeUrl,
      code: "the-code",
      verifier: "the-verifier",
      fetchImpl: impl,
    });

  it("posts the code, the verifier and the method as JSON, and returns the minted key", async () => {
    const exchange = fakeFetch(() => jsonResponse({ key: "sk-minted" }));
    const res = await call(exchange.fetch);
    expect(res).toEqual({ ok: true, key: "sk-minted" });
    expect(exchange.calls.map((c) => c.url)).toEqual([TOKENDANCE.oauth!.exchangeUrl]);
    expect(JSON.parse(exchange.calls[0]!.body)).toEqual({
      code: "the-code",
      code_verifier: "the-verifier",
      code_challenge_method: "S256",
    });
  });

  it("400 is a malformed authorization request; 403 is a rejected code", async () => {
    const fail = (status: number) =>
      call(fakeFetch(() => jsonResponse({ error: "no" }, status)).fetch);
    expect(await fail(400)).toEqual({ ok: false, error: "invalid_request" });
    expect(await fail(403)).toEqual({ ok: false, error: "code_rejected" });
    expect(await fail(500)).toEqual({ ok: false, error: "upstream_failed" });
  });

  it("a 200 without a usable key is a failure, not a key", async () => {
    const answered = (response: Response) => call(fakeFetch(() => response).fetch);
    expect(await answered(jsonResponse({ key: "" }))).toEqual({
      ok: false,
      error: "upstream_failed",
    });
    expect(await answered(jsonResponse({}))).toEqual({ ok: false, error: "upstream_failed" });
    expect(await answered(new Response("not json", { status: 200 }))).toEqual({
      ok: false,
      error: "upstream_failed",
    });
  });

  it("a transport failure reports unreachable and carries no detail (the request holds the code)", async () => {
    const res = await call(
      fakeFetch(() => {
        throw new Error("connect ECONNREFUSED sk-leak");
      }).fetch,
    );
    expect(res).toEqual({ ok: false, error: "unreachable" });
    expect(JSON.stringify(res)).not.toContain("sk-leak");
  });
});

describe("flow store", () => {
  let clock: number;
  let applied: { projectId: string; provider: string; apiKey: string }[];
  /** The provider's exchange endpoint. */
  let exchange: FetchFake;
  /** Codes the exchange endpoint was asked to redeem, in order. */
  const exchanged = () =>
    exchange.calls.map((call) => (JSON.parse(call.body) as { code: string }).code);
  let service: ModelOAuthService;

  const start = () =>
    service.start({
      projectId: "p1",
      userId: "u1",
      provider: "tokendance",
      mode: "callback",
      callbackOrigin: "http://127.0.0.1:8123",
    });

  beforeEach(() => {
    clock = 1_700_000_000_000;
    applied = [];
    exchange = fakeFetch(() => jsonResponse({ key: "sk-minted" }));
    service = new ModelOAuthService({
      applyGroupKey: async (projectId: string, provider: string, apiKey: string) => {
        applied.push({ projectId, provider, apiKey });
        return { applied: 6 };
      },
      fetchImpl: exchange.fetch,
      clock: { now: () => new Date(clock) },
    });
  });

  it("refuses a provider that declares no flow, and one that is not in the catalog at all", () => {
    for (const provider of ["deepseek", "custom", "not-a-provider"]) {
      expect(() =>
        service.start({
          projectId: "p1",
          userId: "u1",
          provider,
          mode: "callback",
          callbackOrigin: "http://127.0.0.1:8123",
        }),
      ).toThrow(HttpError);
    }
  });

  it("the callback URL keeps its query, so the flow id rides back with the code", () => {
    const { flowId, authorizeUrl } = start();
    expect(new URL(authorizeUrl).searchParams.get("callback_url")).toBe(
      `http://127.0.0.1:8123/api/projects/p1/model-oauth/callback?flow=${encodeURIComponent(flowId)}`,
    );
    // Opaque and unguessable: 32 random bytes, base64url.
    expect(flowId).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("a flow belongs to one user in one Project; anyone else sees a 404", async () => {
    const { flowId } = start();
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).status).toBe("pending");
    await expect(service.poll({ flowId, userId: "u2", projectId: "p1" })).rejects.toThrow(
      HttpError,
    );
    await expect(service.poll({ flowId, userId: "u1", projectId: "p2" })).rejects.toThrow(
      HttpError,
    );
    await expect(service.poll({ flowId: "nope", userId: "u1", projectId: "p1" })).rejects.toThrow(
      HttpError,
    );
  });

  it("expires after ten minutes, and the expired flow is gone rather than failed", async () => {
    const { flowId } = start();
    clock += 10 * 60 * 1000 - 1;
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).status).toBe("pending");
    clock += 1;
    await expect(service.poll({ flowId, userId: "u1", projectId: "p1" })).rejects.toThrow(
      HttpError,
    );
    await expect(
      service.complete({ flowId, userId: "u1", projectId: "p1", code: "c" }),
    ).rejects.toThrow(HttpError);
  });

  it("is single use: the second redemption is refused and the verifier is spent only once", async () => {
    const { flowId } = start();
    expect(await service.complete({ flowId, userId: "u1", projectId: "p1", code: "c" })).toEqual({
      ok: true,
      applied: 6,
    });
    expect(applied).toEqual([{ projectId: "p1", provider: "tokendance", apiKey: "sk-minted" }]);
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).status).toBe("done");
    await expect(
      service.complete({ flowId, userId: "u1", projectId: "p1", code: "c" }),
    ).rejects.toThrow(HttpError);
    expect(applied).toHaveLength(1);
  });

  it("a failed exchange ends the flow and reports the mapped reason", async () => {
    service = new ModelOAuthService({
      applyGroupKey: async () => ({ applied: 6 }),
      fetchImpl: fakeFetch(() => jsonResponse({}, 403)).fetch,
      clock: { now: () => new Date(clock) },
    });
    const { flowId } = start();
    expect(await service.complete({ flowId, userId: "u1", projectId: "p1", code: "c" })).toEqual({
      ok: false,
      error: "code_rejected",
    });
    const state = await service.poll({ flowId, userId: "u1", projectId: "p1" });
    expect(state).toEqual({ status: "error", provider: "tokendance", error: "code_rejected" });
  });

  it("a key that cannot be stored is reported as such, not as a success", async () => {
    service = new ModelOAuthService({
      applyGroupKey: async () => {
        throw new Error("disk full");
      },
      fetchImpl: fakeFetch(() => jsonResponse({ key: "sk-minted" })).fetch,
      clock: { now: () => new Date(clock) },
    });
    const { flowId } = start();
    expect(await service.complete({ flowId, userId: "u1", projectId: "p1", code: "c" })).toEqual({
      ok: false,
      error: "apply_failed",
    });
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).error).toBe(
      "apply_failed",
    );
  });

  it("a deposited code is redeemed by the owner's poll, not by the deposit itself", async () => {
    const { flowId } = start();
    service.deposit({ flowId, projectId: "p1", code: "redirected-code" });
    // The deposit alone reaches no provider and writes nothing.
    expect(applied).toEqual([]);
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).status).toBe("done");
    expect(applied).toEqual([{ projectId: "p1", provider: "tokendance", apiKey: "sk-minted" }]);
    // `applied` is set on the redeeming poll only, so the route publishes the change once.
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).applied).toBeUndefined();
    expect(applied).toHaveLength(1);
  });

  it("a manual flow has no redirect to receive, so it cannot be deposited into", () => {
    const { flowId } = service.start({
      projectId: "p1",
      userId: "u1",
      provider: "tokendance",
      mode: "manual",
      callbackOrigin: "http://127.0.0.1:8123",
    });
    expect(() => service.deposit({ flowId, projectId: "p1", code: "c" })).toThrow(HttpError);
  });

  it("the deposit slot holds one code: a second redirect neither overwrites it nor re-arms it", async () => {
    const { flowId } = start();
    service.deposit({ flowId, projectId: "p1", code: "first" });
    expect(() => service.deposit({ flowId, projectId: "p1", code: "second" })).toThrow(HttpError);
    expect((await service.poll({ flowId, userId: "u1", projectId: "p1" })).status).toBe("done");
    expect(exchanged()).toEqual(["first"]);
    // And once redeemed there is nothing left to deposit into either.
    expect(() => service.deposit({ flowId, projectId: "p1", code: "third" })).toThrow(HttpError);
    expect(exchanged()).toEqual(["first"]);
  });

  it("a deposited code that nobody polls for expires with the flow", async () => {
    const { flowId } = start();
    service.deposit({ flowId, projectId: "p1", code: "never-polled" });
    clock += FLOW_TTL_MS;
    await expect(service.poll({ flowId, userId: "u1", projectId: "p1" })).rejects.toThrow(
      HttpError,
    );
    expect(exchanged()).toEqual([]);
    expect(applied).toEqual([]);
  });
});

describe("callback origin", () => {
  it("follows the request's own URL when no proxy is trusted", () => {
    expect(publicOrigin("http://192.168.1.4:7364/api/x", {}, false)).toBe(
      "http://192.168.1.4:7364",
    );
    // Untrusted headers are ignored outright, so a caller cannot choose where the redirect lands.
    expect(
      publicOrigin("http://192.168.1.4:7364/api/x", { proto: "https", host: "evil.test" }, false),
    ).toBe("http://192.168.1.4:7364");
  });

  it("honours the forwarded pair once the deployment trusts it, one value each", () => {
    expect(
      publicOrigin(
        "http://127.0.0.1:7364/api/x",
        { proto: "HTTPS", host: "penguin.example" },
        true,
      ),
    ).toBe("https://penguin.example");
    // A list is what an appending proxy makes of a client's own header: the request's own
    // scheme and Host stand in, as they do when the headers are absent.
    expect(
      publicOrigin(
        "http://127.0.0.1:7364/api/x",
        { proto: "https, http", host: "penguin.example, inner" },
        true,
      ),
    ).toBe("http://127.0.0.1:7364");
    expect(publicOrigin("http://127.0.0.1:7364/api/x", {}, true)).toBe("http://127.0.0.1:7364");
  });
});

describe("opened mode", () => {
  it("keeps the redirect for HTTPS and for plain HTTP to a loopback host", () => {
    for (const origin of [
      "http://localhost:7364",
      "http://127.0.0.1:7364",
      "http://127.8.9.10:7364",
      "http://[::1]:7364",
      "https://penguin.example",
      "https://192.168.1.10:7364",
    ]) {
      expect(openedMode("callback", origin), origin).toBe("callback");
    }
  });

  it("opens a manual flow where the provider refuses to redirect: plain HTTP off loopback", () => {
    for (const origin of [
      "http://192.168.1.10:7364",
      "http://penguin.lan:7364",
      "http://0.0.0.0:7364",
      "http://app.localhost:7364",
      "not a url",
    ]) {
      expect(openedMode("callback", origin), origin).toBe("manual");
    }
  });

  it("never turns a manual request into a redirect", () => {
    expect(openedMode("manual", "http://localhost:7364")).toBe("manual");
  });
});
