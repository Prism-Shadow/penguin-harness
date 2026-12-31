/**
 * Takes what looks like a secret out of a text a person is about to share — a provider's own
 * message, an exception's stack, on its way into a bug report — and puts `[redacted]` in its
 * place; and takes the person's name out of the home directories a stack's paths run through.
 *
 * A provider sometimes echoes what it was sent, and a failed command its own line. So the rules go
 * by shape, not by provider:
 *
 * - **By name** (`readName`): the value after `DB_PASSWORD=`, `"accessToken":`, `--api-key`, also in
 *   JSON inside a string and in a percent-encoded query.
 * - **By form**: a bearer credential, the known key prefixes (masked keys included), a JWT, a private
 *   key's PEM block, a chat webhook's address, a UUID (some providers' keys are one), a URL's user
 *   and password, and a run of characters that reads as random (`looksRandom`).
 *
 * Erring on the side of removing: a removed word costs a reader a detail, a kept key costs the
 * person their account. What makes the error readable stays: counts, plain words, model ids,
 * versions, Session ids, and a commit or checksum that is named as one. `keep` names strings that
 * look random but are safe to share and useful to whoever reads the report (the provider's request
 * id). A short secret with nothing beside it that says so stays too: the person reads the text
 * before it is sent, and the dialog asks them to.
 *
 * A home directory (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`) keeps its shape and
 * loses its name (`/home/<user>/…`), so a stack still says where a file sits without saying whose
 * machine it was.
 *
 * `maskPrivate` is the one step every report's text goes through: all of the above, the values the
 * caller knows are private, the paths it names (`<workspace>`), e-mail addresses (`<email>`) and IP
 * addresses other than loopback (`<ip>`) — and, for a text that names the person's machines (ssh's
 * words, an MCP server's error), host names and `user@host` too.
 *
 * A text can be a megabyte on one line: every pattern here starts once per run of characters or
 * has a bound, so that the time grows with the length alone.
 */

export const REDACTED = "[redacted]";

/* What a name says ---------------------------------------------------------------------------- */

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

/** The words of an identifier, in lower case: `DB_PASSWORD`, `x-api-key`, `accessToken2`. */
const wordsOf = (name: string): string[] =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word !== "");

/** Whether a value under this name is a secret; null when the name says nothing of the kind. */
function readName(name: string): "strong" | "weak" | null {
  const words = wordsOf(name);
  if (words.length > 1 && HARMLESS_LAST.test(words.at(-1)!)) return null;
  if (words.some((word) => STRONG.test(word))) return "strong";
  const weak = words.some(
    (word, i) => WEAK.test(word) && !HARMLESS_BEFORE.test(words[i - 1] ?? ""),
  );
  if (!weak) return null;
  // `api_key`, `DB_PASS`: with a word beside it, it is a setting's name.
  return words.length > 1 ? "strong" : "weak";
}

/* The value after a name ---------------------------------------------------------------------- */

/** A quote, plain or escaped, or as HTML, JavaScript or a URL writes it. */
const QUOTE = "(?:\\\\{0,8}[\"'`]|&quot;|&#3[49];|\\\\{1,8}u002[27]|%(?:25)?2[27])";
/** `NAME=value`, `name: value`, `"name": "value"`, `name => "value"`. A shell's `PWD=/x` is a folder. */
const ASSIGNED = new RegExp(
  `(?<![\\w.$-])(?!(?:OLD)?PWD=(?:[A-Z]:)?[/\\\\])([\\w.$-]{1,64})` +
    `(${QUOTE}?)\\]?\\s{0,40}(={1,3}>?|:(?!:)|：|%(?:25)?3[AD])(?:\\s|%20|\\+){0,200}`,
  "g",
);
/** `--api-key value`, also as two entries of a list; not a flag that is only spoken of. */
const FLAG =
  /(?<![\w-])--?([A-Za-z][\w-]{0,63})(?:["'`]?,\s{0,40}|\s{1,40})(?=["'`]?[^\s-])(?!(?:is|was|must|should|can|cannot|requires?|required|needs?|not|or|and|to|for|flag|option|argument|missing|with|has|from|in|instead)\b)/g;
/** `[ 'x-api-key', '…' ]`: headers as a list. A list of names has no digits and no spaces. */
const LISTED_HEADER = /["']([A-Za-z][\w-]{1,63})["'],\s{0,40}(?=["'](?:[^"'\s]*\d|[A-Za-z]+ ))/g;
/** `{"name":"API_KEY","value":"…"}`, and the same as two lines of YAML. */
const NAME_AND_VALUE =
  /\b(?:name|key)\\{0,8}["']?\s{0,4}[:=]\s{0,4}\\{0,8}["']?([\w.-]{1,64})\\{0,8}["']?,?\s{0,80}\\{0,8}["']?value\\{0,8}["']?\s{0,4}[:=]\s{0,4}/gi;

/** What is no secret: `null`, a type, a state (`signature: invalid`), a variable, a mask, a word in Chinese. */
const NO_VALUE =
  /^(?:$|(?:true|false|null|undefined|none|nil|nan|string|number|boolean|unknown|any|object|function|invalid|missing|required|expired|incorrect|wrong|revoked|denied|empty|unset|mismatch|failed)$|\[(?:redacted|object$)|<|\$\{|\$[A-Z_]+$|process\.env\b|\uE000|\p{Script=Han}|[^\p{L}\p{N}]+$)/iu;
/** `{ key: 'Enter' }`, `key: ArrowDown`: the keyboard's. */
const KEYBOARD = /^(?:[A-Za-z][a-z]{0,11}|(?:[A-Z][a-z]{1,9}){2})$/;
/** The word before `key:` that says a secret is meant; after any other word it is a sentence. */
const MEANS_SECRET =
  /(?:api|access|secret|private|auth|client|account|session|bearer|encryption|signing|master)$/i;

const OPENING = new RegExp(QUOTE, "y");
/** A value without quotes. A comma ends it only before a next field: `p@ss,w0rd` is one password. */
const BARE = /(?:[^\s"'`<>&\\,;|]|[,;|](?!$|[\s"'{[]|[\w.-]{1,40}[=:])|\\(?![nrt"'`\\]))+/y;
/** To the line's end, or to the quote that ends the string it is in; a part's own quotes are in it. */
const TO_LINE_END =
  /(?:(?<=[\s,;:][\w.-]{1,64}\s{0,2})=\s{0,2}(?:\\{0,8}"[^"\r\n]{0,4000}"|'[^'\r\n]{0,4000}')|[^\r\n"'`\\]|\\(?![nr"'`\\]))+/y;
const SCHEME = /(?:Bearer|Basic|Token|ApiKey|Negotiate|NTLM|Key)\s{1,8}/iy;
/** Schemes whose credential is a list of parts. */
const LISTED_SCHEME = /(?:Digest|AWS4-HMAC-SHA256|OAuth|Signature|Hawk)\s/iy;

const matchAt = (pattern: RegExp, text: string, at: number): string => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? "";
};

/** Where the value that starts at `start`, after `quote`, ends. */
function endOfValue(text: string, start: number, quote: string, name: string): number {
  if (quote !== "") {
    // One with a backslash more before it is a quote inside the value.
    let end = text.indexOf(quote, start);
    while (end > start && text[end - 1] === "\\") end = text.indexOf(quote, end + 1);
    if (end === -1) end = text.indexOf("\n", start);
    return end === -1 ? text.length : end;
  }
  const isHeader = /authorization$/i.test(name);
  if (/(?:cookie\d?|passphrase)$/i.test(name) || (isHeader && matchAt(LISTED_SCHEME, text, start)))
    return start + matchAt(TO_LINE_END, text, start).trimEnd().length;
  const credential = start + (isHeader ? matchAt(SCHEME, text, start).length : 0);
  let end = credential + matchAt(BARE, text, credential).length;
  while (end > start && /[)}\],;.:!?\\]/.test(text[end - 1]!)) end--;
  return end;
}

/** The secret after a name that ends at `from`; null where there is none. */
function secretAt(text: string, from: number, hit: RegExpExecArray): [number, number] | null {
  const [, name, nameQuote = "", sep = "="] = hit as unknown as [string, string, string?, string?];
  const strength = readName(name);
  if (strength === null) return null;
  const quote = matchAt(OPENING, text, from);
  // On the next line only a value in quotes belongs to the name: JSON set out over lines.
  if (quote === "" && /\n\s*$/.test(hit[0])) return null;
  if (text[from] === "{") return null;
  if (text[from] === "[" && !text.startsWith(REDACTED, from)) {
    const end = text.slice(from, from + 4000).indexOf("]");
    return strength === "strong" && end > 1 ? [from + 1, from + end] : null;
  }
  const start = from + quote.length;
  const peek = text.slice(start, start + 80);
  const first = peek.split(/["'`\s,;)}]/, 1)[0]!;
  if (NO_VALUE.test(first)) return null;
  const isColon = /[:：]/.test(sep);
  const isKey = /^key$/i.test(name) && !/[?&]/.test(text[hit.index - 1] ?? "");
  if (isKey && KEYBOARD.test(first)) return null;
  // A count: `tokens: 4096`, `token: 128`, a list's `key=3`. `token=482913` is a one-time code.
  if (/^\d+(?:[.,]\d+)*(?!\w)/.test(peek)) {
    if (/tokens$/i.test(name)) return null;
    if (strength === "weak" && (isKey || isColon) && !/^\d{6}/.test(peek)) return null;
  }
  // `Unrecognized key: temperature`, `Invalid token: expected string`: a sentence.
  const word = /^[A-Za-z][a-z]{0,23}(?:_[a-z]+)*(?![\w-])/.exec(peek)?.[0];
  const mayBeProse = isColon && nameQuote === "" && !/^(?:pass.|pwd|authorization)/i.test(name);
  if (word !== undefined && mayBeProse && wordsOf(name).length === 1) {
    const before = text.slice(Math.max(0, hit.index - 24), hit.index).trimEnd();
    if (/[A-Za-z]$/.test(before) && !MEANS_SECRET.test(before)) return null;
    if (/^ [A-Za-z]/.test(peek.slice(word.length))) return null;
  }
  const end = endOfValue(text, start, quote, name);
  return end > start ? [start, end] : null;
}

/** Takes out the secret after each hit of `pattern`, whose first group is a name. */
function redactAfter(text: string, pattern: RegExp, skip?: RegExp): string {
  let out = "";
  let done = 0;
  for (let hit = pattern.exec(text); hit !== null; hit = pattern.exec(text)) {
    const value = skip?.test(hit[0]) ? null : secretAt(text, pattern.lastIndex, hit);
    if (value === null) continue;
    out += text.slice(done, value[0]) + REDACTED;
    pattern.lastIndex = done = value[1];
  }
  return out + text.slice(done);
}

/* Forms --------------------------------------------------------------------------------------- */

const PRIVATE_KEY =
  /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY[A-Z ]{0,10}-----(?:[^]*?-----END[^-]{0,60}-----|[^]*$)/g;

/**
 * A URL's user and password. The password may hold `@`, `/`, `?` or `#`; `localhost:5173/@fs/…` is
 * a port, and an address in the query (`?mail=a@b.c`) is taken only when no `@` stands before it.
 */
const URL_CREDENTIALS =
  /(?<=:\/\/)(?:(?!\[)[^\s"'`<>/?#:@]*:(?!\d{1,5}(?:[/?#]|$))(?:(?:(?!:\/\/)[^\s"'`<>?#])*|(?:(?!:\/\/)[^\s"'`<>])*)|[^\s"'`<>/?#]+)(?=@)/g;
const ENCODED_CREDENTIALS =
  /(%(?:25)?3A(?:%(?:25)?2F){2})(?:[^\s"'&%]|%(?!(?:25)?(?:2F|40)))+(?=%(?:25)?40)/gi;
/** A query's parameters that hold a secret only there: a sign-in's code, a session. */
const QUERY_SECRET =
  /([?&](?:code|state|session|ticket|assertion|nonce)=)(?!\$\{|<)[^&\s"'`#)]{8,}/gi;
/** 密码：… The value is one a keyboard's keys can type, so 密码：不正确 stays. */
const CHINESE = /((?:密码|口令|密钥|令牌)[“”"']?\s{0,4}[:：=是为]\s{0,4}[“"']?)([!#-&(-~]{3,})/g;
/** `curl -u jane:…`; `-u 1000:1000` is a user and a group. */
const USER_FLAG =
  /(?<![\w-])((?:-u|--user|--proxy-user)[\s=]{1,4}["']?)(?!\d+:\d+(?!\S)|\[red)[^\s:"']{1,200}:[^\s"']+/g;
/** The credential after a scheme's name; a plain word there is prose ("Basic authentication"). */
const BEARER =
  /\b((?:[Bb]earer|BEARER|[Bb]asic|BASIC)\s{1,8})(?![A-Za-z][a-z]{0,19}[.,]?(?![\w.~+/=-]))[\w.~+/=-]{8,}/g;

/** "the token abc123def456 was refused", "Invalid API-key provided: …": said, not assigned. */
const SPOKEN =
  /\b((?:[a-z]{1,20}[ _-]?)?(?:key|token|password|secret|credential)s?)(\s{1,3}(?:(?:is|was|of|value|provided|given|supplied|used|sent)(?::\s{0,3}|\s{1,3}))?["'`(]?)([\w*-]{8,}(?:(?:\.{3}|…)\w+)?)/gi;
/** `limit_exceeded_2`: small words, a name in the code. */
const SMALL_WORDS = /^(?:[a-z]+\d{0,2}[a-z]?|\d{1,4})(?:_(?:[a-z]+\d{0,2}[a-z]?|\d{1,4})){1,8}$/;

function redactSpoken(whole: string, name: string, gap: string, value: string): string {
  const isValue =
    /\d/.test(value) &&
    (/[A-Za-z]/.test(value) || /password/i.test(name)) &&
    !SMALL_WORDS.test(value) &&
    // A table and a list have keys too: after that word alone, only what mixes both.
    !(value.includes("-") && /(?<!api[ _-]?)key$/i.test(name));
  return isValue && readName(name) !== null ? `${name}${gap}${REDACTED}` : whole;
}

/** Without a digit, a capital or a mask it is words: `sk-learn-contrib`. */
const KEY_PREFIXES = new RegExp(
  `(?<![A-Za-z0-9])(?![a-z_-]{1,80}(?![\\w*-]))(?:${[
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
  ].join("|")})` +
    // The rest of a key whose line was broken; and `npm_config__authToken=` is the name of one.
    `(?:\\r?\\n[ \\t]{0,8}(?=[\\w-]{0,200}\\d)(?=[\\w-]{0,200}[A-Z])(?=[\\w-]{0,200}[a-z])[\\w-]{8,})?(?![\\w-]|=\\[red)`,
  "g",
);
const JWT = /(?<![\w-])eyJ[\w-]{10,}(?:\.[\w-]*)*/g;
/** Whoever has one of these addresses can write into the chat. */
const WEBHOOK =
  /(hooks\.slack\.com\/[a-z]{1,20}\/|\/api\/webhooks\/|\/open-apis\/bot\/v2\/hook\/|\/bot(?=\d{5,20}:))[\w:/-]{8,}/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** `<password>…</password>`. */
const ELEMENT = /<([\w.:-]{1,64})>([^<]{1,4000})(?=<\/)/g;

/** A commit, a file's or a package's checksum, named as one: no secret. */
const NAMED_HASH =
  "\\bsha\\d{1,3}-[\\w+/=]{1,100}|(?:\\b(?:commits?|sha\\d*|rev|revision|tree|blob|object|parent|head|checkout|digest|checksum|integrity|hash|merge|ref|base|at|compare|tar\\.gz|zip)[\"']?[\\s:=/([-]{1,4}[\"']?|\\.\\.|[\\w-]#)(?:[0-9a-f]{64}|[0-9a-f]{40})(?!\\w)";
const RUN = new RegExp(`(${NAMED_HASH})|[\\w+=-]{16,}`, "gi");
/** Base64 with slashes in it: nothing but its characters, and random, which no path is. */
const SLASHED = new RegExp(`(${NAMED_HASH})|(?<![\\w+/=.-])[A-Za-z0-9+/]{32,}={0,2}`, "gi");

/** How often neighbours are of another kind (digit, capital, small), 0 to 1: far less in a name. */
const mixed = (run: string): number =>
  ((run.match(/[a-z]+|[A-Z]+|\d+/g)?.length ?? 1) - 1) / run.length;

/** Whether a run has a part as a generator writes it, or is long, of letters and digits. */
function looksRandom(run: string): boolean {
  const parts = run.split(/[-_=+]/).filter((part) => part.length >= 16);
  return parts.some(
    (part) =>
      (mixed(part) >= 0.45 && (/\d/.test(part) || part.length >= 24)) ||
      (part.length >= 20 && /[A-Za-z]/.test(part) && /(?:\d+\D+){4}\d/.test(part)) ||
      (run.length >= 32 && /[A-Za-z]/.test(run) && /\d/.test(run)),
  );
}

function escaped(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A terminal's colours: they can stand between a name and its value, and nobody reads them. */
const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]{0,20}m`, "g");

export function redactSecrets(text: string, keep: readonly string[] = []): string {
  // What may stay is out of every rule's reach meanwhile.
  const kept = [...new Set(keep)].filter((value) => value !== "");
  let out = text.replace(COLOURS, "");
  kept.forEach((value, i) => {
    const whole = new RegExp(`(?<![A-Za-z0-9])${escaped(value)}(?![A-Za-z0-9])`, "g");
    out = out.replace(whole, `\uE000${i}\uE001`);
  });
  out = out
    .replace(PRIVATE_KEY, REDACTED)
    .replace(URL_CREDENTIALS, REDACTED)
    .replace(ENCODED_CREDENTIALS, `$1${REDACTED}`)
    .replace(QUERY_SECRET, `$1${REDACTED}`);
  out = redactAfter(out, NAME_AND_VALUE);
  out = redactAfter(out, ASSIGNED);
  // `['key', 'value1']` are columns, and `-key x` with one dash is prose.
  out = redactAfter(out, LISTED_HEADER, /^["']keys?["']/i);
  out = redactAfter(out, FLAG, /^-(?:keys?|tokens?|auth|pass|sid)\b/i);
  return out
    .replace(ELEMENT, (whole, name: string, value: string) =>
      readName(name) !== "strong" || NO_VALUE.test(value.trim()) ? whole : `<${name}>${REDACTED}`,
    )
    .replace(CHINESE, `$1${REDACTED}`)
    .replace(USER_FLAG, `$1${REDACTED}`)
    .replace(BEARER, `$1${REDACTED}`)
    .replace(SPOKEN, redactSpoken)
    .replace(WEBHOOK, `$1${REDACTED}`)
    .replace(JWT, REDACTED)
    .replace(KEY_PREFIXES, REDACTED)
    .replace(UUID, REDACTED)
    .replace(RUN, (run, hash?: string) => (hash || !looksRandom(run) ? run : REDACTED))
    .replace(SLASHED, (run, hash?: string) =>
      hash || !/\d/.test(run) || mixed(run) < 0.45 ? run : REDACTED,
    )
    .replace(/\uE000(\d+)\uE001/g, (whole, i: string) => kept[Number(i)] ?? whole);
}

/* The person's name ----------------------------------------------------------------------------- */

const SLASH = "(?:[\\\\/]{1,8}|%(?:25)?(?:2F|5C))";
/** The folder that holds the accounts. Windows doesn't care for capitals; elsewhere `/users/42` is some API's. */
const HOMES = `(?:${SLASH}(?:Users|(?<!\\b(?:GET|POST|PUT|PATCH|DELETE|HEAD) /)home|Documents(?: |%20|\\+)and(?: |%20|\\+)Settings)|(?:\\\\|%(?:25)?5C|(?:[A-Za-z](?::|%3A)|/mnt/[a-z])${SLASH})[Uu][Ss][Ee][Rr][Ss])${SLASH}`;
const ACCOUNT_WORD = "(?:(?!%(?:25)?(?:2F|5C|2[27]))[^\\\\/\\s:\"'`<>|*?&()[\\]{},;]){1,64}";
/**
 * The account, whose name may have spaces: up to four more words when a slash or a quote ends them
 * and none of them belongs to a sentence ("copy /Users/jane to src/x"), else words with a capital.
 */
const HOME_PATHS = new RegExp(
  `(${HOMES})(?!(?:Shared|Public|Default|linuxbrew)(?!\\w)|[$%<])${ACCOUNT_WORD}` +
    `(?:(?:['’]${ACCOUNT_WORD})?(?: (?!(?:to|from|and|or|in|at|is|was|not|no|with|as|for|because|into|of|on|by|but|than|does|has|via|using|under|failed|vs) )${ACCOUNT_WORD}(?:['’]${ACCOUNT_WORD})?){1,4}(?=[\\\\/"'\`])|(?: \\p{Lu}[\\p{L}\\p{M}.-]*){1,3})?`,
  "gu",
);
/** `USER=…`, `~…/app`, and a path whose slashes became dashes (`-Users-…-app`). */
const ACCOUNT_ELSEWHERE =
  /\b((?:USER|LOGNAME|USERNAME)(?:=|["']:\s{0,3}["']))[\w.-]{1,64}|(?<![\w~/.-])(~)[A-Za-z_][\w.-]{0,63}(?=\/)|(?<![A-Za-z0-9-])(-(?:Users|home)-)\w{1,64}(?=-)/g;

export function redactHomePaths(text: string): string {
  return text.replace(HOME_PATHS, "$1<user>").replace(ACCOUNT_ELSEWHERE, "$1$2$3<user>");
}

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

/** The last label is of letters: a package's version (`pkg@1.2.3-rc.a`) and `icon@2x.png` are no address. */
const EMAIL =
  /(?<![\p{L}\p{N}._+-])[\p{L}\p{N}._+-]{1,64}(?:@|%(?:25)?40)(?!\d+\.\d+\.\d|\d[xX]\.(?:png|jpe?g|webp|svg|gif)\b)(?:[\p{L}\p{N}][\p{L}\p{N}-]{0,62}\.){1,8}(?:xn--[a-z0-9-]{1,59}|\p{L}{2,63})(?![\p{L}\p{N}])/gu;

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
/** Not a version: `version 1.2.3.4`, a browser's `Chrome/149.0.0.0`. */
const IPV4 = new RegExp(
  `(?<![\\w.]|\\b[Vv]ersion[ :=]{1,3}|[A-Za-z]/(?=\\d+\\.0\\.0\\.0))${OCTET}(?:\\.${OCTET}){3}(?!\\w|\\.\\d)`,
  "g",
);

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
const FILE_EXTENSIONS = new Set([
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "json",
  "md",
  "txt",
  "log",
  "yaml",
  "yml",
  "toml",
  "lock",
  "map",
  "html",
  "css",
  "py",
  "sh",
  "exe",
  "dll",
  "so",
  "dylib",
  "node",
  "pem",
  "pub",
]);

export function maskPrivate(text: string, options: MaskOptions = {}): string {
  const hosts = options.hosts === true;
  let out = redactSecrets(text, options.keep ?? []);
  for (const path of options.privatePaths ?? []) {
    if (path !== "") out = out.split(path).join("<workspace>");
  }
  out = redactHomePaths(out).replace(EMAIL, "<email>");
  if (hosts) {
    out = out.replace(USER_AT_HOST, (whole, host: string) =>
      SEMVER.test(host) ? whole : "<user>@<host>",
    );
  }
  out = out
    // Where no machine is spoken of, `a::b` may be code: three groups make an address.
    .replace(IPV6, (ip) => (hosts || ip.split(":").filter(Boolean).length >= 3 ? "<ip>" : ip))
    .replace(IPV4, (ip) => (KEPT_IPV4.test(ip) ? ip : "<ip>"));
  if (hosts) {
    out = out.replace(HOST_NAME, (host, tld: string) =>
      FILE_EXTENSIONS.has(tld.toLowerCase()) || host.toLowerCase() === "localhost"
        ? host
        : "<host>",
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
