/**
 * Drops declarations from minified CSS that cannot change what applies, because a later
 * declaration in the same block always wins over them. Two cases, both decided within one run of
 * declarations (a nested rule between two declarations ends the run, since the declarations after
 * it form a block of their own in the cascade):
 *
 *   1. The same declaration again: the same property, value and importance later in the run. A
 *      repeated identical declaration does nothing (Tailwind's pipeline writes `-webkit-mask-image`
 *      three times into a scroll fade, `content: var(--tw-content)` three times into an `::after`).
 *   2. The same property later with a value that always parses: a custom property (any value is
 *      valid) or one holding `var()` (valid at parse time; an invalid substitution makes the
 *      property unset, never falls back to an earlier declaration). The later one must be at
 *      least as important. An earlier value the later one may not override (a real fallback, such
 *      as `max(55%, …)` before `max(round(55%, 2px), …)`) is left alone.
 *
 * Text inside strings, `url()` and parentheses is never split.
 */

/** Splits `css` at top level into tokens: "{", "}", ";" and the text between. */
function tokenize(css) {
  const out = [];
  let cur = "";
  let depth = 0;
  let quote = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && i + 1 < css.length) cur += css[++i];
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < css.length) {
      // An escaped character is part of a name (`.content-\[\'\'\]`), so it opens no string.
      cur += ch + css[++i];
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === "(" || ch === "[") {
      depth++;
      cur += ch;
    } else if (ch === ")" || ch === "]") {
      depth--;
      cur += ch;
    } else if (depth === 0 && (ch === "{" || ch === "}" || ch === ";")) {
      if (cur) out.push(cur);
      out.push(ch);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function parts(decl) {
  const colon = decl.indexOf(":");
  if (colon < 1) return null;
  const prop = decl.slice(0, colon).trim();
  let value = decl.slice(colon + 1).trim();
  const important = /!\s*important$/i.test(value);
  if (important) value = value.replace(/!\s*important$/i, "").trim();
  return { prop: prop.startsWith("--") ? prop : prop.toLowerCase(), value, important };
}

/** The indexes in `run` (declaration strings) that a later declaration of the run makes dead. */
function deadInRun(run) {
  const dead = new Set();
  const later = new Map(); // prop -> [{ value, important, alwaysParses }]
  for (let i = run.length - 1; i >= 0; i--) {
    const p = parts(run[i]);
    if (!p) continue;
    const seen = later.get(p.prop) ?? [];
    const repeated = seen.some((d) => d.value === p.value && d.important === p.important);
    const overridden = seen.some((d) => d.alwaysParses && (d.important || !p.important));
    if (repeated || overridden) dead.add(i);
    else
      seen.push({
        value: p.value,
        important: p.important,
        alwaysParses: p.prop.startsWith("--") || /\bvar\(/i.test(p.value),
      });
    later.set(p.prop, seen);
  }
  return dead;
}

/**
 * Returns `css` without the dead declarations, and how many it dropped. A block's runs are the
 * declarations between its braces and any nested rules.
 */
export function dropDeadDeclarations(css) {
  const tokens = tokenize(css);
  let dropped = 0;
  const out = [];
  // Collects the declarations of the current run: [token index in `out`] of each one.
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      const dead = deadInRun(run.map((i) => out[i]));
      for (const k of dead) {
        out[run[k]] = null;
        dropped++;
      }
    }
    run = [];
  };
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok === "{" || tok === "}") {
      flush();
      out.push(tok);
    } else if (tok === ";") {
      out.push(tok);
    } else if (tokens[t + 1] === "{") {
      // A prelude: a selector or an at-rule opening a block, which ends the run before it.
      flush();
      out.push(tok);
    } else if (tok.trimStart().startsWith("@")) {
      // A statement at-rule (`@import …;`, `@layer a, b;`): not a declaration.
      flush();
      out.push(tok);
    } else {
      run.push(out.length);
      out.push(tok);
    }
  }
  flush();
  return { code: join(out), dropped };
}

/**
 * Drops Tailwind's private variables (`--tw-*`) that nothing in the sheet reads, with their
 * `@property`: each `font-*` writes its weight a second time into `--tw-font-weight`, which only a
 * text size with a weight of its own would read, and the kit has none. A name that stands anywhere
 * else (in a value, a selector, a query) counts as read.
 */
export function dropUnreadTailwindVariables(css) {
  const out = tokenize(css);
  const NAME = /--tw-[\w-]+/g;
  const isDeclaration = (i) => out[i + 1] !== "{" && /^\s*--tw-[\w-]+\s*:/.test(out[i] ?? "");
  const isRegistration = (i) => /^\s*@property\s+--tw-[\w-]+\s*$/.test(out[i] ?? "");
  let dropped = 0;
  for (;;) {
    const read = new Set();
    for (let i = 0; i < out.length; i++) {
      const names = out[i]?.match(NAME) ?? [];
      for (const name of isDeclaration(i) || isRegistration(i) ? names.slice(1) : names)
        read.add(name);
    }
    const before = dropped;
    for (let i = 0; i < out.length; i++) {
      if (!(isDeclaration(i) || isRegistration(i)) || read.has(out[i].match(NAME)[0])) continue;
      const end = isRegistration(i) ? out.indexOf("}", i) : i;
      out.fill(null, i, end + 1);
      dropped++;
    }
    // What a dropped one named may be read by nothing now.
    if (dropped === before) return { code: join(out), dropped };
  }
}

/**
 * The tokens as text, without the separators a dropped declaration leaves: its own ";", and a ";"
 * that would now stand right before a "}".
 */
function join(out) {
  const kept = [];
  for (let i = 0; i < out.length; i++) {
    const tok = out[i];
    if (tok === null) {
      if (out[i + 1] === ";") i++;
      continue;
    }
    if (tok === "}" && kept[kept.length - 1] === ";") kept.pop();
    kept.push(tok);
  }
  return kept.join("");
}
