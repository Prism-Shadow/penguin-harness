/**
 * The web addresses in plain text — a tool's output, a notice line — by the rule a reply's bare
 * URLs follow (bare-url.ts), not a second copy of it.
 *
 * The rule is a set of micromark constructs: state machines that read one character at a time
 * through `effects`. This runs those constructs themselves over a string, with an `effects` of its
 * own: `consume` moves a cursor, `attempt` and `check` run the construct they are given to its end
 * on the spot and rewind on a refusal (and, for `check`, always), and `previous` is the character
 * before the cursor. So a URL ends where the reply's would — at Chinese text or full-width
 * punctuation, before a sentence's trailing punctuation, after a `)` it opened — and starts only
 * where the reply's would (after anything but an ASCII letter).
 *
 * Every construct is tried where micromark tries it: at each character it is registered on, in
 * the registered order, and the scan resumes after a match. An email address is matched as in a
 * reply but not linked — plain text links web addresses only — so `someone@www.example.com` stays
 * text rather than linking its `www.` part.
 *
 * Plain text has no other syntax: no escapes, character references, code spans or links, so what
 * Markdown would read around a URL is not a concern here.
 *
 * Cost: one pass, each construct starting only where its start rule allows (an email only at a
 * word's start), and text that holds no `http:`, `https:` or `www.` returns at once.
 */
import {
  BARE_URL_HREF_PREFIX,
  BARE_WEB_URL_KINDS,
  bareUrlSyntax,
  type Code,
  type Construct,
  type Effects,
  type State,
  type TokenizeContext,
} from "./bare-url.js";

/** One web address in the text: `text.slice(start, end)` as written, and the href it opens. */
export interface BareWebUrl {
  start: number;
  end: number;
  href: string;
}

/** Text with none of these holds no web address, whatever else it holds. */
const MAY_HOLD_URL = /https?:\/\/|www\./i;

/** The cursor the constructs read the text through, and the `run` that drives one of them. */
interface Reader {
  /** The index of the next character to read. */
  pos: number;
  /**
   * Runs `construct` from the cursor until it accepts or refuses: true with the cursor after what
   * it took, or false with the cursor back where it started.
   */
  run(construct: Construct): boolean;
}

function reader(text: string): Reader {
  /** The character at `index` as micromark codes it: its char code, `null` outside the text. */
  const codeAt = (index: number): Code =>
    index >= 0 && index < text.length ? text.charCodeAt(index) : null;
  const self: Reader = { pos: 0, run };
  const context: TokenizeContext = {
    get previous(): Code {
      return codeAt(self.pos - 1);
    },
  };
  const effects: Effects = {
    enter: (type) => ({ type }),
    exit: (type) => ({ type }),
    consume: () => {
      self.pos += 1;
    },
    attempt: (construct, ok, nok) => (code) => {
      const from = self.pos;
      if (run(construct)) return ok(codeAt(self.pos));
      self.pos = from;
      return nok === undefined ? undefined : nok(code);
    },
    check: (construct, ok, nok) => (code) => {
      const from = self.pos;
      const matched = run(construct);
      self.pos = from;
      if (matched) return ok(code);
      return nok === undefined ? undefined : nok(code);
    },
  };

  function run(construct: Construct): boolean {
    const from = self.pos;
    // Set by the two end states below, which the construct reaches from inside the loop.
    const outcome: { accepted: boolean | null } = { accepted: null };
    const ok: State = () => {
      outcome.accepted = true;
      return undefined;
    };
    const nok: State = () => {
      outcome.accepted = false;
      return undefined;
    };
    let state: State | undefined = construct.tokenize.call(context, effects, ok, nok);
    while (outcome.accepted === null && state !== undefined) state = state(codeAt(self.pos));
    if (outcome.accepted !== true) self.pos = from;
    return outcome.accepted === true;
  }

  return self;
}

/** The web addresses in `text`, in order. */
export function findBareWebUrls(text: string): BareWebUrl[] {
  if (!MAY_HOLD_URL.test(text)) return [];
  const urls: BareWebUrl[] = [];
  const read = reader(text);
  let index = 0;
  while (index < text.length) {
    let next = index + 1;
    for (const construct of bareUrlSyntax.text[text.charCodeAt(index)] ?? []) {
      read.pos = index;
      if (!read.run(construct) || read.pos === index) continue;
      const kind = construct.name ?? "";
      if (BARE_WEB_URL_KINDS.has(kind)) {
        const href = `${BARE_URL_HREF_PREFIX[kind] ?? ""}${text.slice(index, read.pos)}`;
        urls.push({ start: index, end: read.pos, href });
      }
      next = read.pos;
      break;
    }
    index = next;
  }
  return urls;
}
