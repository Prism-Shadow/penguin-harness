// Reads JSON the way models write it. The mistakes weaker ones make are always the same: a code
// fence around it, a comma too many, a line break or a quotation mark inside a string. Mending
// them here saves telling every model about them, and a subagent that hands in good work with a
// stray comma does not have to do it again.

/** The value of `text`, mended where that is needed; undefined when it is no JSON even then. */
export function parseLoose(text) {
  try {
    return JSON.parse(text);
  } catch {
    // Below.
  }
  try {
    return JSON.parse(mend(text));
  } catch {
    return undefined;
  }
}

const CONTROL = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };

function mend(text) {
  const body = text.trim().replace(/^```\w*\s*|\s*```$/g, "");
  let out = "";
  let inside = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    const next = /\S/.exec(body.slice(i + 1))?.[0];
    if (!inside) {
      if (c === '"') inside = true;
      if (c === "," && (next === "]" || next === "}")) continue;
      out += c;
    } else if (c === "\\") {
      // A backslash that escapes nothing, as in a path or a pattern, is meant as one.
      out += /["\\/bfnrtu]/.test(body[i + 1] ?? "") ? c + body[++i] : "\\\\";
    } else if (c === '"') {
      // It ends the string only where something can follow a string.
      const ends = next === undefined || ",:]}".includes(next);
      if (ends) inside = false;
      out += ends ? c : '\\"';
    } else out += CONTROL[c] ?? c;
  }
  return out;
}
