/**
 * Chinese text with names and numbers interpolated into it, spaced the way the docs and the UI
 * set Chinese: a space where a CJK character meets a Latin letter or a digit, never between two
 * CJK characters. A dictionary entry is written once, but the name it interpolates may be either
 * — `LlamaFactory 0.2.0` or `默认自进化工具包` — so the space beside an interpolation cannot be
 * decided where the entry is written:
 *
 *   cjk`将用插件库中的版本替换这个 Agent 上的 ${plugin}：…`
 *     → 「…上的 LlamaFactory：…」 and 「…上的默认自进化工具包：…」
 *
 * Only the boundaries beside an interpolation are touched; the literal text in between stays as
 * written. At each one, the spaces on either side of the boundary (the entry's own, or a value's
 * leading or trailing ones) are dropped when the characters they separate are both CJK, and one
 * space is put in when there is none and a CJK character meets a Latin letter or digit. A
 * boundary next to punctuation, or between two Latin runs, keeps what it has. An empty value
 * leaves the text around it as written.
 */

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const LATIN_OR_DIGIT = /[\p{Script=Latin}\p{Nd}]/u;

type Kind = "cjk" | "latin" | "other";

function kindOf(ch: string | undefined): Kind {
  if (ch === undefined) return "other";
  if (CJK.test(ch)) return "cjk";
  if (LATIN_OR_DIGIT.test(ch)) return "latin";
  return "other";
}

/** `left` and `right` joined, with the space between them decided as described above. */
function join(left: string, right: string): string {
  const head = left.replace(/ +$/, "");
  const tail = right.replace(/^ +/, "");
  if (head === "" || tail === "") return left + right;
  const gap = left.slice(head.length) + right.slice(0, right.length - tail.length);
  const before = kindOf([...head].at(-1));
  const after = kindOf([...tail][0]);
  if (gap !== "") return before === "cjk" && after === "cjk" ? head + tail : left + right;
  const mixed = (before === "cjk" && after === "latin") || (before === "latin" && after === "cjk");
  return mixed ? `${head} ${tail}` : left + right;
}

/** A template tag for zh dictionary entries that interpolate a name or a number (see above). */
export function cjk(strings: TemplateStringsArray, ...values: unknown[]): string {
  let out = strings[0] ?? "";
  values.forEach((raw, i) => {
    const value = String(raw);
    const next = strings[i + 1] ?? "";
    if (value === "") {
      out += next;
      return;
    }
    out = join(join(out, value), next);
  });
  return out;
}
