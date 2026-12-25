/**
 * What a report must not carry, and what it must still say (src/lib/report/redact.ts).
 *
 * - Given a made-up secret under a name, in a known form, in a URL, in a command or in JSON inside
 *   JSON, or a person's name in a path or an address, `maskPrivate` leaves none of it.
 * - Given an ordinary message (counts, model ids, versions, Session ids, a commit's hash, a path in
 *   the Workspace), it comes out letter for letter.
 * - Given what surrounds a masked value, the name before it and the words after it stay.
 * - Given half a megabyte on one line, the time grows with the length and not with its square.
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

/** What it is; the text; the part that must be gone. */
type Case = [string, string, string, MaskOptions?];

const BY_NAME: Case[] = [
  ["a query's api_key", "GET https://api.x.test/v1?api_key=abc123def&x=1", "abc123def"],
  ["a query's key", `https://api.x.test/v1?key=${RANDOM}`, RANDOM],
  ["a sign-in's code", "GET /callback?code=4f0AbCd9xYz&page=2", "4f0AbCd9xYz"],
  ["JSON", '{"api_key":"abc123def"}', "abc123def"],
  ["JSON with spaces", '{\n  "token" : "abc123def"\n}', "abc123def"],
  ["JSON, the value on its own line", '"token":\n    "abc123def"', "abc123def"],
  ["JSON as a string", 'body: "{\\"password\\":\\"hunter22\\"}"', "hunter22"],
  ["JSON in JSON", '{"error":"{\\"api_key\\":\\"abc123def\\"}"}', "abc123def"],
  ["JSON in JSON in JSON", '{\\\\\\"token\\\\\\":\\\\\\"abc123def\\\\\\"}', "abc123def"],
  ["JSON, percent-encoded", "?q=%7B%22api_key%22%3A%22abc123def%22%7D", "abc123def"],
  ["a list of values", '{"Authorization":["Bearer abc12"]}', "abc12"],
  ["a value of several words", '"password": "correct horse battery"', "horse battery"],
  ["a value with a quote in it", '{"password":"it\\"s hunter22"}', "hunter22"],
  ["OPENAI_API_KEY", "spawn failed: OPENAI_API_KEY=abc123def node x", "abc123def"],
  ["DB_PASSWORD", "DB_PASSWORD=hunter22", "hunter22"],
  ["PGPASSWORD", "PGPASSWORD=hunter22 psql", "hunter22"],
  ["GITHUB_TOKEN with a colon", "env GITHUB_TOKEN: abc123def", "abc123def"],
  ["a value with commas and @", "DB_PASSWORD=p@ss,w0rd!x y", "w0rd"],
  ["an AWS secret", "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYz1Ab", "K7MDENG"],
  ["apiKey", "apiKey: abc123def", "abc123def"],
  ["accessToken", '{"accessToken":"abc123def"}', "abc123def"],
  ["password =>", "password => 'hunter22'", "hunter22"],
  ["a password that is a word", "password: hunter", "hunter"],
  ["a Chinese name", "密码：hunter22", "hunter22"],
  ["the x-api-key header", "x-api-key: abc123def", "abc123def"],
  ["a header in an escaped text", '"x-api-key: abc123def\\nhost: y"', "abc123def"],
  ["Authorization", "Authorization: Bearer abc123def456", "abc123def456"],
  ["Authorization: Token", "Authorization: Token abc123def456", "abc123def456"],
  ["authorization: bearer", "authorization: bearer abc123def456", "abc123def456"],
  ["bearer alone", "sent bearer abc123def456ghi", "abc123def456ghi"],
  ["Cookie", "Cookie: session=abc123def456; theme=dark", "abc123def456"],
  ["the last of several cookies", "curl -H 'Cookie: a=b1234; c=d5678' x", "d5678"],
  ["Set-Cookie", "set-cookie: sid=s%3Aabc123def456", "abc123def456"],
  ["--api-key", "run --api-key abc123def --x", "abc123def"],
  ["--token at the end", "mcp --token abc123def", "abc123def"],
  ["--password=", "mysql --password=hunter22", "hunter22"],
  ["a flag in a list", '["--api-key","abc123def"]', "abc123def"],
  ["-u user:password", "curl -u jane:hunter22 x", "hunter22"],
  ["said in a sentence", "the token abc123def456 was refused", "abc123def456"],
  ["said, with dashes", "API key abc-def-123 is invalid", "abc-def-123"],
  ["said in Chinese", "口令是 hunter22", "hunter22"],
  ["a passphrase without quotes", "passphrase: correct horse battery", "battery"],
  ["XML", "<password>hunter22</password>", "hunter22"],
];

const BY_FORM: Case[] = [
  ["an AWS key id", `credential ${"AKIA"}ZZ7QQ2LM9VT4RK8W refused`, "ZZ7QQ2LM9VT4RK8W"],
  ["a masked key", "key sk-ab12****wxyz refused", "wxyz"],
  ["a key over two lines", "key sk-proj-Qx7Zp2Lm9V\nt4Rk8Ws3NyAb refused", "t4Rk8Ws3NyAb"],
  ["random lines", `token\n${RANDOM}\n${RANDOM}`, RANDOM],
  ["letters alone", `key ${"QxZpLmVtRkWsNy".repeat(3)} bad`, "QxZpLmVtRk"],
  ["GitLab", `${"glpat"}-${RANDOM} denied`, RANDOM],
  ["our own key", `${"penguin"}_AbCdEf12GhIj34KlMnOp refused`, "GhIj34"],
  ["a key with a dash in it", `${"ep"}_AbCdEf12GhIj-34KlMnOp-5678qrSt_uvWx`, "KlMnOp"],
  ["a JWT", JWT.join("."), "eyJzdWIi"],
  ["a private key", `${PEM}\nMIIEabc\nQQ==\n${PEM_END}`, "MIIEabc"],
  ["a private key on one line", `${PEM}\\nMIIEabc\\nQQ==\\n${PEM_END}`, "MIIEabc"],
  ["a private key cut off", `${PEM}\nMIIEabc`, "MIIEabc"],
  ["a chat's webhook", `https://hooks.slack${".com"}/services/T01/B02/abcDEF`, "abcDEF"],
  ["a bot's address", `https://api.telegram.org/bot${"123456789"}:AAEabc-def_x/getMe`, "AAEabc"],
  ["32 hexadecimal digits", "the key 9fceb02d0ae598e95dc970b74767f192 is bad", "9fceb02d"],
];

const URLS: Case[] = [
  ["user and password", "https://jane:hunter22@x.test/", "hunter22"],
  ["a password alone", "redis://:hunter22@cache:6379", "hunter22"],
  ["a token alone", "https://abc123def456@github.test/r.git", "abc123def456"],
  ["a password with an @", "https://jane:hun@ter22@x.test/", "ter22"],
  ["a password with a slash", "postgres://jane:hun/ter22@db/x", "ter22"],
  ["percent-encoded", "redirect=https%3A%2F%2Fjane%3Ahunter22%40x.test%2F", "hunter22"],
];

const PEOPLE: Case[] = [
  ["macOS", "at f (/Users/jane/app/x.js:1:2)", "jane"],
  ["Linux", "at f (file:///home/jane/app/x.js:1:2)", "jane"],
  ["a home under /var", "/var/home/jane/x", "jane"],
  ["Windows", "at C:\\Users\\jane\\app\\x.js:1", "jane"],
  ["Windows in JSON", '"C:\\\\Users\\\\jane\\\\x.js"', "jane"],
  ["Windows with slashes", "file:///C:/Users/jane/x.js", "jane"],
  ["Windows in small letters", "at c:\\users\\jane\\app\\x.js", "jane"],
  ["Windows of old", "C:\\Documents and Settings\\jane\\x", "jane"],
  ["Windows from Linux", "/mnt/c/Users/jane/x", "jane"],
  ["a share", "\\\\nas\\Users\\jane\\x", "jane"],
  ["two words", "ENOENT '/Users/Jane Doe/app'", "Doe"],
  ["two words on Windows", "ENOENT 'C:\\Users\\Jane Doe\\app'", "Doe"],
  ["two words at the end", "ENOENT '/Users/Jane Doe'", "Doe"],
  ["two words without quotes", "cannot open /Users/Jane Doe", "Doe"],
  ["an apostrophe", "open /Users/Jane O'Brien/x", "Brien"],
  ["a path in a query", "/files?path=%2FUsers%2Fjane%2Fapp", "jane"],
  ["two words, encoded", "file:///Users/Jane%20Doe/x", "Doe"],
  ["an e-mail address", "mail jane.doe+x@mail.example.com now", "jane.doe"],
  ["an encoded one", "?u=jane.doe%40example.com", "jane.doe"],
  ["one with other letters", "mail jäne@exämple.com now", "jäne"],
  ["an address", "connect 203.0.113.9:443", "203.0.113.9"],
  ["an address before a full stop", "connect ETIMEDOUT 203.0.113.9.", "203.0.113.9"],
  ["IPv6", "connect 2001:db8::8a2e:370:7334", "370:7334"],
  ["IPv6 of a machine", "connect [2001:db8::8a2e:370:7334]:22", "370:7334", HOSTS],
  ["a machine's name", "ssh: connect to host box.example.net port 22", "box.example.net", HOSTS],
  ["who signs in to a machine", "jane@box: Permission denied", "jane", HOSTS],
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
  ["by its form", BY_FORM],
  ["in a URL", URLS],
  ["that tells who it was", PEOPLE],
])("a value %s", (_, cases) => {
  it.each(cases)("is gone: %s", (_name, text, gone, options) => {
    expect(maskPrivate(text, options)).not.toContain(gone);
  });
});

describe("what makes an error readable", () => {
  it.each(STAYS)("stays: %s", (text) => {
    expect(maskPrivate(text)).toBe(text);
  });

  it("stays around a masked value", () => {
    expect(
      maskPrivate("spawn failed: DB_PASSWORD=hunter22 npx server --api-key abc123def -v"),
    ).toBe("spawn failed: DB_PASSWORD=[redacted] npx server --api-key [redacted] -v");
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

describe("half a megabyte on one line", () => {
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
    'key="',
    '\\"key\\":\\"a\\",',
    '{"id":12,"name":"x"},',
    "the quick brown fox jumps ",
  ])(
    "of %j takes no longer than its length asks for",
    (piece) => {
      const line = (size: number) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
      for (const options of [{}, HOSTS]) {
        const short = cost(line(62_500), options);
        const long = cost(line(500_000), options);
        // Eight times as long; its square would be 64 times. A few ms are below what can be measured.
        expect(long).toBeLessThan(Math.max(short, 4) * 24);
      }
    },
    60_000,
  );
});
