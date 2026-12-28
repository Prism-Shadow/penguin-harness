/**
 * What a failed model request says to the person and what it offers (features/chat/failure-help.ts),
 * from what a provider answers to the sentence and the button.
 *
 * - Given each kind of failure as providers word it (a wrong key, an empty account, a model that
 *   is not there or not allowed, a country it does not serve, a web page on the way, too many requests, no
 *   answer, a provider in trouble, no network, a proxy that wants a password,
 *   an input too long, no fast mode, an image it cannot read, an answer cut off or broken), then
 *   the sentence names what happened, and the button leads to what solves it.
 * - Given a provider that answers an empty account or a wrong key with another code than usual,
 *   then its words decide.
 * - Given an answer that failed on its way, with no status to say so (a provider overloaded or in
 *   trouble in the middle of it, one that went silent, a stream that broke off or ended empty),
 *   then it is told apart from a connection that never came about, and words nobody knows claim
 *   no cause.
 * - Given a 401 that speaks of the account or the model, then the key isn't blamed,
 *   unless the sentence calls the key itself invalid, missing, expired, revoked or disabled.
 * - Given the provider's sentence repeats a key or a password, then the line shows it without.
 * - Given another model was chosen since, then what helps is to retry, whatever the cause; given
 *   the same model again, then nothing has changed.
 * - Given somebody who may not open the settings that would help, a member of the Project or no
 *   admin, then who can is said, and the button is one that this person can use.
 * - Given a provider whose address a person typed, then a failure that a wrong address may be to
 *   blame for leads to where the address is.
 * - Given a failure whose cause nobody can tell for certain, then who refused, the code and the
 *   provider's own sentence are shown instead of a guess: once, and only if the provider said it,
 *   not the SDK that read its answer.
 * - Given a model that the account may not use, then it is not called missing.
 * - Given a refusal for the address it came from, an organization nobody has verified or a request
 *   above the account's own limit, then the code's usual cause is not claimed.
 * - Given a fault of ours, then the button files it, and only then is it the button; a provider's
 *   failure with a known cause offers no issue at all.
 * - Given a provider with a page for its account, then an empty account leads there; given none, to
 *   another model.
 * - Given no provider or model on record, then the sentence still reads as one.
 * - Where the cause is known, no sentence of ours carries the provider's words or a status code.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  failureHelp,
  failureKind,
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

  it.each<[string, FailedRequest, "model" | "again", string]>([
    ["a key", failed("auth", "401"), "model", en.chat.failure.lockedTodo.key],
    ["credit", failed("denied", "402"), "model", en.chat.failure.lockedTodo.account],
    [
      "an address",
      { ...failed("malformed"), model: { provider: "my-relay", modelId: "m" } },
      "model",
      en.chat.failure.lockedTodo.settings,
    ],
    [
      "a page on the way",
      failed("denied", "403 <html>"),
      "again",
      en.chat.failure.lockedTodo.network,
    ],
    [
      "a proxy's password",
      failed("network", "Proxy responded with 407"),
      "again",
      en.chat.failure.lockedTodo.proxy,
    ],
  ])("offers another way to somebody who may not change %s", (_, request, fix, todo) => {
    setActiveStrings(en);
    const open = failureHelp(request);
    const mayChange = { models: false, network: false };
    expect(failureHelp({ ...request, locked: mayChange })).toEqual(open);
    const help = failureHelp({ ...request, locked: { models: true, network: true } });
    expect(help).toMatchObject({ what: open.what, fix, todo, label: en.chat.failure.fix[fix] });
    expect(help.href).toBeNull();
    // Trying again is everybody's.
    const slow = failed("timeout");
    expect(failureHelp({ ...slow, locked: { models: true, network: true } })).toEqual(
      failureHelp(slow),
    );
  });

  it("files an issue for a fault of ours, and may for one without a known cause", () => {
    setActiveStrings(en);
    expect(failureHelp(failed("invalid_input", "messages must not be empty"))).toMatchObject({
      what: "PenguinHarness couldn’t send this request",
      fix: "report",
      issue: true,
    });
    expect(failureHelp(failed("something_new"))).toMatchObject({ fix: "again", issue: true });
    // Neither an address that isn't there nor a refusal for no reason given is a model's or a key's.
    for (const [message, status] of [
      ["403 Forbidden", 403],
      ["404 Not Found", 404],
      ['403 {"error":{"status":"PERMISSION_DENIED","message":"The API is disabled."}}', 403],
    ])
      expect(failureHelp(failed("denied", `${message}`))).toMatchObject({
        what: `DeepSeek refused this request (HTTP ${status})`,
        words: expect.any(String),
        issue: true,
      });
    expect(failureHelp(failed("rejected", "400 roles must alternate"))).toMatchObject({
      fix: "model",
      issue: true,
    });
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

  it.each<[string, string, FailureFix]>([
    [
      '401 {"type":"error","error":{"type":"CreditsError","message":"Insufficient balance. Manage your billing here: https://opencode.ai/workspace/x/billing"}}',
      "The account at DeepSeek is out of credit",
      "account",
    ],
    [
      '401 {"error":{"message":"该令牌额度已用尽 [sk-abc***xyz]","type":"new_api_error"}}',
      "The account at DeepSeek has used up its quota",
      "account",
    ],
    ["401 Model foo is not supported", "DeepSeek has no model called deepseek-chat", "model"],
    ["401 Invalid token", "DeepSeek doesn’t accept this API key", "key"],
    [
      "401 Invalid token. The model gpt-5 was not found for this token",
      "DeepSeek doesn’t accept this API key",
      "key",
    ],
    [
      "401 Missing API key for model gpt-5 not supported here",
      "DeepSeek doesn’t accept this API key",
      "key",
    ],
    [
      "401 Invalid API key. Check your plan and billing details.",
      "DeepSeek doesn’t accept this API key",
      "key",
    ],
    [
      "401 The API key you provided has been revoked. Model gpt-5 not found.",
      "DeepSeek doesn’t accept this API key",
      "key",
    ],
    [
      "401 Token sk-proj-AbCdEfGh1234567890abcdefXYZ is disabled for this group, model gpt-5 not found",
      "DeepSeek doesn’t accept this API key",
      "key",
    ],
    ["401 无效的令牌，模型不存在", "DeepSeek doesn’t accept this API key", "key"],
    ["401 令牌已过期，余额不足", "DeepSeek doesn’t accept this API key", "key"],
    [
      "401 Your token quota has expired: insufficient balance",
      "The account at DeepSeek is out of credit",
      "account",
    ],
    [
      "401 Model gpt-5 not found for this token",
      "DeepSeek has no model called deepseek-chat",
      "model",
    ],
    ["401 This model is not supported by your key", "DeepSeek doesn’t accept this API key", "key"],
  ])("reads what a 401 is about: %s", (message, what, fix) => {
    setActiveStrings(en);
    expect(failureHelp(failed("auth", message))).toMatchObject({ what, fix });
  });

  it.each<[string, "key" | "credit" | "model"]>([
    ["The API key that you provided is invalid. Insufficient balance", "key"],
    ["Your API key is no longer valid. Model gpt-5 not found", "key"],
    ["Your key has been permanently revoked. Model gpt-5 not found", "key"],
    ["No API key provided. Model gpt-5 not found", "key"],
    ["令牌 [sk-abc***xyz] 已过期，余额不足", "key"],
    ["密钥是无效的，模型不存在", "key"],
    ["The quota of your API key has expired. Insufficient balance", "credit"],
    ["Missing token balance: insufficient balance", "credit"],
    ["API key is not expired, but has insufficient balance", "credit"],
    ["Invalid token group vip: model gpt-5 not found", "model"],
    ["无效的令牌分组，模型不存在", "model"],
    ["令牌额度已过期，余额不足", "credit"],
  ])("tells a fault of the key from one of its quota or model: %s", (message, kind) => {
    expect(failureKind(failed("auth", `401 ${JSON.stringify({ error: { message } })}`))).toBe(kind);
  });

  // As the clients of the providers put it, from what each of them makes of the same answer.
  it.each<[string, string, string, string, string | null]>([
    [
      "denied",
      "403 status code (no body)",
      "DeepSeek refused this request (HTTP 403)",
      "model",
      null,
    ],
    [
      "denied",
      '403 API error occurred: {"httpMeta":{"response":{},"request":{}}}',
      "DeepSeek refused this request (HTTP 403)",
      "model",
      null,
    ],
    [
      "network",
      "asyncIterable[Symbol.asyncIterator] is not a function",
      "The request failed",
      "again",
      null,
    ],
    [
      "network",
      "Incomplete JSON segment at the end",
      "The answer from DeepSeek arrived incomplete",
      "again",
      null,
    ],
    [
      "denied",
      "403 Your API key was reported as leaked. Please use another API key.",
      "DeepSeek doesn’t accept this API key",
      "key",
      null,
    ],
    [
      "network",
      '{"type":"error","error":{"type":"some_error","message":"The run was stopped."}}',
      "The request failed",
      "again",
      "The run was stopped.",
    ],
    [
      "denied",
      "403 The API is disabled.: The API is disabled.",
      "DeepSeek refused this request (HTTP 403)",
      "model",
      "The API is disabled.",
    ],
    [
      "denied",
      '{"error":{"code":403,"message":"The API is disabled.","status":"PERMISSION_DENIED"}}',
      "DeepSeek refused this request (HTTP 403)",
      "model",
      "The API is disabled.",
    ],
    [
      "denied",
      "403 Your organization must be verified to stream this model. (org_verification)",
      "DeepSeek refused this request (HTTP 403)",
      "model",
      "Your organization must be verified to stream this model.",
    ],
    [
      "denied",
      "403 Project `p` does not have access to model `deepseek-chat` (model_not_found)",
      "This API key isn’t allowed to use deepseek-chat",
      "model",
      null,
    ],
    [
      "denied",
      "404 The model `deepseek-chat` does not exist or you do not have access to it. (model_not_found)",
      "DeepSeek refused this request (HTTP 404)",
      "model",
      "The model `deepseek-chat` does not exist or you do not have access to it.",
    ],
    [
      "denied",
      "403 Your organization must be verified to use the model `deepseek-chat`. (model_not_found)",
      "DeepSeek refused this request (HTTP 403)",
      "model",
      "Your organization must be verified to use the model `deepseek-chat`.",
    ],
    [
      "auth",
      "401 Your request was made from an IP address that is not authorized.",
      "DeepSeek refused this request (HTTP 401)",
      "model",
      "Your request was made from an IP address that is not authorized.",
    ],
    [
      "denied",
      "403 Your IP address is not allowed to access this resource.",
      "DeepSeek refused this request (HTTP 403)",
      "model",
      "Your IP address is not allowed to access this resource.",
    ],
    [
      "rate_limited",
      "429 Request too large for deepseek-chat on tokens per min (TPM): Limit 30000, Requested 54000.",
      "DeepSeek refused this request (HTTP 429)",
      "model",
      "Request too large for deepseek-chat on tokens per min (TPM): Limit 30000, Requested 54000.",
    ],
    [
      "rate_limited",
      "429 Rate limit reached for deepseek-chat on tokens per min (TPM): Limit 30000, Used 29000, Requested 2000.",
      "Too many requests to DeepSeek right now",
      "again",
      null,
    ],
    [
      "rejected",
      "400 The model returned a tool call whose id was not found.",
      "DeepSeek refused this request (HTTP 400)",
      "model",
      "The model returned a tool call whose id was not found.",
    ],
    [
      "rejected",
      "413 <html><head><title>413 Request Entity Too Large</title></head></html>",
      "This is more than DeepSeek can read at once",
      "model",
      null,
    ],
    [
      "rate_limited",
      "429 Your prepayment credits are depleted.",
      "The account at DeepSeek is out of credit",
      "account",
      null,
    ],
    [
      "rate_limited",
      "429 Your project has exceeded its monthly spending cap.",
      "The account at DeepSeek has used up its quota",
      "account",
      null,
    ],
    [
      "rate_limited",
      "429 Resource has been exhausted (e.g. check quota).",
      "Too many requests to DeepSeek right now",
      "again",
      "Resource has been exhausted (e.g. check quota).",
    ],
    [
      "rate_limited",
      "429 Rate limit reached for requests (rate_limit_exceeded)",
      "Too many requests to DeepSeek right now",
      "again",
      null,
    ],
    [
      "denied",
      "404 This model is only supported in v1/responses and not in v1/chat/completions.",
      "DeepSeek refused this request (HTTP 404)",
      "model",
      "This model is only supported in v1/responses and not in v1/chat/completions.",
    ],
    [
      "denied",
      "404 No allowed providers are available for the selected model.",
      "DeepSeek refused this request (HTTP 404)",
      "model",
      "No allowed providers are available for the selected model.",
    ],
    [
      "denied",
      "403 deepseek-chat is not available in your subscription tier. Upgrade to use it.",
      "DeepSeek refused this request (HTTP 403)",
      "model",
      "deepseek-chat is not available in your subscription tier. Upgrade to use it.",
    ],
    [
      "denied",
      '404 {"type":"error","error":{"type":"not_found_error","message":"model: deepseek-chat"}}',
      "DeepSeek has no model called deepseek-chat",
      "model",
      null,
    ],
    [
      "rate_limited",
      "429 Too many requests from this IP address, please try again later.",
      "Too many requests to DeepSeek right now",
      "again",
      null,
    ],
    [
      "rejected",
      "400 Remove the field (max_tokens)",
      "DeepSeek refused this request (HTTP 400)",
      "model",
      "Remove the field (max_tokens)",
    ],
    ["network", "408 Request timed out.", "DeepSeek took too long to answer", "again", null],
  ])("%s, %s: “%s”", (errorCode, message, what, fix, words) => {
    setActiveStrings(en);
    const help = failureHelp(failed(errorCode, message));
    expect([help.what, help.fix, help.words]).toEqual([what, fix, words]);
  });

  it("leads an empty account to the provider’s page, or to another model where it has none", () => {
    const empty = failed("denied", "402 Payment Required");
    const known = failureHelp(empty);
    expect(new URL(known.href!).protocol).toBe("https:");
    const own = failureHelp({ ...empty, model: { provider: "my-relay", modelId: "m" } });
    expect([own.fix, own.href]).toEqual(["model", null]);
  });

  it.each<[string, string, string, string]>([
    [
      "leads to a web page",
      "denied",
      "404 <!DOCTYPE html><html><body>Not Found</body></html>",
      "A web page answered instead of my-relay",
    ],
    [
      "refuses without a reason",
      "denied",
      '404 {"detail":"Not Found"}',
      "my-relay refused this request (HTTP 404)",
    ],
    [
      "sends no answer that can be read",
      "malformed",
      "The response stream ended without a stop event.",
      "The answer from my-relay arrived incomplete",
    ],
    [
      "signs for itself",
      "network",
      "fetch failed: self-signed certificate (DEPTH_ZERO_SELF_SIGNED_CERT)",
      "The connection to my-relay can’t be trusted",
    ],
    [
      "has nothing running",
      "network",
      "fetch failed: connect ECONNREFUSED 127.0.0.1:1",
      "The connection to my-relay was refused",
    ],
  ])("leads to the address somebody typed where it %s", (_, errorCode, message, what) => {
    setActiveStrings(en);
    const model = { provider: "my-relay", modelId: "m" };
    const help = failureHelp({ errorCode, message, model });
    expect([help.what, help.fix]).toEqual([what, "settings"]);
    expect(help.todo).toContain("address");
    const custom = failureHelp({ errorCode, message, model: { ...model, provider: "custom" } });
    expect([custom.fix, custom.todo]).toEqual(["settings", help.todo]);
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
