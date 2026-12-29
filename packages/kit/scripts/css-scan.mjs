const CLOSES = { "(": ")", "[": "]", "{": "}" };

/**
 * The index after what begins at `i`: an escape, a string, a comment, a group in brackets or one sign.
 * Past the end of `s` for one that is never closed.
 */
export function after(s, i) {
  const ch = s[i];
  if (ch === "\\") return i + 2;
  if (ch === '"' || ch === "'") {
    for (i++; i < s.length && s[i] !== ch; ) i += s[i] === "\\" ? 2 : 1;
    return i + 1;
  }
  if (ch === "/" && s[i + 1] === "*") {
    const close = s.indexOf("*/", i + 2);
    return close < 0 ? s.length : close + 2;
  }
  if (CLOSES[ch]) {
    for (i++; i < s.length && s[i] !== CLOSES[ch]; ) i = after(s, i);
  }
  return i + 1;
}
