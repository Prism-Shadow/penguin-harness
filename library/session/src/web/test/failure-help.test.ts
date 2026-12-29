/**
 * What a failed model request says to the person and what it offers (features/chat/failure-help.ts),
 * from what a provider answers to the sentence and the button.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  failureHelp,
  type FailedRequest,
  type FailureFix,
} from "@prismshadow/penguin-library-session/web/chat/failure-help";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";

const model = { provider: "deepseek", modelId: "deepseek-chat" };
const failed = (errorCode: string | undefined, message?: string): FailedRequest => ({
  errorCode,
  message,
  model,
});

afterEach(() => setActiveStrings(zh));

describe("a failed request", () => {
  it.each<[string, FailedRequest, FailureFix, string]>([
    [
      "a wrong key",
      failed("auth", "401 Authentication Fails, Your api key: ****ong is invalid"),
      "key",
      "DeepSeek doesn’t accept this API key",
    ],
    [
      "an account without credit",
      failed("denied", "402 Insufficient Balance"),
      "account",
      "The account at DeepSeek is out of credit",
    ],
    [
      "a model that is not there",
      failed("denied", "404 The model `deepseek-chat` does not exist"),
      "model",
      "DeepSeek has no model called deepseek-chat",
    ],
    [
      "a model the key may not use",
      failed("denied", "403 Your API key does not have permission to use the specified resource."),
      "model",
      "This API key isn’t allowed to use deepseek-chat",
    ],
    [
      "a country it does not serve",
      failed("denied", "403 Country, region, or territory not supported"),
      "model",
      "DeepSeek doesn’t accept requests from here",
    ],
    [
      "a guard's page on the way, whatever it speaks of",
      failed("denied", "403 <html><h1>Access Denied</h1>You don't have permission to access this"),
      "network",
      "A web page answered instead of DeepSeek",
    ],
    [
      "a sign-in page on the way",
      failed("malformed", `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`),
      "network",
      "A web page answered instead of DeepSeek",
    ],
    [
      "a quota used up, which may be no credit or a limit of one's own",
      failed(
        "rate_limited",
        '429 {"error":{"code":"insufficient_quota","message":"You exceeded your current quota, please check your plan and billing details."}}',
      ),
      "account",
      "The account at DeepSeek has used up its quota",
    ],
    [
      "a limit that Google words like an empty account",
      failed(
        "rate_limited",
        "429 You exceeded your current quota, please check your plan and billing details. (Retry-After: 37 s)",
      ),
      "again",
      "Too many requests to DeepSeek right now",
    ],
    [
      "a proxy that wants a password",
      failed("network", "fetch failed: Proxy response (407) !== 200 when HTTP Tunneling"),
      "network",
      "The proxy on the way to DeepSeek asks for a password",
    ],
    [
      "too many requests",
      failed("rate_limited", "429 Rate limit reached"),
      "again",
      "Too many requests to DeepSeek right now",
    ],
    ["no answer in time", failed("timeout"), "again", "DeepSeek took too long to answer"],
    [
      "a provider in trouble",
      failed("network", "503 Service Unavailable"),
      "again",
      "DeepSeek is having a problem",
    ],
    ["no network", failed("network", "fetch failed"), "again", "Can’t connect to DeepSeek"],
    [
      "an input too long",
      failed("rejected", "400 prompt is too long: 1048610 tokens > 200000 maximum"),
      "model",
      "This is more than deepseek-chat can read at once",
    ],
    [
      "no fast mode",
      failed("unsupported", "fast_mode is not supported"),
      "settings",
      "deepseek-chat has no fast mode",
    ],
    [
      "an image it cannot read",
      failed("image_rejected", "400 Unsupported image"),
      "model",
      "deepseek-chat couldn’t read an image you sent",
    ],
    [
      "an answer cut off",
      failed("output_truncated"),
      "again",
      "The answer was too long and got cut off",
    ],
    [
      "an answer that broke off",
      failed("malformed", "The response stream ended without a stop event."),
      "again",
      "The answer from DeepSeek arrived incomplete",
    ],
  ])("%s says what happened and leads to what solves it", (_, request, fix, what) => {
    setActiveStrings(en);
    const help = failureHelp(request);
    expect([help.what, help.fix, help.issue]).toEqual([what, fix, false]);
    expect(`${help.what} ${help.todo}`).not.toMatch(/HTTP|\b[45]\d\d\b/);
    setActiveStrings(zh);
    const inZh = failureHelp(request);
    expect(inZh.fix).toBe(fix);
    expect(`${inZh.what}${inZh.todo}${inZh.label}`).toMatch(/[\u4e00-\u9fff]/);
  });

  it.each<[string, FailedRequest, FailureFix]>([
    [
      "credit, answered as a rate",
      failed("rate_limited", "429 Insufficient account balance"),
      "account",
    ],
    [
      "credit, answered as a bad request",
      failed("rejected", "400 Your credit balance is too low to access the API."),
      "account",
    ],
    ["a wrong key, answered as a bad request", failed("rejected", "400 API key not valid"), "key"],
    [
      "a model unknown, answered as a bad request",
      failed("rejected", "400 Model Not Exist"),
      "model",
    ],
    [
      "a model unknown, named and no more",
      failed("denied", '404 {"error":{"type":"not_found_error","message":"model: deepseek-chat"}}'),
      "model",
    ],
    ["a body too large", failed("rejected", "413 Request Entity Too Large"), "model"],
  ])("%s, goes by the provider’s words", (_, request, fix) => {
    expect(failureHelp(request).fix).toBe(fix);
  });

  it.each<[string, string, string]>([
    [
      "overloaded in the middle of an answer",
      '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
      "DeepSeek is having a problem",
    ],
    [
      "a rate limit in the middle of an answer",
      '{"type":"error","error":{"type":"rate_limit_error","message":"Slow down"}}',
      "Too many requests to DeepSeek right now",
    ],
    [
      "an answer that broke off",
      "terminated: other side closed (UND_ERR_SOCKET)",
      "The answer from DeepSeek arrived incomplete",
    ],
    [
      "a stream that ended empty",
      "stream ended without usage_metadata",
      "The answer from DeepSeek arrived incomplete",
    ],
    [
      "minutes of silence",
      "terminated: Body Timeout Error (UND_ERR_BODY_TIMEOUT)",
      "DeepSeek took too long to answer",
    ],
    [
      "a name that does not resolve",
      "Connection error.: fetch failed: getaddrinfo ENOTFOUND api.deepseek.com",
      "Can’t connect to DeepSeek",
    ],
    [
      "nothing running at the address",
      "fetch failed: connect ECONNREFUSED 127.0.0.1:1",
      "The connection to DeepSeek was refused",
    ],
    [
      "a certificate that ran out",
      "fetch failed: certificate has expired (CERT_HAS_EXPIRED)",
      "The connection to DeepSeek can’t be trusted",
    ],
    [
      "a certificate of its own making",
      "fetch failed: self-signed certificate (DEPTH_ZERO_SELF_SIGNED_CERT)",
      "The connection to DeepSeek can’t be trusted",
    ],
    [
      "a proxy in trouble",
      "fetch failed: Proxy response (503) !== 200 when HTTP Tunneling",
      "Can’t connect to DeepSeek",
    ],
    ["words nobody knows", "Something went sideways", "The request failed"],
  ])("%s, with no status, is told by its words", (_, message, what) => {
    setActiveStrings(en);
    const help = failureHelp(failed("network", message));
    expect([help.what, help.fix]).toEqual([what, "again"]);
  });

  it("only has to be retried once another model was chosen", () => {
    setActiveStrings(en);
    const gone = failed("denied", "404 The model `deepseek-chat` does not exist");
    const switchedTo = { provider: "anthropic", modelId: "claude-haiku" };
    for (const request of [gone, failed("auth", "401"), failed("denied", "402")])
      expect(failureHelp({ ...request, switchedTo })).toMatchObject({
        what: failureHelp(request).what,
        todo: "claude-haiku is chosen now. Retry to go on.",
        fix: "again",
        label: "Retry",
        href: null,
      });
    expect(failureHelp({ ...gone, switchedTo: model })).toEqual(failureHelp(gone));
    const ours = failed("invalid_input", "messages must not be empty");
    expect(failureHelp({ ...ours, switchedTo })).toEqual(failureHelp(ours));
  });

  it("shows the provider’s sentence where nobody can say what happened, and only there", () => {
    const refusal = '403 {"error":{"type":"forbidden","message":"Request not allowed"}}';
    expect(failureHelp(failed("denied", refusal)).words).toBe("Request not allowed");
    expect(failureHelp(failed("network", "Something went sideways")).words).toBeNull();
    for (const message of [undefined, "403", "403 <html><body>No</body></html>", '403 {"a":1}'])
      expect(failureHelp(failed("denied", message)).words).toBeNull();
    expect(failureHelp(failed("auth", "401 Invalid key")).words).toBeNull();
    const switchedTo = { provider: "anthropic", modelId: "claude-haiku" };
    expect(failureHelp({ ...failed("denied", refusal), switchedTo }).words).toBeNull();
  });

  it("takes keys and passwords out of the provider’s sentence, and nothing else", () => {
    const words = (message: string) =>
      failureHelp(failed("denied", `403 ${JSON.stringify({ error: { message } })}`)).words;
    expect(words("Token sk-proj-AbCdEfGh1234567890abcdefXYZ is disabled for this group")).toBe(
      "Token [redacted] is disabled for this group",
    );
    const address = words(
      "Forbidden: https://user:hunter2@gw.corp/v1?api_key=AIzaSyA1234567890abcdefghijklmnop",
    );
    expect(address).toBe("Forbidden: https://[redacted]@gw.corp/v1?api_key=[redacted]");
    const plain = "The model `gpt-5.4-mini-2026-03-17` isn’t enabled: see https://a.example/x?y=1.";
    expect(words(plain)).toBe(plain);
  });
});
