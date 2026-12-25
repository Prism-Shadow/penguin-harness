import { describe, expect, it } from "vitest";
import {
  MAX_RAW_TOOL_LINE_CHARS,
  MAX_STORED_TOOL_LINE_CHARS,
  MAX_TOOL_HEADER_CHARS,
  boundLineLength,
  redactSanitizedLine,
  sanitizeAndRedactLine,
  sanitizeAndRedactLines,
  sanitizeAndRedactSingleLine,
} from "../src/screen/tool-redact.js";

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe("tool-redact streaming, short prefixes, and variable names", () => {
  it("masks unclosed quoted assignments and CLI flags to EOL", () => {
    expect(redactSanitizedLine('API_KEY="FakeSecret88')).toBe('API_KEY="[REDACTED]');
    expect(redactSanitizedLine("API_KEY='FakeSecret88")).toBe("API_KEY='[REDACTED]");
    expect(redactSanitizedLine('API_KEY="FakeSecret88 trailing text')).toBe('API_KEY="[REDACTED]');
    expect(redactSanitizedLine('--token "FakeSecret88')).toBe('--token "[REDACTED]');
    expect(redactSanitizedLine("--token 'FakeSecret88")).toBe("--token '[REDACTED]");
    expect(redactSanitizedLine('--token="FakeSecret88')).toBe('--token="[REDACTED]');
    expect(redactSanitizedLine('--token "FakeSecret88 --other value')).toBe('--token "[REDACTED]');
    expect(redactSanitizedLine('{"token":"FakeSecret88')).toBe('{"token":"[REDACTED]');
  });

  it("never leaks any progressive streamed prefix before a quote closes", () => {
    const secret = "xFakeSecret88";
    for (let len = 1; len <= secret.length; len += 1) {
      const prefix = secret.slice(0, len);
      expect(redactSanitizedLine(`API_KEY="${prefix}`)).toBe('API_KEY="[REDACTED]');
      expect(redactSanitizedLine(`--token "${prefix}`)).toBe('--token "[REDACTED]');
      expect(redactSanitizedLine(`TOKEN="${prefix}`)).toBe('TOKEN="[REDACTED]');
      expect(redactSanitizedLine(`DB_PASSWORD="${prefix}`)).toBe('DB_PASSWORD="[REDACTED]');
      expect(redactSanitizedLine(`MY_SECRET="${prefix}`)).toBe('MY_SECRET="[REDACTED]');
      expect(redactSanitizedLine(`{"token":"${prefix}`)).toBe('{"token":"[REDACTED]');
    }
  });

  it("redacts sensitive variable names, JSON fields, and short prefixes", () => {
    expect(redactSanitizedLine("TOKEN=FakeSecret88")).toBe("TOKEN=[REDACTED]");
    expect(redactSanitizedLine('TOKEN="ab"')).toBe('TOKEN="[REDACTED]"');
    expect(redactSanitizedLine("TOKEN=a")).toBe("TOKEN=[REDACTED]");
    expect(redactSanitizedLine("DB_PASSWORD=FakeSecret88")).toBe("DB_PASSWORD=[REDACTED]");
    expect(redactSanitizedLine('DB_PASSWORD="p1"')).toBe('DB_PASSWORD="[REDACTED]"');
    expect(redactSanitizedLine("MY_SECRET=FakeSecret88")).toBe("MY_SECRET=[REDACTED]");
    expect(redactSanitizedLine('MY_SECRET="s"')).toBe('MY_SECRET="[REDACTED]"');
    expect(redactSanitizedLine('CUSTOM_APP_PASSWORD="ab"')).toBe(
      'CUSTOM_APP_PASSWORD="[REDACTED]"',
    );
    expect(redactSanitizedLine('{"token":"FakeSecret88"}')).toBe('{"token":"[REDACTED]"}');
    expect(redactSanitizedLine('{"token":"Fa"}')).toBe('{"token":"[REDACTED]"}');
    expect(redactSanitizedLine('{"token":"x"}')).toBe('{"token":"[REDACTED]"}');
    expect(redactSanitizedLine('{"token":"abc\\"def"}')).toBe('{"token":"[REDACTED]"}');
    expect(redactSanitizedLine('{"token":"FakeSecret88","user":"alice"}')).toBe(
      '{"token":"[REDACTED]","user":"alice"}',
    );
    expect(redactSanitizedLine('{"db_password":"ab","my_secret":"cd"}')).toBe(
      '{"db_password":"[REDACTED]","my_secret":"[REDACTED]"}',
    );
    expect(redactSanitizedLine('{"apiKey":"ab","accessToken":"cd","dbPassword":"ef"}')).toBe(
      '{"apiKey":"[REDACTED]","accessToken":"[REDACTED]","dbPassword":"[REDACTED]"}',
    );
    expect(redactSanitizedLine("cmd --token ab --db-password cd --my-secret ef")).toBe(
      "cmd --token [REDACTED] --db-password [REDACTED] --my-secret [REDACTED]",
    );
    expect(redactSanitizedLine('cmd --token="FakeSecret88" --next ok')).toBe(
      'cmd --token="[REDACTED]" --next ok',
    );
    expect(sanitizeAndRedactLine("Authorization: Bearer abc")).toBe(
      "Authorization: Bearer [REDACTED]",
    );
    expect(sanitizeAndRedactLine("Authorization: Bearer a")).toBe(
      "Authorization: Bearer [REDACTED]",
    );
    expect(sanitizeAndRedactLine('Authorization: Bearer "FakeSecret88"')).toBe(
      'Authorization: Bearer "[REDACTED]"',
    );
    expect(sanitizeAndRedactLine('Authorization: Bearer "FakeSecret88')).toBe(
      'Authorization: Bearer "[REDACTED]',
    );
    expect(sanitizeAndRedactLine('Authorization: Bearer "Fa')).toBe(
      'Authorization: Bearer "[REDACTED]',
    );
    expect(sanitizeAndRedactLine("Authorization: Bearer")).toBe("Authorization: Bearer");
  });

  it("masks secrets clipped by line length bounds when closing quotes are truncated", () => {
    const headerPad = "a".repeat(MAX_TOOL_HEADER_CHARS - 20);
    const clippedHeader = sanitizeAndRedactSingleLine(
      `${headerPad} API_KEY="FakeSecret889900"`,
      MAX_TOOL_HEADER_CHARS,
    );
    expect(clippedHeader).toBe(`${headerPad} API_KEY="[REDACTED]`);
    expect(clippedHeader).not.toContain("Fake");

    const linePad = "b".repeat(MAX_STORED_TOOL_LINE_CHARS - 22);
    const clippedLine = sanitizeAndRedactLine(
      `${linePad} {"token":"FakeSecret889900"}`,
      MAX_STORED_TOOL_LINE_CHARS,
    );
    expect(clippedLine).toBe(`${linePad} {"token":"[REDACTED]`);
    expect(clippedLine).not.toContain("Fake");
  });

  it("preserves placeholder references and idempotent redaction markers", () => {
    const preserved = [
      'API_KEY="$API_KEY"',
      'API_KEY="${API_KEY}"',
      "TOKEN=$MY_TOKEN",
      'MY_SECRET="${{ secrets.MY_SECRET }}"',
      'DB_PASSWORD="$(cat /run/secrets/db)"',
      'API_KEY="<your-api-key>"',
      '{"token":"{{token}}"}',
      'DB_PASSWORD="%DB_PASSWORD%"',
      "API_KEY=process.env.API_KEY",
      "TOKEN=import.meta.env.VITE_TOKEN",
      'DB_PASSWORD=os.environ["DB_PASSWORD"]',
      'TOKEN=os.getenv("TOKEN")',
      'TOKEN=Deno.env.get("TOKEN")',
      'API_KEY=""',
      "API_KEY=''",
      'API_KEY="',
      '{"token":""}',
      '{"token":null}',
      '{"token":true}',
      '{"token":false}',
      '{"token":undefined}',
      "TOKEN=None",
      'API_KEY="******"',
      'TOKEN="xxxx"',
      'TOKEN="••••"',
      'TOKEN="..."',
      'API_KEY="[REDACTED]"',
      "API_KEY=[REDACTED]",
      'API_KEY="[REDACTED]',
      "--token $MY_TOKEN",
      '--token "$MY_TOKEN"',
      "--token <token>",
      "--token [REDACTED]",
    ];

    for (const sample of preserved) {
      expect(redactSanitizedLine(sample)).toBe(sample);
    }
  });

  it("preserves non-secrets, syntax constructs, and prompt labels while still redacting later secrets", () => {
    const nonSecrets = [
      'PUBLIC_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIexample"',
      'CACHE_KEY="users:12345"',
      'PRIMARY_KEY="id"',
      'NON_SECRET="visible-value"',
      'NONSECRET="visible-value"',
      'NOT_SECRET="visible-value"',
      "TOKEN_COUNT=42",
      "MAX_TOKENS=4096",
      '{"token_type":"bearer","token_count":42,"max_tokens":4096,"username":"alice"}',
      '{"token":{"type":"bearer"}}',
      '{"secret":["a","b"]}',
      'if (token === "expected") return true;',
      "tokens.map(token => token.id)",
      "psql --no-password mydb",
      "cmd --token --verbose",
      'console.log("Enter token: ", prompt)',
      'console.log("Enter token: ", "ok")',
      "function doParse(token: Token) {",
      'const token: string = "normal";',
      "interface AuthConfig { token: AuthToken; apiKey: string | null; password: string[]; }",
    ];

    for (const sample of nonSecrets) {
      expect(redactSanitizedLine(sample)).toBe(sample);
    }

    expect(redactSanitizedLine("auth failed (token: FakeSecret88)")).toBe(
      "auth failed (token: [REDACTED])",
    );
    expect(redactSanitizedLine('echo "Enter token: " && TOKEN="FakeSecret88"')).toBe(
      'echo "Enter token: " && TOKEN="[REDACTED]"',
    );
    expect(sanitizeAndRedactLine("'/tmp/penguin_harness_generated_result.json'")).toBe(
      "'/tmp/penguin_harness_generated_result.json'",
    );
    const serverKey = "penguin_AbCd1234EfGh5678IjKl9012MnOp3456QrSt7890UvW";
    expect(sanitizeAndRedactLine(serverKey)).toBe("[REDACTED]");
    expect(sanitizeAndRedactLine(`/tmp/${serverKey}.json`)).toBe("/tmp/[REDACTED].json");
  });

  it("stays linear on large pathological lines with repeated quotes and keywords", () => {
    const line = `${'token: " '.repeat(1200)}${"\\".repeat(2000)} API_KEY="FakeSecret88`;
    const started = performance.now();
    const out = redactSanitizedLine(line);
    const elapsedMs = performance.now() - started;

    expect(out).not.toContain("FakeSecret88");
    expect(elapsedMs).toBeLessThan(200);
  });
});

describe("tool-redact UTF-16 surrogate pair boundary safety", () => {
  it("never splits emoji surrogate pairs in boundLineLength", () => {
    expect(boundLineLength("abc😀def", 5)).toBe("abc…");
    expect(hasLoneSurrogate(boundLineLength("abc😀def", 5))).toBe(false);

    expect(boundLineLength("abc😀def", 6)).toBe("abc😀…");
    expect(hasLoneSurrogate(boundLineLength("abc😀def", 6))).toBe(false);

    expect(boundLineLength("😀abc", 2)).toBe("…");
    expect(boundLineLength("😀abc", 3)).toBe("😀…");
    expect(boundLineLength("😀", 1)).toBe("…");
    expect(boundLineLength("😀", 2)).toBe("😀");
  });

  it("avoids splitting surrogate pairs at 8192, 16384, and 65536 bounds", () => {
    const headerInput = `${"a".repeat(MAX_TOOL_HEADER_CHARS - 2)}😀z`;
    const headerOut = sanitizeAndRedactSingleLine(headerInput);
    expect(headerOut.length).toBeLessThanOrEqual(MAX_TOOL_HEADER_CHARS);
    expect(headerOut).toBe(`${"a".repeat(MAX_TOOL_HEADER_CHARS - 2)}…`);
    expect(hasLoneSurrogate(headerOut)).toBe(false);

    const storedInput = `${"a".repeat(MAX_STORED_TOOL_LINE_CHARS - 2)}😀z`;
    const storedOut = sanitizeAndRedactLine(storedInput);
    expect(storedOut.length).toBeLessThanOrEqual(MAX_STORED_TOOL_LINE_CHARS);
    expect(storedOut).toBe(`${"a".repeat(MAX_STORED_TOOL_LINE_CHARS - 2)}…`);
    expect(hasLoneSurrogate(storedOut)).toBe(false);

    const [storedLinesOut] = sanitizeAndRedactLines([storedInput]);
    expect(storedLinesOut).toBe(`${"a".repeat(MAX_STORED_TOOL_LINE_CHARS - 2)}…`);
    expect(hasLoneSurrogate(storedLinesOut ?? "")).toBe(false);

    const rawBoundaryInput = `${"a".repeat(MAX_RAW_TOOL_LINE_CHARS - 1)}😀`;
    const rawSingleOut = sanitizeAndRedactSingleLine(
      rawBoundaryInput,
      MAX_RAW_TOOL_LINE_CHARS + 16,
    );
    expect(rawSingleOut).toBe("a".repeat(MAX_RAW_TOOL_LINE_CHARS - 1));
    expect(hasLoneSurrogate(rawSingleOut)).toBe(false);

    const rawLineOut = sanitizeAndRedactLine(rawBoundaryInput, MAX_RAW_TOOL_LINE_CHARS + 16);
    expect(rawLineOut).toBe("a".repeat(MAX_RAW_TOOL_LINE_CHARS - 1));
    expect(hasLoneSurrogate(rawLineOut)).toBe(false);

    const rawLinesOut = sanitizeAndRedactLines(
      [`${rawBoundaryInput}\n${rawBoundaryInput}`],
      MAX_RAW_TOOL_LINE_CHARS + 16,
    );
    expect(rawLinesOut).toEqual([
      "a".repeat(MAX_RAW_TOOL_LINE_CHARS - 1),
      "a".repeat(MAX_RAW_TOOL_LINE_CHARS - 1),
    ]);
    for (const part of rawLinesOut) {
      expect(hasLoneSurrogate(part)).toBe(false);
    }
  });
});
