/**
 * What a failed model request says to the person and what it offers (features/chat/failure-help.ts),
 * from what a provider answers to the sentence and the button.
 *
 * - Given each kind of failure as providers word it (a wrong key, an empty account, a model that
 *   is not there or not allowed, too many requests, no answer, a provider in trouble, no network,
 *   an input too long, no fast mode, an image it cannot read, an answer cut off or broken), then
 *   the sentence names what happened, and the button leads to what solves it.
 * - Given a provider that answers an empty account or a wrong key with another code than usual,
 *   then its words decide.
 * - Given an answer that failed on its way, with no status to say so (a provider overloaded or in
 *   trouble in the middle of it, one that went silent, a stream that broke off or ended empty),
 *   then it is told apart from a connection that never came about, and words nobody knows claim
 *   no cause.
 * - Given another model was chosen since, then what helps is to retry, whatever the cause; given
 *   the same model again, then nothing has changed.
 * - Given a fault of ours, then the button files it, and only then is it the button; a provider's
 *   failure with a known cause offers no issue at all.
 * - Given a provider with a page for its account, then an empty account leads there; given none, to
 *   another model.
 * - Given no provider or model on record, then the sentence still reads as one.
 * - No sentence carries the provider's words or a status code.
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
      failed("denied", "403 Forbidden"),
      "model",
      "This API key isn’t allowed to use deepseek-chat",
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
    ["credit, answered as a rate", failed("rate_limited", "429 insufficient_quota"), "account"],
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
      "a refused connection",
      "fetch failed: connect ECONNREFUSED 127.0.0.1:1",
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

  it("files an issue for a fault of ours, and may for one without a known cause", () => {
    setActiveStrings(en);
    expect(failureHelp(failed("invalid_input", "messages must not be empty"))).toMatchObject({
      what: "PenguinHarness couldn’t send this request",
      fix: "report",
      issue: true,
    });
    expect(failureHelp(failed("something_new"))).toMatchObject({ fix: "again", issue: true });
    expect(failureHelp(failed("rejected", "400 roles must alternate"))).toMatchObject({
      fix: "model",
      issue: true,
    });
  });

  it("leads an empty account to the provider’s page, or to another model where it has none", () => {
    const empty = failed("denied", "402 Payment Required");
    const known = failureHelp(empty);
    expect(new URL(known.href!).protocol).toBe("https:");
    const own = failureHelp({ ...empty, model: { provider: "my-relay", modelId: "m" } });
    expect([own.fix, own.href]).toEqual(["model", null]);
  });

  it("still reads as a sentence with no provider or model on record", () => {
    setActiveStrings(en);
    const nobody = { errorCode: "auth", message: "401" };
    expect(failureHelp(nobody).what).toBe("The model provider doesn’t accept this API key");
    expect(failureHelp({ ...nobody, errorCode: "timeout" }).what).toBe(
      "The model provider took too long to answer",
    );
    expect(
      failureHelp({ ...nobody, model: { provider: "custom", modelId: "qwen-local" } }).what,
    ).toBe("The model provider doesn’t accept this API key");
    const noModel = { errorCode: "denied", message: "404 no such model" };
    expect(failureHelp(noModel).what).toBe("The model provider doesn’t have this model");
    setActiveStrings(zh);
    expect(failureHelp(noModel).what).toBe("模型服务没有这个模型");
    expect(failureHelp({ ...nobody, errorCode: "rate_limited" }).what).toBe(
      "发给模型服务的请求太多了",
    );
    expect(failureHelp({ ...nobody, model }).what).toBe("DeepSeek 不接受这个 API key");
  });
});
