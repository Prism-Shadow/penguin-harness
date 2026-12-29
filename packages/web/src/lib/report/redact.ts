/**
 * Takes what looks like a secret out of a text the person is about to share — a provider's error
 * message, an exception's stack, on its way into a bug report — and puts `[redacted]` in its
 * place; and takes the person's name out of the home directories a stack's paths run through.
 *
 * A provider sometimes echoes what it was sent, and a failed command its own line. So the rules go
 * by shape, not by provider:
 *
 * - **By name** (`readName`): what follows a name such as `DB_PASSWORD=`, `"accessToken":`,
 *   `x-api-key:`, `--api-key`, `?sig=`, also inside JSON that is itself a string, or
 *   percent-encoded. The name stays, its value goes. A cookie's or an `Authorization` header's
 *   value goes whole.
 * - **By form**: a bearer or basic credential, the known key prefixes (masked keys included), a
 *   JWT, a private key's PEM block, a chat webhook's address, a UUID (some providers' keys are
 *   one), and a run of characters that reads as random (`looksRandom`).
 * - **A URL's credentials**, whatever is in the password.
 *
 * Erring on the side of removing: a removed word costs a reader a detail, a kept key costs the
 * person their account. What stays is what makes the error readable: counts (`max tokens: 4096`),
 * plain words (`Unrecognized key: temperature`), model ids, versions, Session ids, and a commit or
 * checksum that is named as one. `keep` names strings that look random but are safe to share and
 * useful to whoever reads the report (the provider's request id).
 *
 * A home directory (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`) keeps its shape and
 * loses its name (`/home/<user>/…`), so a stack still says where a file sits without saying whose
 * machine it was. The name may have spaces.
 *
 * `maskPrivate` is the one step every report's text goes through: all of the above, the values the
 * caller knows are private, the paths it names (`<workspace>`), e-mail addresses (`<email>`) and IP
 * addresses other than loopback (`<ip>`) — and, for a text that names the person's machines (ssh's
 * words, an MCP server's error), host names and `user@host` too.
 *
 * What no shape can tell stays: a short secret, or one made of plain words, with nothing beside it
 * that says so. The person reads the text before it is sent, and the dialog asks them to.
 *
 * A text can be a megabyte on one line. Every pattern here therefore starts at most once per run
 * of characters or has a bound, so the time grows with the length alone.
 */

export const REDACTED = "[redacted]";

/** `text` written anew, front to back, with what is cut out of it replaced. */
class Cut {
  private out = "";
  done = 0;
  constructor(private readonly text: string) {}
  /** Takes out `start` to `end`, which stands after what was taken out before. */
  take(start: number, end: number, by = REDACTED): void {
    this.out += this.text.slice(this.done, start) + by;
    this.done = end;
  }
  written(): string {
    return this.out + this.text.slice(this.done);
  }
}

/* Names ------------------------------------------------------------------------------------- */

/** A value under one of these is a secret, also when it is a plain word. */
const STRONG =
  /^(?:passwords?|passwd|passphrase|passcode|pwd|secrets?|credentials?|creds|apikeys?|authorization|jwt|bearer|cookies?|signature|sig|otp|totp|sessid|phpsessid|jsessionid|\w+(?:password|passwd|passphrase|secret|token|apikey|credentials?|(?:access|secret|private|auth|ssh|signing|encryption|master)key))$/;

/** These name a secret as often as something harmless: the rest of the name and the value decide. */
const WEAK = /^(?:keys?|tokens?|auth|pass|sid)$/;

/** `primaryKey`, `max_tokens`: the word before makes it harmless. */
const HARMLESS_BEFORE =
  /^(?:primary|foreign|sort|partition|public|cache|hot|shortcut|object|unique|idempotency|index|routing|map|row|group|storage|translation|react|composite|duplicate|max|min|total|input|output|prompt|completion|cached|reasoning|thinking|num|used|context|special|stop|eos|bos|pad)$/;

/** `token_count`, `keyPath`, `authMode`: a word about the secret, not the secret. */
const HARMLESS_LAST =
  /^(?:types?|counts?|limits?|url|uri|endpoint|mode|names?|path|files?|dir|length|len|size|usage|status|state|expiry|expires|expire|expiration|at|in|ttl|budget|errors?|provider|methods?|policy|required|missing|valid|invalid|present|exists|enabled|disabled|format|scopes?|alg|algorithm|version|kind|fields?|max|min|total|used|left|remaining|service|parser|class|window|rate|price|cost|details)$/;

type Strength = "strong" | "weak";

/** The words of an identifier, in lower case: `DB_PASSWORD`, `x-api-key`, `accessToken2`. */
function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word !== "");
}

const MAY_NAME = /key|token|secret|pass|pwd|auth|cookie|cred|sig|jwt|bearer|otp|sess?id|sid/i;

/** Whether a value under this name is a secret; null when the name says nothing of the kind. */
function readName(name: string): Strength | null {
  if (!MAY_NAME.test(name)) return null;
  const words = wordsOf(name);
  const last = words.at(-1);
  if (last === undefined || (words.length > 1 && HARMLESS_LAST.test(last))) return null;
  let found: Strength | null = null;
  for (const [i, word] of words.entries()) {
    if (STRONG.test(word)) return "strong";
    if (!WEAK.test(word) || (i > 0 && HARMLESS_BEFORE.test(words[i - 1]!))) continue;
    // `api_key`, `DB_PASS`, `AUTH_TOKEN_2`: with a word beside it, it is a setting's name.
    if (words.length > 1) return "strong";
    found = "weak";
  }
  return found;
}

/* Values ------------------------------------------------------------------------------------ */

const isSpace = (code: number) => code === 32 || code === 160 || (code >= 9 && code <= 13);
const isQuote = (code: number) => code === 34 || code === 39 || code === 96;
/** Letters, digits, `_`, `-`, `.` and `$`: what an identifier, a header or a flag is made of. */
const isNamePart = (code: number) =>
  (code >= 97 && code <= 122) ||
  (code >= 65 && code <= 90) ||
  (code >= 48 && code <= 57) ||
  code === 95 ||
  code === 45 ||
  code === 46 ||
  code === 36;

/** How far a name is read back from its `=`, and how much room may stand after that. */
const NAME_ROOM = 80;
const SPACE_ROOM = 200;

/**
 * What is no value, or says nothing: `null`, a type, a state (`signature: invalid`), a variable's name,
 * a mask, what is redacted.
 */
const NO_VALUE =
  /^(?:(?:true|false|null|undefined|none|nil|nan|string|number|boolean|unknown|any|object|function|invalid|missing|required|expired|incorrect|wrong|revoked|denied|empty|unset|mismatch|failed)$|\[(?:redacted|object$)|<|\$\{|\$[A-Z_]+$|process\.env\b|\uE000|[^\p{L}\p{N}]+$)/iu;

/** `{ key: 'Enter' }`, `key: ArrowDown`: the keyboard's. */
const KEYBOARD = /^(?:[A-Za-z][a-z]{0,11}|(?:[A-Z][a-z]{1,9}){2})$/;

/** The first word of a value, when it is one of plain letters. */
const PLAIN_WORD = /^[A-Za-z][a-z]*(?:_[a-z]+)*(?![\w-])/;

/** The word before `key:` that says a secret is meant; after any other word it is a sentence. */
const MEANS_SECRET =
  /(?:api|access|secret|private|auth|client|account|session|bearer|encryption|signing|master)$/i;

interface Span {
  start: number;
  end: number;
}

interface Named {
  name: string;
  strength: Strength;
  /** A `=` stands before the value. */
  assigned: boolean;
  /** It may be a sentence: `Unrecognized key: temperature`. */
  prose: boolean;
  /** What the line says before the name. */
  before: string;
}

/** The value inside the quote at `at`, which has `slashes` backslashes before it. */
function quotedSpan(text: string, at: number, slashes: number): Span {
  const quote = text[at]!;
  const start = at + 1;
  for (let end = text.indexOf(quote, start); end !== -1; end = text.indexOf(quote, end + 1)) {
    let before = 0;
    while (end - before > start && text[end - before - 1] === "\\") before++;
    // Fewer than the opening one has, or as many, close it; more is a quote inside the value.
    if (slashes === 0 ? before % 2 === 0 : before <= slashes)
      return { start, end: slashes === 0 ? end : end - before };
  }
  const line = text.indexOf("\n", start);
  return { start, end: line === -1 ? text.length : line };
}

const BARE = /(?:[^\s"'`<>&\\]|\\(?![nrt"'`\\]))+/y;
/** A comma or semicolon that ends a value rather than being in it. */
const NEXT_FIELD = /[,;|](?=$|["'{[]|[\w.-]{1,40}[=:])/;
const CLOSING = /[)}\],;.:!?\\]+$/;

/** The value without quotes that starts at `start`. */
function bareSpan(text: string, start: number): Span {
  BARE.lastIndex = start;
  let value = BARE.exec(text)?.[0] ?? "";
  const next = value.search(NEXT_FIELD);
  if (next > 0) value = value.slice(0, next);
  let end = value.length;
  while (end > 0 && CLOSING.test(value[end - 1]!)) end--;
  return { start, end: start + end };
}

/** To the line's end, or to the quote that ends the string it is in; a part's own quotes are in it. */
const TO_LINE_END =
  /(?:(?<=[\s,;:][\w.-]{1,64}\s{0,2})=\s{0,2}(?:\\{0,8}"[^"\r\n]{0,4000}"|'[^'\r\n]{0,4000}')|[^\r\n"'`\\]|\\(?![nr"'`\\]))+/y;
const SCHEME = /(?:Bearer|Basic|Token|ApiKey|Negotiate|NTLM|Key)\s{1,8}/iy;
/** Schemes whose credential is a list of parts. */
const LISTED_SCHEME = /(?:Digest|AWS4-HMAC-SHA256|OAuth|Signature|Hawk)\s/iy;

/** The value of a header that is a secret as a whole, up to its line's or string's end. */
function headerSpan(text: string, start: number, name: string): Span {
  LISTED_SCHEME.lastIndex = start;
  if (/cookie|passphrase/i.test(name) || LISTED_SCHEME.test(text)) {
    TO_LINE_END.lastIndex = start;
    return { start, end: start + (TO_LINE_END.exec(text)?.[0].trimEnd().length ?? 0) };
  }
  SCHEME.lastIndex = start;
  return { start, end: bareSpan(text, start + (SCHEME.exec(text)?.[0].length ?? 0)).end };
}

/** The secret that begins at `from`, after this name; null where there is none. */
function valueAfter(text: string, from: number, named: Named): Span | null {
  const { name, strength, assigned, prose, before } = named;
  let slashes = 0;
  while (slashes < 16 && text[from + slashes] === "\\") slashes++;
  const quoted = isQuote(text.charCodeAt(from + slashes));
  const at = quoted ? from + slashes : from;
  const peek = text.slice(quoted ? at + 1 : at, at + 80);
  if (!quoted && text[at] === "{") return null;
  if (!quoted && text[at] === "[" && !peek.startsWith(REDACTED)) {
    const end = text.slice(at, at + 4000).indexOf("]");
    return strength === "strong" && end > 1 ? { start: at + 1, end: at + end } : null;
  }
  const first = peek.split(/["'`\s,;)}]/, 1)[0]!;
  if (first === "" || NO_VALUE.test(first)) return null;
  const isKey = /^key$/i.test(name) && !/[?&]$/.test(before);
  if (isKey && KEYBOARD.test(first)) return null;
  // A count: `tokens: 4096`, `token: 128`, a list's `key=3`. `token=482913` is a one-time code.
  if (/^\d+(?:[.,]\d+)*(?!\w)/.test(peek)) {
    if (/tokens$/i.test(name)) return null;
    if (strength === "weak" && (isKey || !assigned) && !/^\d{6}/.test(peek)) return null;
  }
  const word = prose ? PLAIN_WORD.exec(peek)?.[0] : undefined;
  if (word !== undefined && word.length <= 24) {
    const sentence = /[A-Za-z]$/.test(before) && !MEANS_SECRET.test(before);
    if (sentence || /^ [A-Za-z]/.test(peek.slice(word.length))) return null;
  }
  const span = quoted
    ? quotedSpan(text, at, slashes)
    : /(?:authorization|cookie\d?|passphrase)$/i.test(name)
      ? headerSpan(text, at, name)
      : bareSpan(text, at);
  return span.end > span.start ? span : null;
}

/** A query's parameters that hold a secret only there: a sign-in's code, a session. */
const QUERY_ONLY = /^(?:code|state|session|ticket|assertion|nonce)$/i;
/** A folder, not a password: the shell's own variable. */
const SHELL_PWD = /^(?:OLD)?PWD$/;
/** Said outright; every other single word may be prose before a colon. */
const NEVER_PROSE = /^(?:passwords?|passwd|passphrase|passcode|pwd|authorization)$/i;

/** The name that ends before the separator at `sep`, when its value may be a secret. */
function nameBefore(text: string, sep: number, floor: number): Named | null {
  let end = sep;
  const room = Math.max(floor, sep - 40);
  while (end > room && isSpace(text.charCodeAt(end - 1))) end--;
  if (text[end - 1] === "]") end--;
  const quoted = isQuote(text.charCodeAt(end - 1));
  if (quoted) {
    end--;
    while (end > room && text[end - 1] === "\\") end--;
  }
  let start = end;
  const far = Math.max(floor, end - NAME_ROOM);
  while (start > far && isNamePart(text.charCodeAt(start - 1))) start--;
  if (start === end) return null;
  const name = text.slice(start, end);
  const isAssigned = text[sep] === "=";
  if (isAssigned && SHELL_PWD.test(name) && /[/\\]/.test(text.slice(sep, sep + 4))) return null;
  let strength = readName(name);
  if (
    strength === null &&
    isAssigned &&
    QUERY_ONLY.test(name) &&
    /[?&]/.test(text[start - 1] ?? "")
  )
    strength = /^=[^&\s"'#]{8,}/.test(text.slice(sep, sep + 80)) ? "strong" : null;
  if (strength === null) return null;
  return {
    name,
    strength,
    assigned: isAssigned,
    prose: !quoted && !isAssigned && wordsOf(name).length === 1 && !NEVER_PROSE.test(name),
    before: text.slice(Math.max(0, start - 24), start).trimEnd(),
  };
}

const FULL_WIDTH_COLON = 0xff1a;

/** `NAME=value`, `name: value`, `"name": "value"`, `name => "value"`, also in escaped JSON. */
function redactNamed(text: string): string {
  const cut = new Cut(text);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code !== 61 && code !== 58 && code !== FULL_WIDTH_COLON) continue;
    // `std::x` assigns nothing; of `==` the last one stands before the value.
    if (text.charCodeAt(i + 1) === code || (code === 58 && text.charCodeAt(i - 1) === 58)) continue;
    let sep = i;
    while (sep > Math.max(cut.done, i - 3) && (text[sep - 1] === "=" || text[sep - 1] === ":"))
      sep--;
    const named = nameBefore(text, sep, cut.done);
    if (named === null) continue;
    let from = i + 1;
    if (code === 61 && text[from] === ">") from++;
    const room = from + SPACE_ROOM;
    while (from < room && isSpace(text.charCodeAt(from))) from++;
    // On the next line only a value in quotes belongs to it: JSON set out over lines.
    if (text.slice(i, from).includes("\n") && !/^\\*["'`]/.test(text.slice(from, from + 8)))
      continue;
    const value = valueAfter(text, from, named);
    if (value === null) continue;
    cut.take(value.start, value.end);
    i = value.end - 1;
  }
  return cut.written();
}

/** `--api-key value`, and the same as two entries of a list of arguments. */
const FLAG = /(?<![\w-])--?([A-Za-z][\w-]{0,63})(?:["'`]?,\s{0,40}|\s{1,40})(?=["'`]?[^\s-])/g;
/** After a flag that is only spoken of: "--token is required". */
const SAYS =
  /^(?:is|was|must|should|can|cannot|requires?|required|needs?|not|or|and|to|for|flag|option|argument|missing|with|has|from|in|instead)\b/;
const USER_FLAG = /(?<![\w-])(-u|--user|--proxy-user)([\s=]{1,4}["']?)([^\s:"']{1,200}:[^\s"']+)/g;

/** `{"name":"API_KEY","value":"…"}`, and the same as two lines of YAML. */
const NAME_AND_VALUE =
  /\b(?:name|key)\\{0,8}["']?\s{0,4}[:=]\s{0,4}\\{0,8}["']?([\w.-]{1,64})\\{0,8}["']?,?\s{0,80}\\{0,8}["']?value\\{0,8}["']?\s{0,4}[:=]\s{0,4}/gi;
/** `[ 'x-api-key', '…' ]`: headers as a list. A list of names has no digits and no spaces. */
const LISTED_HEADER = /["']([A-Za-z][\w-]{1,63})["'],\s{0,40}(?=["'](?:[^"'\s]*\d|[A-Za-z]+ ))/g;

/** Takes out the value that stands right after each hit whose first group names a secret. */
function redactAfter(text: string, pattern: RegExp, skip?: (hit: RegExpExecArray) => boolean) {
  const cut = new Cut(text);
  pattern.lastIndex = 0;
  for (let hit = pattern.exec(text); hit !== null; hit = pattern.exec(text)) {
    const strength = readName(hit[1]!);
    if (strength === null || skip?.(hit) === true) continue;
    const from = hit.index + hit[0].length;
    const named = { name: hit[1]!, strength, assigned: true, prose: false, before: "" };
    const value = valueAfter(text, from, named);
    if (value === null) continue;
    cut.take(value.start, value.end);
    pattern.lastIndex = value.end;
  }
  return cut.written();
}

/** `['key', 'value1']`: columns, not a header. */
const isKeyAlone = (hit: RegExpExecArray) => /^keys?$/i.test(hit[1]!);
const isWeak = (hit: RegExpExecArray) => readName(hit[1]!) === "weak";

function redactFlags(text: string): string {
  return redactAfter(text, FLAG, (hit) => {
    const from = hit.index + hit[0].length;
    // `-key x` with one dash is a word of prose; `-token x` too.
    return (!hit[0].startsWith("--") && isWeak(hit)) || SAYS.test(text.slice(from, from + 16));
  }).replace(USER_FLAG, (whole, flag: string, gap: string, pair: string) =>
    /^\d+:\d+$/.test(pair) || pair.startsWith(REDACTED) ? whole : `${flag}${gap}${REDACTED}`,
  );
}

/** A name and its value inside a percent-encoded query or JSON. */
const ENCODED =
  /(?<![\w.-])([\w.-]{1,64})((?:%(?:25)?2[27])?%(?:25)?3[AD](?:%20|\+)?(?:%(?:25)?2[27])?)((?:[^\s"'&%]|%(?!(?:25)?2[267C]))+)/gi;

/** A quote as HTML or JavaScript writes it: `&quot;`, `\\u0022`. */
const QUOTE_NAME = "(?:&quot;|&#3[49];|\\\\{1,8}u002[27])";
const IN_NAMED_QUOTES = new RegExp(
  `(?<![\\w.-])([\\w.-]{1,64})(${QUOTE_NAME}\\s{0,4}[:=]\\s{0,4}${QUOTE_NAME})((?:(?!${QUOTE_NAME})[^\\r\\n]){1,4000})`,
  "gi",
);

/** `<password>…</password>`. */
const ELEMENT = /<([\w.:-]{1,64})>([^<]{1,4000})(?=<\/)/g;

/** "the token abc123def456 was refused", "Invalid API-key provided: …": said, not assigned. */
const SPOKEN =
  /\b((?:api[ _-]?key|token|password|secret|credential)s?\s{1,3}(?:(?:is|was|of|value|provided|given|supplied|used|sent)(?::\s{0,3}|\s{1,3}))?["'`(]?)([\w*-]{8,}(?:(?:\.{3}|…)\w+)?)/gi;
/** `limit_exceeded_2`: small words, a name in the code. */
const SMALL_WORDS = /^(?:[a-z]+\d{0,2}[a-z]?|\d{1,4})(?:_(?:[a-z]+\d{0,2}[a-z]?|\d{1,4})){1,8}$/;
/** "The key … is not valid". The word is also a table's or a list's, so only what mixes both. */
const SPOKEN_KEY = /(\b[a-z]{1,20} key\s{1,3}["'`(]?)([A-Za-z0-9_]{10,})(?![\w-])/gi;

/** 密码：… The value is one a keyboard's keys can type, so 密码：不正确 stays. */
const CHINESE = /((?:密码|口令|密钥|令牌)[“”"']?\s{0,4}[:：=是为]\s{0,4}[“"']?)([!#-&(-~]{3,})/g;

/* Forms ------------------------------------------------------------------------------------- */

/** The credential after a scheme's name; a plain word there is prose ("Basic authentication"). */
const BEARER = /\b(Bearer|Basic)(\s{1,8})([A-Za-z0-9._~+/=-]{8,})/gi;

const KEY_PREFIXES = new RegExp(
  `(?<![A-Za-z0-9])(?:${[
    "(?:sk|pk|rk)[-_][\\w*-]{8,}(?:(?:\\.{3}|…)\\w+)?",
    "AIza[\\w-]{20,}",
    "ya29\\.[\\w.-]{10,}",
    "(?:AKIA|ASIA|AGPA|AIDA|AROA)[A-Z0-9]{12,}",
    "gh[opusr]_\\w{12,}",
    "github_pat_\\w{12,}",
    "gl[a-z]{2,6}-[\\w-]{12,}",
    "xox[a-z]-[\\w-]{8,}",
    "xapp-[\\w-]{8,}",
    "SG\\.[\\w-]{8,}\\.[\\w-]{8,}",
    "(?:xai|tvly|pplx|nvapi|pypi|r8|key)-[\\w-]{16,}",
    "(?:gsk|hf|ntn|npm|r8|ep|penguin|whsec|shp[a-z]{2}|dop_v1|dckr_pat|lin_api|lsv2_[a-z]{2}|figd|secret|fw|csk)_[\\w-]{12,}",
  ].join("|")})`,
  "g",
);

/** What may be the rest of a key whose line was broken. */
const BROKEN_LINE = /^(\r?\n[ \t]{0,8})([A-Za-z0-9_-]{8,})/;

const JWT = /(?<![\w-])eyJ[\w-]{10,}(?:\.[\w-]*)*/g;
const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY[A-Z ]{0,10}-----/g;
/** Whoever has one of these addresses can write into the chat. */
const WEBHOOK =
  /(hooks\.slack\.com\/[a-z]{1,20}\/|\/api\/webhooks\/|\/open-apis\/bot\/v2\/hook\/|\/bot(?=\d{5,20}:))[\w:/-]{8,}/gi;

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

const RUN = /[A-Za-z0-9_+=-]{16,}/g;
/** Base64 with slashes in it: nothing but its characters, and random, which no path is. */
const SLASHED = /(?<![\w+/=.-])[A-Za-z0-9+/]{32,}={0,2}/g;

/** How often neighbours are of another kind (digit, capital, small), 0 to 1. */
function mixed(part: string): number {
  let changes = 0;
  let was = -1;
  for (let i = 0; i < part.length; i++) {
    const code = part.charCodeAt(i);
    const kind = code <= 57 ? 0 : code <= 90 ? 1 : 2;
    if (was !== -1 && kind !== was) changes++;
    was = kind;
  }
  return changes / part.length;
}

/** A part as a generator writes it. An identifier in camel case changes kind far less often. */
function isRandomPart(part: string): boolean {
  if (part.length < 16) return false;
  // A long part is judged by its beginning: the rest is as random.
  const some = part.slice(0, 200);
  if (/[a-z]/.test(some) && /[A-Z]/.test(some))
    return mixed(some) >= 0.45 && (/\d/.test(some) || part.length >= 24);
  return part.length >= 20 && (some.match(/\d+/g)?.length ?? 0) >= 5 && /[A-Za-z]/.test(some);
}

/** A run that reads as random, or a long one of letters and digits with a part of 16 or more. */
function looksRandom(run: string): boolean {
  const parts = run.split(/[-_=+]/);
  if (parts.some(isRandomPart)) return true;
  return (
    run.length >= 32 &&
    /[A-Za-z]/.test(run) &&
    /\d/.test(run) &&
    parts.some((part) => part.length >= 16)
  );
}

/** Before a hash that is no secret: a commit, a file's or a package's checksum. */
const HASH_NAMED =
  /(?:\b(?:commits?|sha\d*|rev|revision|tree|blob|object|parent|head|checkout|digest|checksum|integrity|hash|merge|ref|base|at|compare|tar\.gz|zip)["']?[\s:=/([-]{1,4}["']?|\.\.|[\w-]#)$/i;
const HEX_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const INTEGRITY = /\bsha\d{3}-[A-Za-z0-9+/=]{0,100}$/;

function isNamedHash(text: string, at: number, run: string): boolean {
  if (/^sha\d{1,3}-/.test(run)) return true;
  const before = text.slice(Math.max(0, at - 110), at);
  return INTEGRITY.test(before) || (HEX_HASH.test(run) && HASH_NAMED.test(before));
}

/** Keys with a known beginning, and the rest of one that goes on in the next line. */
function redactPrefixed(text: string): string {
  const cut = new Cut(text);
  KEY_PREFIXES.lastIndex = 0;
  for (let hit = KEY_PREFIXES.exec(text); hit !== null; hit = KEY_PREFIXES.exec(text)) {
    // `sk-learn-contrib`, `secret_manager_client`: words, not a key.
    if (!/[A-Z\d*]/.test(hit[0])) continue;
    let end = hit.index + hit[0].length;
    // `npm_config__authToken=`: the name of a value that is gone already.
    if (text.startsWith(`=${REDACTED}`, end)) continue;
    const more = BROKEN_LINE.exec(text.slice(end, end + 300));
    if (more !== null && [/\d/, /[A-Z]/, /[a-z]/].every((kind) => kind.test(more[2]!)))
      end += more[0].length;
    cut.take(hit.index, end);
    KEY_PREFIXES.lastIndex = end;
  }
  return cut.written();
}

function redactPrivateKeys(text: string): string {
  const cut = new Cut(text);
  PEM_BEGIN.lastIndex = 0;
  for (let hit = PEM_BEGIN.exec(text); hit !== null; hit = PEM_BEGIN.exec(text)) {
    const end = text.indexOf("-----END", PEM_BEGIN.lastIndex);
    // One that was cut off has no end: what follows it can't be told from the key.
    const close = end === -1 ? -1 : text.indexOf("-----", end + 8);
    cut.take(hit.index, close === -1 ? text.length : close + 5);
    PEM_BEGIN.lastIndex = cut.done;
  }
  return cut.written();
}

/* URLs -------------------------------------------------------------------------------------- */

const URL_REST = /^[^\s"'`<>]+/;
/** A port and what follows it: `localhost:5173/@fs/…` has an `@` and no password. */
const HOST_AND_PORT = /^(?:\[[^\]]*\]|[^:@]*):\d{1,5}$/;
const ENCODED_CREDENTIALS =
  /(%(?:25)?3A(?:%(?:25)?2F){2})(?:[^\s"'&%]|%(?!(?:25)?(?:2F|40)))+(?=%(?:25)?40)/gi;

/** Everything between `://` and the `@` before the host. A password may hold `@`, `/` or `:`. */
function redactUrlCredentials(text: string): string {
  const cut = new Cut(text);
  for (let at = text.indexOf("://"); at !== -1;) {
    const start = at + 3;
    // Cut at the next address before it is read: a long list of them stays quick.
    const next = text.indexOf("://", start);
    const rest = URL_REST.exec(text.slice(start, next === -1 ? undefined : next))?.[0] ?? "";
    const path = rest.search(/[/?#]/);
    const authority = path === -1 ? rest : rest.slice(0, path);
    let end = authority.lastIndexOf("@");
    // A slash, `?` or `#` in the password: the host then follows a later `@`. One in the query
    // (`?mail=a@b.c`) counts only when none stands before it.
    if (path !== -1 && authority.includes(":") && !HOST_AND_PORT.test(authority)) {
      end = rest.split(/[?#]/, 1)[0]!.lastIndexOf("@");
      if (end === -1) end = rest.lastIndexOf("@");
    }
    if (end > 0) cut.take(start, start + end);
    at = next;
  }
  return cut.written().replace(ENCODED_CREDENTIALS, `$1${REDACTED}`);
}

/* Everything that is a secret --------------------------------------------------------------- */

function escaped(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Puts what may stay out of reach of every rule while `mask` runs. */
function keeping(text: string, keep: readonly string[], mask: (text: string) => string): string {
  const kept = [...new Set(keep)].filter((value) => value !== "");
  if (kept.length === 0) return mask(text);
  let held = text;
  kept.forEach((value, i) => {
    const whole = new RegExp(`(?<![A-Za-z0-9])${escaped(value)}(?![A-Za-z0-9])`, "g");
    held = held.replace(whole, `\uE000${i}\uE001`);
  });
  return mask(held).replace(/\uE000(\d+)\uE001/g, (whole, i: string) => kept[Number(i)] ?? whole);
}

/** A terminal's colours: they can stand between a name and its value, and nobody reads them. */
const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]{0,20}m`, "g");

export function redactSecrets(text: string, keep: readonly string[] = []): string {
  return keeping(text.replace(COLOURS, ""), keep, (held) => {
    const paired = redactAfter(redactUrlCredentials(redactPrivateKeys(held)), NAME_AND_VALUE);
    const named = redactFlags(redactAfter(redactNamed(paired), LISTED_HEADER, isKeyAlone))
      .replace(ENCODED, (whole, name: string, sep: string) =>
        readName(name) === null ? whole : `${name}${sep}${REDACTED}`,
      )
      .replace(IN_NAMED_QUOTES, (whole, name: string, sep: string) =>
        readName(name.replace(/^u002[27]/i, "")) === null ? whole : `${name}${sep}${REDACTED}`,
      )
      .replace(ELEMENT, (whole, name: string, value: string) =>
        readName(name) !== "strong" || NO_VALUE.test(value.trim()) ? whole : `<${name}>${REDACTED}`,
      )
      .replace(CHINESE, `$1${REDACTED}`)
      .replace(BEARER, (whole, scheme: string, gap: string, value: string) =>
        /^[A-Za-z][a-z]{0,19}[.,]?$/.test(value) ? whole : `${scheme}${gap}${REDACTED}`,
      )
      .replace(SPOKEN, (whole, said: string, value: string) =>
        /\d/.test(value) &&
        (/[A-Za-z]/.test(value) || /^password/i.test(said)) &&
        (said.includes(":") || !SMALL_WORDS.test(value))
          ? `${said}${REDACTED}`
          : whole,
      )
      .replace(SPOKEN_KEY, (whole, said: string, value: string) =>
        /\d/.test(value) &&
        /[A-Za-z]/.test(value) &&
        !SMALL_WORDS.test(value) &&
        !HARMLESS_BEFORE.test(said.split(" ", 1)[0]!.toLowerCase())
          ? `${said}${REDACTED}`
          : whole,
      )
      .replace(WEBHOOK, `$1${REDACTED}`)
      .replace(JWT, REDACTED);
    return redactPrefixed(named)
      .replace(UUID, REDACTED)
      .replace(RUN, (run, at: number, whole: string) =>
        looksRandom(run) && !isNamedHash(whole, at, run) ? REDACTED : run,
      )
      .replace(SLASHED, (run, at: number, whole: string) => {
        const some = run.slice(0, 200).replace(/[+/=]/g, "");
        if (!/\d/.test(some) || mixed(some) < 0.45) return run;
        return isNamedHash(whole, at, run) ? run : REDACTED;
      });
  });
}

/* Home directories -------------------------------------------------------------------------- */

/** The folder that holds the accounts, with what stands before and after it, also encoded. */
const HOMES =
  /([\\/]|%(?:25)?(?:2F|5C))(Users|home|Documents(?: |%20|\+)and(?: |%20|\+)Settings)([\\/]{1,8}|%(?:25)?(?:2F|5C))/gi;
const ACCOUNT = /[^\\/\s:"'`<>|]+/y;
const ENCODED_ACCOUNT = /(?:(?!%(?:25)?(?:2F|5C|22|27))[^\\/\s:"'`<>|&])+/iy;
/** The rest of a name with spaces or an apostrophe, up to the separator that ends it. */
const ACCOUNT_REST =
  /(?:['’][^\\/\s:"'`<>|]+)?(?: [^\\/\s:"'`<>|*?]+(?:['’][^\\/\s:"'`<>|]+)?){0,4}(?=[\\/])/y;
const QUOTED_REST = /(?: [^\\/\s:"'`<>|*?]+){1,4}(?=["'`])/y;
const CAPITAL_REST = /(?: \p{Lu}[\p{L}\p{M}.-]*){1,3}/uy;
/** Between a path and the next one in a sentence: "copy /Users/jane to src/x". */
const SENTENCE =
  / (?:to|from|and|or|in|at|is|was|not|no|with|as|for|because|into|of|on|by|but|than|does|has|via|using|under|failed|vs)(?= |$)/;
const SHARED_ACCOUNT = /^(?:Shared|Public|Default|linuxbrew|[*$%{].*)$/;

const REQUEST = /\b(?:GET|POST|PUT|PATCH|DELETE|HEAD) $/;
/** `USER=…`, `~…/app`, and a path whose slashes became dashes (`-Users-…-app`). */
const ACCOUNT_ELSEWHERE =
  /\b((?:USER|LOGNAME|USERNAME)(?:=|["']:\s{0,3}["']))[\w.-]{1,64}|(?<![\w~/.-])(~)[A-Za-z_][\w.-]{0,63}(?=\/)|(?<![A-Za-z0-9-])(-(?:Users|home)-)\w{1,64}(?=-)/g;

/** How much of the account's name follows its first word. */
function restOfAccount(text: string, path: number, at: number, first: string): number {
  const patterns = [ACCOUNT_REST];
  if (/["'`][A-Za-z:/\\]{0,12}$/.test(text.slice(Math.max(0, path - 12), path)))
    patterns.push(QUOTED_REST);
  if (/^\p{Lu}/u.test(first)) patterns.push(CAPITAL_REST);
  for (const pattern of patterns) {
    pattern.lastIndex = at;
    const rest = pattern.exec(text)?.[0] ?? "";
    if (rest !== "" && !SENTENCE.test(rest)) return rest.length;
  }
  return 0;
}

export function redactHomePaths(text: string): string {
  const cut = new Cut(text);
  HOMES.lastIndex = 0;
  for (let hit = HOMES.exec(text); hit !== null; hit = HOMES.exec(text)) {
    const [whole, lead, folder, sep] = hit as unknown as [string, string, string, string];
    const start = hit.index + whole.length;
    const drive = text.slice(Math.max(0, hit.index - 8), hit.index);
    // Windows doesn't care for capitals. Elsewhere `/users/42` is an address of some API.
    const windows = /\\|5C/i.test(lead) || /(?:[A-Za-z](?::|%3A)|\/mnt\/[a-z])$/i.test(drive);
    if (!windows && folder !== "Users" && folder !== "home") continue;
    const pattern = sep.startsWith("%") ? ENCODED_ACCOUNT : ACCOUNT;
    pattern.lastIndex = start;
    const account = (pattern.exec(text)?.[0] ?? "").replace(/[)\]},;.]{1,8}$/, "");
    if (account === "" || SHARED_ACCOUNT.test(account)) continue;
    const end = start + account.length;
    // `GET /home/feed`: an address of some API.
    if (REQUEST.test(drive) && !/[/\\]/.test(text[end] ?? "")) continue;
    const rest = pattern === ACCOUNT ? restOfAccount(text, hit.index, end, account) : 0;
    cut.take(start, end + rest, "<user>");
    HOMES.lastIndex = cut.done;
  }
  return cut.written().replace(ACCOUNT_ELSEWHERE, "$1$2$3<user>");
}

/* Everything a report masks ----------------------------------------------------------------- */

/** Where a report's text may name the person's own things, and what to take out of it. */
export interface MaskOptions {
  /** Strings that look random but are safe to share (a provider's request id). */
  keep?: readonly string[];
  /** Paths to replace with `<workspace>` (the Workspace, a browsed folder). */
  privatePaths?: readonly string[];
  /** Values the caller knows are private (a machine's alias), each replaced with `[redacted]`. */
  values?: readonly string[];
  /**
   * The text can name the person's machines — ssh's words, an MCP server's error: host names,
   * short IPv6 addresses and `user@host` are masked as well.
   */
  hosts?: boolean;
}

const MAIL_NAME = /[\p{L}\p{N}._+-]/u;
/** After the `@`: labels, the last one of letters. A version (`pkg@1.2.3-rc.a`) is none. */
const MAIL_DOMAIN =
  /(?!\d+\.\d+\.\d|\d[xX]\.(?:png|jpe?g|webp|svg|gif)\b)(?:[\p{L}\p{N}][\p{L}\p{N}-]{0,62}\.){1,8}(?:xn--[a-z0-9-]{1,59}|\p{L}{2,63})(?![\p{L}\p{N}])/uy;

function maskEmails(text: string): string {
  const at = /@|%(?:25)?40/g;
  const cut = new Cut(text);
  for (let hit = at.exec(text); hit !== null; hit = at.exec(text)) {
    let start = hit.index;
    const far = Math.max(cut.done, start - 64);
    while (start > far && MAIL_NAME.test(text[start - 1]!)) start--;
    if (start === hit.index) continue;
    MAIL_DOMAIN.lastIndex = at.lastIndex;
    const domain = MAIL_DOMAIN.exec(text)?.[0];
    if (domain === undefined) continue;
    cut.take(start, at.lastIndex + domain.length, "<email>");
    at.lastIndex = cut.done;
  }
  return cut.written();
}

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = new RegExp(`(?<![\\w.])${OCTET}(?:\\.${OCTET}){3}(?!\\w|\\.\\d)`, "g");

/** Loopback and "any" say nothing about whose machine it was, and tell a reader a lot. */
const KEPT_IPV4 = /^(?:127\.|0\.0\.0\.0$)/;

const IPV6 =
  /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?)(?![\w:])/gi;

/** `user@host`, as ssh names its destination; a package's `name@1.2.3` is left alone. */
const USER_AT_HOST = /(?<![\w.@-])[\w.-]+@([\w-]+(?:\.[\w-]+)*)/g;
const SEMVER = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

/**
 * A host name: dotted labels ending in one of letters. Inside a path it is a directory or a file,
 * not a host, so one after a single slash is left alone (a URL's, after `//`, is not), and so is
 * a file name, by its extension (`index.js`).
 */
const HOST_NAME =
  /(?<![\w.\\-])(?<![^/]\/)(?<!^\/)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63})(?![\w-])/gim;
const FILE_EXTENSION =
  /^(?:js|mjs|cjs|ts|tsx|jsx|json|md|txt|log|yaml|yml|toml|lock|map|html|css|py|sh|exe|dll|so|dylib|node|pem|pub)$/i;

export function maskPrivate(text: string, options: MaskOptions = {}): string {
  const hosts = options.hosts === true;
  let out = redactSecrets(text, options.keep ?? []);
  for (const path of options.privatePaths ?? []) {
    if (path !== "") out = out.split(path).join("<workspace>");
  }
  out = maskEmails(redactHomePaths(out));
  if (hosts) {
    out = out.replace(USER_AT_HOST, (whole, host: string) =>
      SEMVER.test(host) ? whole : "<user>@<host>",
    );
  }
  out = out
    // Where no machine is spoken of, `a::b` may be code: three groups make an address.
    .replace(IPV6, (ip) => (hosts || ip.split(":").filter(Boolean).length >= 3 ? "<ip>" : ip))
    .replace(IPV4, (ip, at: number, whole: string) => {
      // A browser's version in its user agent: `Chrome/149.0.0.0`.
      const before = whole.slice(Math.max(0, at - 12), at);
      const isVersion =
        /\bversion[ :=]{1,3}$/i.test(before) ||
        (ip.endsWith(".0.0.0") && /[A-Za-z]\/$/.test(before));
      return KEPT_IPV4.test(ip) || isVersion ? ip : "<ip>";
    });
  if (hosts) {
    out = out.replace(HOST_NAME, (host, tld: string) =>
      FILE_EXTENSION.test(tld) || host.toLowerCase() === "localhost" ? host : "<host>",
    );
  }
  // Last, so a known alias inside a host name does not leave the rest of the name behind; longest
  // first, so a value inside another is not masked in part. Too short a value would mask words.
  const values = [...(options.values ?? [])].filter((value) => value.length >= 3);
  values.sort((a, b) => b.length - a.length);
  for (const value of values) {
    out = out.replace(new RegExp(`(?<![\\w-])${escaped(value)}(?![\\w-])`, "g"), REDACTED);
  }
  return out;
}
