/**
 * What a report must not carry, and what it must still say (src/lib/report/redact.ts).
 *
 * - Given a made-up secret under a name, in a known form, in a URL, in a command or in JSON inside
 *   JSON, or a person's name in a path or an address, `maskPrivate` leaves none of it.
 * - Given an ordinary message (counts, model ids, versions, Session ids, a commit's hash, a path in
 *   the Workspace), it comes out letter for letter.
 * - Given what surrounds a masked value, the name before it and the words after it stay.
 * - Given a quarter of a megabyte on one line, the time grows with the length and not with its square.
 *
 * Every value here is made up. Those that look like a provider's key are put together from pieces,
 * so that no scanner takes this file for a leak.
 */
import { describe, expect, it } from "vitest";
import { maskPrivate, redactSecrets, type MaskOptions } from "../src/lib/report/redact";

const RANDOM = "Qx7Zp2Lm9Vt4Rk8Ws3Ny";
const HOSTS: MaskOptions = { hosts: true };
const PEM = ["-----BEGIN RSA ", "PRIVATE KEY-----"].join("");
const PEM_END = ["-----END RSA ", "PRIVATE KEY-----"].join("");
const JWT = ["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "dozjgNry"];

/** A text, and the part of it that must be gone. */
type Case = [string, string, MaskOptions?];

const BY_NAME: Case[] = [
  ["GET https://api.x.test/v1?api_key=abc123def&x=1", "abc123def"],
  [`https://api.x.test/v1?key=${RANDOM}`, RANDOM],
  ["GET /callback?code=4f0AbCd9xYz&page=2", "4f0AbCd9xYz"],
  ['{"api_key":"abc123def"}', "abc123def"],
  ['{\n  "token" : "abc123def"\n}', "abc123def"],
  ['"token":\n    "abc123def"', "abc123def"],
  ['body: "{\\"password\\":\\"hunter22\\"}"', "hunter22"],
  ['{"error":"{\\"api_key\\":\\"abc123def\\"}"}', "abc123def"],
  ['{\\\\\\"token\\\\\\":\\\\\\"abc123def\\\\\\"}', "abc123def"],
  ["?q=%7B%22api_key%22%3A%22abc123def%22%7D", "abc123def"],
  ['{"Authorization":["Bearer abc12"]}', "abc12"],
  ['"password": "correct horse battery"', "horse battery"],
  ['{"password":"it\\"s hunter22"}', "hunter22"],
  ["spawn failed: OPENAI_API_KEY=abc123def node x", "abc123def"],
  ["DB_PASSWORD=hunter22", "hunter22"],
  ["PGPASSWORD=hunter22 psql", "hunter22"],
  ["env GITHUB_TOKEN: abc123def", "abc123def"],
  ["DB_PASSWORD=p@ss,w0rd!x y", "w0rd"],
  ["AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYz1Ab", "K7MDENG"],
  ["apiKey: abc123def", "abc123def"],
  ['{"accessToken":"abc123def"}', "abc123def"],
  ["password => 'hunter22'", "hunter22"],
  ["password: hunter", "hunter"],
  ["密码：hunter22", "hunter22"],
  ["x-api-key: abc123def", "abc123def"],
  ['"x-api-key: abc123def\\nhost: y"', "abc123def"],
  ["Authorization: Bearer abc123def456", "abc123def456"],
  ["Authorization: Token abc123def456", "abc123def456"],
  ["authorization: bearer abc123def456", "abc123def456"],
  ["sent bearer abc123def456ghi", "abc123def456ghi"],
  ["Cookie: session=abc123def456; theme=dark", "abc123def456"],
  ["curl -H 'Cookie: a=b1234; c=d5678' x", "d5678"],
  ["set-cookie: sid=s%3Aabc123def456", "abc123def456"],
  ["run --api-key abc123def --x", "abc123def"],
  ["mcp --token abc123def", "abc123def"],
  ["mysql --password=hunter22", "hunter22"],
  ['["--api-key","abc123def"]', "abc123def"],
  ["curl -u jane:hunter22 x", "hunter22"],
  ["the token abc123def456 was refused", "abc123def456"],
  ["API key abc-def-123 is invalid", "abc-def-123"],
  ["口令是 hunter22", "hunter22"],
  ["passphrase: correct horse battery", "battery"],
  ["<password>hunter22</password>", "hunter22"],
];

const QUOTED_PARTS = 'username="jane", response="abc123def"';
const COLOUR = String.fromCharCode(27);

const BY_NAME_ELSEWHERE: Case[] = [
  ["token=482913", "482913"],
  ["https://x.test/reset?token=482913", "482913"],
  [`Authorization: Digest ${QUOTED_PARTS}`, "abc123def"],
  [`"Authorization: Digest ${QUOTED_PARTS.replaceAll('"', '\\"')}"`, "abc123def"],
  [`Authorization: Digest username = "jane", response = "abc123def"`, "abc123def"],
  ["Authorization: OAuth a='b', oauth_token='abc123def'", "abc123def"],
  ["Invalid API-key provided: abc123def456", "abc123def456"],
  ["Invalid API key provided: sk-ab12cdef...wxyz", "wxyz"],
  ["The key abc123DEF456 is not valid", "abc123DEF456"],
  ["[ 'x-api-key', 'abc123def' ]", "abc123def"],
  ["[ 'Authorization', 'Bearer abcdefgh' ]", "abcdefgh"],
  ['[["token","abc123def"]]', "abc123def"],
  ['{"name":"API_KEY","value":"abc123def"}', "abc123def"],
  ["- name: DB_PASSWORD\n  value: hunter22", "hunter22"],
  ["&quot;password&quot;:&quot;hunter22&quot;", "hunter22"],
  ["\\u0022password\\u0022:\\u0022hunter22\\u0022", "hunter22"],
  ["password：hunter22", "hunter22"],
  [`${COLOUR}[31mtoken${COLOUR}[0m: ${COLOUR}[1mabc123def${COLOUR}[0m`, "abc123def"],
];

const BY_FORM: Case[] = [
  [`credential ${"AKIA"}ZZ7QQ2LM9VT4RK8W refused`, "ZZ7QQ2LM9VT4RK8W"],
  ["key sk-ab12****wxyz refused", "wxyz"],
  ["key sk-proj-Qx7Zp2Lm9V\nt4Rk8Ws3NyAb refused", "t4Rk8Ws3NyAb"],
  [`token\n${RANDOM}\n${RANDOM}`, RANDOM],
  [`key ${"QxZpLmVtRkWsNy".repeat(3)} bad`, "QxZpLmVtRk"],
  [`${"glpat"}-${RANDOM} denied`, RANDOM],
  [`${"penguin"}_AbCdEf12GhIj34KlMnOp refused`, "GhIj34"],
  [`${"ep"}_AbCdEf12GhIj-34KlMnOp-5678qrSt_uvWx`, "KlMnOp"],
  [JWT.join("."), "eyJzdWIi"],
  [`${PEM}\nMIIEabc\nQQ==\n${PEM_END}`, "MIIEabc"],
  [`${PEM}\\nMIIEabc\\nQQ==\\n${PEM_END}`, "MIIEabc"],
  [`${PEM}\nMIIEabc`, "MIIEabc"],
  [`https://hooks.slack${".com"}/services/T01/B02/abcDEF`, "abcDEF"],
  [`https://api.telegram.org/bot${"123456789"}:AAEabc-def_x/getMe`, "AAEabc"],
  ["the key 9fceb02d0ae598e95dc970b74767f192 is bad", "9fceb02d"],
];

/** Letter for letter: not one character of the value is left, and none of its surroundings is gone. */
const WHOLE: [string, string][] = [
  ["key sk-proj-Qx7Zp2Lm9Vt4Rk8W refused", "key [redacted] refused"],
  [`${"glpat"}-${RANDOM} denied`, "[redacted] denied"],
  [
    "spawn failed: OPENAI_API_KEY=abc123def node x",
    "spawn failed: OPENAI_API_KEY=[redacted] node x",
  ],
  ['{"api_key":"abc123def","n":1}', '{"api_key":"[redacted]","n":1}'],
  ["Authorization: Bearer abc123def456", "Authorization: [redacted]"],
  ["https://jane:hunter22@x.test/", "https://[redacted]@x.test/"],
];

const URLS: Case[] = [
  ["https://jane:hunter22@x.test/", "hunter22"],
  ["redis://:hunter22@cache:6379", "hunter22"],
  ["https://abc123def456@github.test/r.git", "abc123def456"],
  ["https://jane:hun@ter22@x.test/", "ter22"],
  ["postgres://jane:hun/ter22@db/x", "ter22"],
  ["postgres://jane:hun@t/er22@db/x", "er22"],
  ["postgres://jane:hun#ter22@db/x", "ter22"],
  ["postgres://jane:hun?ter22@db/x", "ter22"],
  ["Invalid URL: postgresql://app:pa#ss1@db.example.com:5432/x", "pa#"],
  ["redirect=https%3A%2F%2Fjane%3Ahunter22%40x.test%2F", "hunter22"],
];

const PEOPLE: Case[] = [
  ["at f (/Users/jane/app/x.js:1:2)", "jane"],
  ["at f (file:///home/jane/app/x.js:1:2)", "jane"],
  ["/var/home/jane/x", "jane"],
  ["at C:\\Users\\jane\\app\\x.js:1", "jane"],
  ['"C:\\\\Users\\\\jane\\\\x.js"', "jane"],
  ["file:///C:/Users/jane/x.js", "jane"],
  ["at c:\\users\\jane\\app\\x.js", "jane"],
  ["C:\\Documents and Settings\\jane\\x", "jane"],
  ["/mnt/c/Users/jane/x", "jane"],
  ["\\\\nas\\Users\\jane\\x", "jane"],
  ["ENOENT '/Users/Jane Doe/app'", "Doe"],
  ["ENOENT 'C:\\Users\\Jane Doe\\app'", "Doe"],
  ["ENOENT '/Users/Jane Doe'", "Doe"],
  ["cannot open /Users/Jane Doe", "Doe"],
  ["open /Users/Jane O'Brien/x", "Brien"],
  ["/files?path=%2FUsers%2Fjane%2Fapp", "jane"],
  ["file:///Users/Jane%20Doe/x", "Doe"],
  ["cd ~jane/app", "jane"],
  ["USER=jane npx server", "jane"],
  ['{"USER":"jane"}', "jane"],
  ["-Users-jane-Developer-app", "jane"],
  ["mail jane.doe+x@mail.example.com now", "jane.doe"],
  ["?u=jane.doe%40example.com", "jane.doe"],
  ["mail jäne@exämple.com now", "jäne"],
  ["connect 203.0.113.9:443", "203.0.113.9"],
  ["connect ETIMEDOUT 203.0.113.9.", "203.0.113.9"],
  ["connect 2001:db8::8a2e:370:7334", "370:7334"],
  ["connect [2001:db8::8a2e:370:7334]:22", "370:7334", HOSTS],
  ["ssh: connect to host box.example.net port 22", "box.example.net", HOSTS],
  ["jane@box: Permission denied", "jane", HOSTS],
];

const STAYS = [
  "max tokens: 4096",
  "max_tokens=4096, input_tokens: 128000",
  '{"max_tokens":4096,"total_tokens":131072}',
  "key: value pairs",
  "Unexpected token: }",
  "SyntaxError: Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
  "Unrecognized key: temperature",
  "Unrecognized key(s) in object: 'foo', 'bar'",
  "Error: secret not found",
  "Invalid token: expected string",
  "--token is required",
  "hasToken=false, apiKey: undefined",
  "HTTP 401 code: invalid_api_key",
  "token_type: bearer",
  '{"token":4096}, token: 128',
  "key: ArrowDown",
  "['password', 'username'] are required",
  '{"name":"MODE","value":"fast"}',
  "the primary key created_at_2026 exists",
  "no such key session2_state_x",
  "invalid key gpt4o_mini_2026",
  "token limit_exceeded_2",
  "password hash_v2_argon mismatch",
  "['key', 'value1', 'value2']",
  "GET /home/feed 500",
  "signature: invalid",
  "{ key: 'Enter', code: 'Enter' }",
  "penguin 1.2.3 needs version 10.0.19045.1",
  "Basic authentication is not supported",
  "密码：不正确",
  "fatal: bad object 9fceb02d0ae598e95dc970b74767f19372d61af8",
  "commit 9fceb02d0ae598e95dc970b74767f19372d61af8",
  "https://github.com/a/b/commit/9fceb02d0ae598e95dc970b74767f19372d61af8",
  "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "sha512-dLitG79d+GV1Nb/VYcCDFivJeK1hiukt9QjRNVOsUtTy1rR1YJsmpGGTZ3qJos+uw7WmWF4wUwBd9jxjocFC2w==",
  "session-2026-12-25-07-32-07-1a2b3c4d is not there",
  "model claude-sonnet-4-5-20250929 is overloaded",
  "Qwen3-235B-A22B-Instruct-2507-FP8",
  "deepseek-ai/DeepSeek-R1-Distill-Qwen-32B",
  "react-dom@19.1.0, vite@7.0.0-beta.2",
  "ENOENT: no such file or directory, open 'src/a.ts'",
  "at Object.<anonymous> (/opt/penguin/dist/index-BxY7k2Lq.js:3:7)",
  "at packages/web/src/lib/convertBase64ToUtf8String.ts:12:5",
  "at useReactKeyboardShortcutsForDialog (app.tsx:4:2)",
  "http://localhost:5173/@fs/opt/app/main.tsx",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149.0.0.0 Safari/537.36",
  "connect ECONNREFUSED 127.0.0.1:7890",
  "std::vector<int> at 12:30:45",
  '"<li>key</li>"',
  "sk-learn-contrib is not installed",
];

describe.each([
  ["by its name", BY_NAME],
  ["by its name, written another way", BY_NAME_ELSEWHERE],
  ["by its form", BY_FORM],
  ["in a URL", URLS],
  ["that tells who it was", PEOPLE],
])("a value %s", (_, cases) => {
  it.each(cases)("is gone, %#", (text, gone, options) => {
    expect(maskPrivate(text, options)).not.toContain(gone);
  });
});

it.each(WHOLE)("cuts the whole value and no more, %#", (text, shared) => {
  expect(maskPrivate(text)).toBe(shared);
});

describe("what makes an error readable", () => {
  it.each(STAYS)("stays: %s", (text) => {
    expect(maskPrivate(text)).toBe(text);
  });

  it("stays around a masked value", () => {
    expect(maskPrivate(`Authorization: Digest ${QUOTED_PARTS}\nHTTP 401`)).toBe(
      "Authorization: [redacted]\nHTTP 401",
    );
    expect(maskPrivate(`{"h":"Authorization: Digest response=\\"abc123def\\"","status":401}`)).toBe(
      '{"h":"Authorization: [redacted]","status":401}',
    );
    expect(
      maskPrivate("spawn failed: DB_PASSWORD=hunter22 npx server --api-key abc123def -v"),
    ).toBe("spawn failed: DB_PASSWORD=[redacted] npx server --api-key [redacted] -v");
    expect(maskPrivate("https://jane:pw12@h.test/x?mail=a@b.test")).toBe(
      "https://[redacted]@h.test/x?mail=<email>",
    );
    expect(maskPrivate(`curl -H "Cookie: a=b==" -H "Accept: text/html"`)).toBe(
      `curl -H "Cookie: [redacted]" -H "Accept: text/html"`,
    );
    expect(maskPrivate("cannot copy /Users/jane to src/x.ts")).toBe(
      "cannot copy /Users/<user> to src/x.ts",
    );
    expect(maskPrivate('{"password":"hunter22","model":"gpt-5"}')).toBe(
      '{"password":"[redacted]","model":"gpt-5"}',
    );
  });

  it("stays when the caller keeps it, wherever it stands", () => {
    const id = "req_011CUz3tF8eJ2dQx6Q9pY7LnA8b2c4d";
    expect(redactSecrets(`{"token":"${id}"} ${id}`, [id])).toBe(`{"token":"${id}"} ${id}`);
  });
});

/** The processor's time in ms, the best of a few runs: other programs on the machine don't count. */
function cost(text: string, options: MaskOptions): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const before = process.cpuUsage();
    maskPrivate(text, options);
    const used = process.cpuUsage(before);
    best = Math.min(best, (used.user + used.system) / 1000);
  }
  return best;
}

describe("a quarter of a megabyte on one line", () => {
  // Each made some rule start anew at every character, or read to the end from each start.
  it.each([
    "a",
    "a.",
    "1.",
    "a-",
    "a@",
    "<a>",
    "a:",
    "ab:",
    "=",
    "/",
    "\\",
    "://",
    "http://a:b",
    "/Users/a ",
    "a%3A",
    "token=ab ",
    "--token a ",
    "name=token ",
    "&quot;",
    "the key a1 ",
    "~a",
    "-Users-a",
    'authorization: Digest a="',
    'key="',
    '\\"key\\":\\"a\\",',
    '{"id":12,"name":"x"},',
    "the quick brown fox jumps ",
  ])(
    "of %j takes no longer than its length asks for",
    (piece) => {
      const line = (size: number) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
      for (const options of [{}, HOSTS]) {
        const short = cost(line(31_250), options);
        const long = cost(line(250_000), options);
        // Eight times as long; its square would be 64 times. A few ms are below what can be measured.
        expect(long).toBeLessThan(Math.max(short, 4) * 24);
      }
    },
    120_000,
  );
});
