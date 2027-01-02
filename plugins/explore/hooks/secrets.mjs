// What looks like a secret never gets past here: every text `dig` reads from this machine goes
// through `withoutSecrets` before it is searched or shown. A line that looks like it holds one is
// taken out whole, since a half-hidden secret is still one. It goes by names and by shapes, so it
// takes out some harmless lines too, and it cannot know a password that stands in a plain
// sentence without any word for it.

const LEFT_OUT = "[line left out: it may hold a secret]";

const STRONG = String.raw`pass[ _-]?(?:word|wd|phrase|code)s?|(?<![a-z])pwd|sshpass|[_-]pass\b|[_-]auth\b|\bpass(?=\s*(?:[=:]|is\b|was\b))|(?:seed|recovery) (?:phrase|code|word)s?|mnemonic|passwor[td]|kennwort|contrase[ñn]a|mot de passe|\bsenha|пароль|パスワード|비밀번호|密码|口令|助记词`;
const WEAK = String.raw`secret|token(?!s\b|i[sz])|(?:api|access|private|secret|signing|encryption|license)[ _-]?key|credential|authorization|bearer|cookie|session[ _-]?id|webhook|connection string|(?:door|gate|garage|alarm|safe|access|entry|unlock|lock|backup) code|\bdsn\b|\bpin\b|\botp\b|密钥|令牌|验证码`;
/** What one signs in to, or as whom. */
const DOOR = String.raw`log ?in|sign(?:ed)? ?in|\badmin|\broot\b|user ?name|\bguest|\bgast\b|wi-?fi|\bwlan|\bssid|router|\bvpn|\bnas\b|vault|tresor|postmaster|\bsmtp|\bimap|\bmail account|basic auth|magic word|登录|账号|用户名`;
/** What follows a word for a password where nobody tells one. */
const TALK =
  "hash\\w*|reset\\w*|polic\\w+|manager|field|input|form|rule|length|column|check|prompt|change\\w*|page|dialog|screen|protect\\w*|strength|auth\\w*|log ?in|sign ?in|based|less|for|from|in|on|of|to|and|or|with|without|via|by|at|when|if|that|which|must|should|can|cannot|may|will|has|have|had|does|do|did|are|were|be|not|never|needs?|only|again|twice|every|stored|sent|expires?|store|file|database|hint|rotation";
const NAMED = `(?:${STRONG}|${WEAK})`;

const SHAPES = [
  // A name of a secret, then its value: `X=…`, `"x": "…"`, `x is …`, `| x | … |`, `<x>…`, `x “…”`.
  new RegExp(
    String.raw`${NAMED}[\w"'\x60\])*\s-]{0,24}?(?:[=:：|>→]|\bis\b|\bwas\b|\bto\b|是|为)\s*["'\x60]?\S`,
    "i",
  ),
  new RegExp(String.raw`(?:${STRONG})\s*["'\x60“‘「『]`, "i"),
  // A password named and then said, `the password maple`, unless the next word only talks about it.
  new RegExp(String.raw`(?:${STRONG})\s+(?!(?:${TALK})\b)[\p{L}\w][^\s]{2,}`, "iu"),
  // Who signs in or where, and near it a word that mixes letters with digits or signs.
  new RegExp(
    String.raw`(?:${DOOR}).{0,60}?(?<![\w-])(?=\S*[a-z])(?:(?=\S*\d)\S{6,}|\w+[!#$%^&*~]\w+)`,
    "i",
  ),
  // What opens something: `the safe … 4711`, `use maple-seven to open it`.
  /(?:\bsafe\b|tresor|vault|alarm|\bdoor|\bgate\b|garage|\block\b).{0,60}?(?<![\d.])\d{4,8}(?![\d.])/i,
  /\b(?:use|with|type|enter|mit|per)\s+\S{6,}\s+(?:to|for|um|zum|auf|and)\b.{0,16}(?:open|unlock|get in|log|sign|enter|öffne|rein|anmeld)/i,
  // A name of a secret, and near it a word that mixes letters with digits.
  new RegExp(String.raw`${NAMED}.{0,60}?(?<![\w-])(?=\S*\d)(?=\S*[a-z])\S{6,}`, "i"),
  // A word as passwords are made: both letter cases, a digit and a sign.
  /(?<![\w!#$%^&*~@-])(?=[\w!#$%^&*~@-]*[a-z])(?=[\w!#$%^&*~@-]*[A-Z])(?=[\w!#$%^&*~@-]*\d)(?=[\w-]*[!#$%^&*~@])[\w!#$%^&*~@-]{8,}/,
  // What a command is given to sign in with.
  /(?:^|\s)(?:-u|--user)[ =]?["']?[^\s:"']+:\S|\bmysql\w*\b.*\s-p\S/,
  // Who signs in, in an address; and what signs it.
  /\b[a-z][\w+.-]*:\/\/[^\s/@:]*:[^\s/@]+@/i,
  /[?&](?:key|sig|signature|token|code|auth|access_token|x-amz-[\w-]+)=/i,
  // The forms of well-known issuers.
  /\b(?:sk|pk|rk|whsec|sess)[-_][\w-]{12,}|\bgh[a-z]_\w{16,}|\bgithub_pat_\w+|\bglpat-[\w-]+|\bxox[a-z]-[\w-]+|\b(?:AKIA|ASIA|AIza)[\w-]{12,}|\bya29\.[\w-]+|\bnpm_\w{20,}|\bhf_\w{16,}|\bpypi-\w{16,}|\bSG\.[\w-]{12,}|\beyJ[\w-]{10,}\.[\w-]+|\$2[aby]\$\d\d\$/,
  /\bssh-(?:rsa|ed25519|dss)\s+\S|\becdsa-sha2-\S+\s+\S/,
  // A code to type in.
  /(?:\bcode\b|\bauth\b|[_-]auth\b|验证码)[^\d\n]{0,40}(?<![\d.])\d{4,8}(?![\d.])/i,
  // Cards and identity numbers.
  /(?<!\d)(?:\d[ -]?){14,18}[\dX](?!\d)/i,
];
/** A line that ends where the value would begin: the value is on the next one. */
const OPEN = new RegExp(
  String.raw`${NAMED}[\w"'\x60\])*\s-]{0,24}?(?:[=:：]|\bis|是|为)\s*[|>"'\x60]?\s*$|(?:${STRONG})\s*$`,
  "i",
);
const KEY_BEGIN = /-----BEGIN [^-]*(?:KEY|CERTIFICATE|MESSAGE)[^-]*-----/;
const KEY_END = /-----END [^-]*-----/;

/**
 * Whether a long run of characters looks drawn at random: it changes between letter case and digits
 * all the time, a part of it without a break has digits strewn in, or several parts mix the two.
 */
function random(run) {
  if (!/\d/.test(run) || !/[a-z]/i.test(run)) return false;
  const parts = run.split(/[-_/]/);
  if (parts.some((p) => p.length >= 20 && p.match(/\d+/g)?.length > 2)) return true;
  if (
    parts.filter((p) => /\d[a-z]|[a-z]\d+[a-z]/i.test(p) && !/^\d+[a-z]{1,2}$|^\d+T\d+$/i.test(p))
      .length > 1
  )
    return true;
  const kind = (c) => (/[a-z]/.test(c) ? 1 : /[A-Z]/.test(c) ? 2 : /\d/.test(c) ? 3 : 0);
  let turns = 0;
  for (let i = 1; i < run.length; i += 1) if (kind(run[i]) !== kind(run[i - 1])) turns += 1;
  return turns / run.length > 0.35;
}

const secret = (line) =>
  SHAPES.some((shape) => shape.test(line)) || (line.match(/[\w+/=-]{16,}/g) ?? []).some(random);

/** `text` with every line that may hold a secret replaced. */
export function withoutSecrets(text) {
  let inKey = false;
  let open = false;
  return text
    .split("\n")
    .map((line) => {
      if (inKey || KEY_BEGIN.test(line)) {
        inKey = !KEY_END.test(line);
        return LEFT_OUT;
      }
      if (!line.trim()) return line;
      const value = open;
      open = OPEN.test(line);
      return value || open || secret(line) ? LEFT_OUT : line;
    })
    .join("\n");
}

/** Whether a text may go on as it is: nothing in it looks like a secret. */
export const clean = (text) => withoutSecrets(text) === text;
