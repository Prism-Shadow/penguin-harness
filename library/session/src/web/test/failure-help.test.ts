/**
 * What a failed model request says to the person and what it offers (chat/failure-help.ts), from
 * what a provider answers to the sentence and the button.
 *
 * - Given an answer as a provider, its client or Node words it, then it is told for what it is,
 *   whatever code it carries, and the button leads to what solves it.
 * - Given a cause that nobody can tell for certain, then who refused, the code and the provider's
 *   own sentence are shown instead of a guess, without the keys and passwords it repeats; given a
 *   known cause, then neither the sentence nor a code is shown.
 * - Given another model was chosen since, then what helps is to retry; given the same one, then
 *   nothing has changed.
 * - Given somebody who may not open the settings that would help, then who can is said, and the
 *   button is one that this person can use.
 * - Given an address that a person typed, then a failure it may be to blame for leads there.
 * - Given no provider or model on record, then the sentence still reads as one.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  failureHelp,
  type FailedRequest,
  type FailureFix,
  type FailureKind,
} from "@prismshadow/penguin-library-session/web/chat/failure-help";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";

const t = en.chat.failure;
const model = { provider: "deepseek", modelId: "deepseek-chat" };
const relay = { provider: "my-relay", modelId: "m" };
const claude = { provider: "anthropic", modelId: "claude-haiku" };
const failed = (errorCode: string, message?: string): FailedRequest => ({
  errorCode,
  message,
  model,
});

beforeEach(() => setActiveStrings(en));
afterEach(() => setActiveStrings(zh));

it.each<[kind: FailureKind, fix: FailureFix, errorCode: string, message?: string]>([
  ["key", "key", "auth"],
  ["key", "key", "auth", "401 Authentication Fails, Your api key: ****ong is invalid"],
  ["key", "key", "auth", "401 Invalid API key. Check your plan and billing details."],
  ["key", "key", "auth", "401 The API key you provided has been revoked. Model gpt-5 not found."],
  ["key", "key", "auth", "401 This model is not supported by your key"],
  ["key", "key", "auth", "401 令牌已过期，余额不足"],
  ["key", "key", "rejected", "400 API key not valid"],
  ["key", "key", "denied", "403 Your API key was reported as leaked. Please use another API key."],
  ["credit", "account", "denied", "402 Payment Required"],
  ["credit", "account", "rate_limited", "429 Insufficient account balance"],
  ["credit", "account", "rate_limited", "429 Your prepayment credits are depleted."],
  ["credit", "account", "rejected", "400 Your credit balance is too low to access the API."],
  ["credit", "account", "auth", "401 Your token quota has expired: insufficient balance"],
  ["quota", "account", "auth", "401 该令牌额度已用尽 [sk-abc***xyz]"],
  ["quota", "account", "rate_limited", '429 {"error":{"code":"insufficient_quota"}}'],
  ["quota", "account", "rate_limited", "429 Your project has exceeded its monthly spending cap."],
  ["model", "model", "denied", "404 The model `deepseek-chat` does not exist"],
  ["model", "model", "denied", '404 {"error":{"message":"model: deepseek-chat"}}'],
  ["model", "model", "rejected", "400 Model Not Exist"],
  ["model", "model", "auth", "401 Model foo is not supported"],
  ["busy", "again", "rate_limited", "429 Rate limit reached"],
  ["busy", "again", "rate_limited", "429 You exceeded your current quota. Please retry in 37s."],
  ["busy", "again", "rate_limited", "429 Too many requests from this IP address"],
  ["busy", "again", "network", '{"error":{"type":"rate_limit_error","message":"Slow down"}}'],
  ["slow", "again", "timeout"],
  ["slow", "again", "network", "408 Request timed out."],
  ["slow", "again", "network", "terminated: Body Timeout Error (UND_ERR_BODY_TIMEOUT)"],
  ["down", "again", "network", "503 Service Unavailable"],
  ["down", "again", "network", '{"error":{"type":"overloaded_error","message":"Overloaded"}}'],
  ["offline", "again", "network"],
  ["offline", "again", "network", "fetch failed: getaddrinfo ENOTFOUND api.deepseek.com"],
  ["offline", "again", "network", "fetch failed: Proxy response (503) !== 200 when Tunneling"],
  ["offline", "again", "network", "fetch failed: connect ECONNREFUSED 127.0.0.1:1"],
  ["offline", "again", "network", "fetch failed: certificate has expired (CERT_HAS_EXPIRED)"],
  ["unknown", "again", "malformed", `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`],
  ["offline", "again", "network", "fetch failed: Proxy response (407) !== 200 when Tunneling"],
  ["tooLong", "model", "rejected", "400 prompt is too long: 1048610 tokens > 200000 maximum"],
  ["tooLong", "model", "rejected", "413 <html><title>413 Request Entity Too Large</title></html>"],
  ["fastMode", "settings", "unsupported", "fast_mode is not supported"],
  ["image", "model", "image_rejected", "400 Unsupported image"],
  ["cutOff", "again", "output_truncated"],
  ["unknown", "again", "malformed", "The response stream ended without a stop event."],
  ["unknown", "again", "network", "terminated: other side closed (UND_ERR_SOCKET)"],
  ["ours", "report", "invalid_input", "messages must not be empty"],
  ["unknown", "again", "something_new"],
  ["unknown", "again", "network", "asyncIterable[Symbol.asyncIterator] is not a function"],
])("%s, %s: %s %s", (kind, fix, errorCode, message) => {
  const help = failureHelp(failed(errorCode, message));
  const { what, todo } = t.kinds[kind];
  expect(help).toMatchObject({ kind, fix, todo, words: null });
  expect(help.what).toBe(what("DeepSeek", "deepseek-chat"));
  expect(help.issue).toBe(kind === "ours" || kind === "unknown");
});

it.each<[code: string, status: number, words: string]>([
  ["denied", 403, "Your organization must be verified to use the model `deepseek-chat`."],
  ["denied", 403, "Your API key does not have permission to use this."],
  ["denied", 403, "Project `p` does not have access to model `m`"],
  ["denied", 403, "Country, region, or territory not supported"],
  ["denied", 404, "The model `m` does not exist or you do not have access to it."],
  ["denied", 404, "No allowed providers are available for the selected model."],
  ["denied", 403, "Your IP address is not allowed to access this resource."],
  ["auth", 401, "Your request was made from an IP address that is not authorized."],
  ["rate_limited", 429, "Request too large for m on tokens per min (TPM): Limit 30000."],
  ["rejected", 400, "The model returned a tool call whose id was not found."],
])("claims no cause, and shows the provider’s sentence: %s %s %s", (code, status, words) => {
  const help = failureHelp(
    failed(code, `${status} ${JSON.stringify({ error: { message: words } })}`),
  );
  expect(help).toMatchObject({ kind: "refused", words, issue: true });
  expect(help.what).toBe(`DeepSeek refused this request (HTTP ${status})`);
});

it("takes no word of a web page that answered instead", () => {
  const page = "<!DOCTYPE html><title>Your token is invalid</title>";
  for (const message of [`403 ${page}`, `401 ${page}`])
    expect(failureHelp(failed("auth", message))).toMatchObject({ kind: "refused", words: null });
});

it("shows only what the provider said, without a key or a password", () => {
  const words = (message?: string) => failureHelp(failed("denied", message)).words;
  for (const nothing of [undefined, "403", "403 status code (no body)", '403 {"a":1}'])
    expect(words(nothing)).toBeNull();
  expect(
    words("403 Forbidden: https://u:hunter2@gw.corp/v1?api_key=AIzaSyA1234567890abcdefg"),
  ).toBe("Forbidden: https://[redacted]@gw.corp/v1?api_key=[redacted]");
  const plain = "The feature `gpt-5.4-mini-2026-03-17` isn’t enabled: see https://a.example/x?y=1.";
  expect(words(`403 ${plain}`)).toBe(plain);
});

it("only has to be retried once another model was chosen", () => {
  for (const request of [failed("denied", "404 no such model"), failed("denied", "403 No")]) {
    expect(failureHelp({ ...request, switchedTo: claude })).toMatchObject({
      what: failureHelp(request).what,
      todo: t.switched("claude-haiku"),
      fix: "again",
      words: null,
    });
    expect(failureHelp({ ...request, switchedTo: model })).toEqual(failureHelp(request));
  }
  const ours = failed("invalid_input");
  expect(failureHelp({ ...ours, switchedTo: claude })).toEqual(failureHelp(ours));
});

it.each<[string, FailedRequest, FailureFix, string]>([
  ["a key", failed("auth"), "model", t.askOwner],
  ["credit", failed("denied", "402"), "model", t.askOwner],
  ["an address", { ...failed("malformed"), model: relay }, "model", t.askOwner],
  ["nothing that is locked", failed("timeout"), "again", t.kinds.slow.todo],
])("offers another way to somebody who may not change %s", (_, request, fix, todo) => {
  const help = failureHelp({ ...request, locked: { models: true } });
  expect(help).toMatchObject({ fix, todo, label: t.fix[fix as "model"], href: null });
  expect(failureHelp({ ...request, locked: { models: false } })).toEqual(failureHelp(request));
});

it("leads an empty account to the provider’s page, or to another model where it has none", () => {
  const empty = failed("denied", "402");
  expect(new URL(failureHelp(empty).href!).protocol).toBe("https:");
  expect(failureHelp({ ...empty, model: relay })).toMatchObject({ fix: "model", href: null });
});

it.each([
  ["denied", "404 <!DOCTYPE html><html><body>Not Found</body></html>"],
  ["denied", '404 {"detail":"Not Found"}'],
  ["malformed", "The response stream ended without a stop event."],
  ["network", "fetch failed: self-signed certificate (DEPTH_ZERO_SELF_SIGNED_CERT)"],
  ["network", "fetch failed: connect ECONNREFUSED 127.0.0.1:1"],
])("leads to the address that somebody typed: %s %s", (errorCode, message) => {
  for (const provider of ["my-relay", "custom"])
    expect(failureHelp({ errorCode, message, model: { ...relay, provider } })).toMatchObject({
      fix: "settings",
      todo: t.checkAddress,
    });
});

it("still reads as a sentence with no provider or model on record", () => {
  const nobody = { errorCode: "auth" };
  const noModel = { errorCode: "denied", message: "404 no such model" };
  expect(failureHelp(nobody).what).toBe("The model provider doesn’t accept this API key");
  expect(failureHelp(noModel).what).toBe("The model provider doesn’t have this model");
  setActiveStrings(zh);
  expect(failureHelp(noModel).what).toBe("模型服务没有这个模型");
  expect(failureHelp({ ...nobody, model }).what).toBe("DeepSeek 不接受这个 API key");
});
