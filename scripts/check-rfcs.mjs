#!/usr/bin/env node
/**
 * The RFC surface's checks (.github/workflows/check-rfcs.yml), runnable locally:
 *
 *   node scripts/check-rfcs.mjs [--base origin/main]
 *
 * - File names are `PRFC-NNNN-slug.md` with a `PRFC-NNNN-slug.zh.md` pair; no number repeats.
 * - The English document has the required sections, `## Changes` among them; its versions are
 *   SemVer 2.0 `### vX.Y.Z` headings, and the Chinese pair records the same versions.
 * - The header carries no hand-kept pull-request or revision lines (`PRFC PR`, `Implementation
 *   PR`, `Rev`, a provenance marker): the site computes the current version from `## Changes` and
 *   the related pull requests, and the update date, from the `request-for-comments` pull requests.
 * - `## Invariants` is optional; when present, every entry is a `###` heading followed by its
 *   one-sentence `>` statement.
 * - A document whose body changed against the base must raise its highest `## Changes` version.
 *   A change to the header alone does not need one.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const CONFIG = {
  prefix: "PRFC",
  /** Sections the English document must have. */
  required: ["Summary", "Motivation", "Reference-level explanation", "Changes"],
  /** Section names per language. */
  headings: {
    en: { changes: "Changes", invariants: "Invariants" },
    zh: { changes: "Changes", invariants: "Invariants" },
  },
  /** Numbers allowed to repeat (a historical pair). */
  duplicateAllowed: [],
};

const FORBIDDEN_HEADER_LINES = [
  /^\s*-\s*(?:PRFC PR|RFC PR|Implementation PR|Updated by)\s*[:：]/i,
  /^\s*>\s*(?:-\s*)?\*\*(?:Rev|修订|Source|来源|Unmerged revision|未合并修订)\*\*/,
];

const SEMVER =
  /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function isSemver(version) {
  const m = SEMVER.exec(version);
  return Boolean(m) && !(m[1] === "0" && m[2] === "0" && m[3] === "0");
}

export function compareSemver(a, b) {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) return pa ? 1 : pb ? -1 : 0;
  for (let i = 1; i <= 3; i += 1) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  if (!pa[4] && !pb[4]) return 0;
  if (!pa[4]) return 1;
  if (!pb[4]) return -1;
  const xa = pa[4].split(".");
  const xb = pb[4].split(".");
  for (let i = 0; i < Math.max(xa.length, xb.length); i += 1) {
    if (xa[i] === undefined) return -1;
    if (xb[i] === undefined) return 1;
    if (xa[i] === xb[i]) continue;
    const na = /^\d+$/.test(xa[i]);
    const nb = /^\d+$/.test(xb[i]);
    if (na && nb) return Number(xa[i]) - Number(xb[i]);
    if (na) return -1;
    if (nb) return 1;
    return xa[i] < xb[i] ? -1 : 1;
  }
  return 0;
}

/** The document split at its first `## ` heading, outside code fences. */
export function splitDoc(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let fence = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (!fence && /^##\s/.test(line)) {
      return { header: lines.slice(0, i).join("\n"), body: lines.slice(i).join("\n") };
    }
  }
  return { header: lines.join("\n"), body: "" };
}

/** `## <name>` sections of a body, keyed by name, outside code fences and HTML comments. */
export function sections(body) {
  const out = new Map();
  let current = null;
  let fence = null;
  for (const line of body.replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
    }
    const h = !fence && /^##\s+(.+?)\s*$/.exec(line);
    if (h) {
      current = h[1];
      out.set(current, []);
      continue;
    }
    if (current !== null) out.get(current).push(line);
  }
  return out;
}

/** The `### ` headings of a section, or `null` when the document has no such section. */
export function versionsOf(text, heading) {
  const lines = sections(splitDoc(text).body).get(heading);
  if (!lines) return null;
  return lines.flatMap((line) => {
    const m = /^###\s+(.+?)\s*$/.exec(line);
    return m ? [m[1]] : [];
  });
}

function highest(versions) {
  return versions.filter(isSemver).sort(compareSemver).at(-1);
}

function checkInvariants(name, text, heading, errors) {
  const lines = sections(splitDoc(text).body).get(heading);
  if (!lines) return;
  let entry = null;
  let stated = false;
  const close = () => {
    if (entry !== null && !stated) {
      errors.push(`${name}: invariant "${entry}" has no one-sentence "> …" statement`);
    }
  };
  for (const line of lines) {
    const h = /^###\s+(.+?)\s*$/.exec(line);
    if (h) {
      close();
      entry = h[1];
      stated = false;
    } else if (entry !== null && !stated && /^\s*>\s*\S/.test(line)) {
      stated = true;
    }
  }
  close();
}

/**
 * Check the RFC documents. `files` maps a file name under `rfcs/` to its text; `base` does the same
 * for the base revision, or is `null` when no base is available (the revision rule is skipped).
 */
export function checkRfcs(files, base = null, config = CONFIG) {
  const errors = [];
  const docName = new RegExp(`^${config.prefix}-(\\d{4})-[a-z0-9-]+(\\.zh)?\\.md$`);
  const anyDoc = new RegExp(`^${config.prefix}-`);
  const numbers = new Map();

  for (const [name, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!anyDoc.test(name)) continue;
    const m = docName.exec(name);
    if (!m) {
      errors.push(
        `${name}: file names are ${config.prefix}-NNNN-slug.md and ${config.prefix}-NNNN-slug.zh.md`,
      );
      continue;
    }
    const zh = Boolean(m[2]);
    const lang = zh ? "zh" : "en";
    const pair = zh ? name.replace(/\.zh\.md$/, ".md") : name.replace(/\.md$/, ".zh.md");
    if (!files.has(pair))
      errors.push(`${name}: its ${zh ? "English" : "Chinese"} pair ${pair} is missing`);
    if (!zh) {
      const slugs = numbers.get(m[1]) ?? [];
      slugs.push(name);
      numbers.set(m[1], slugs);
    }

    const { header } = splitDoc(text);
    for (const line of header.split("\n")) {
      if (FORBIDDEN_HEADER_LINES.some((re) => re.test(line))) {
        errors.push(
          `${name}: the header line "${line.trim()}" is kept by hand; related pull requests come from labels and the version from ## ${config.headings[lang].changes}`,
        );
      }
    }

    const present = sections(splitDoc(text).body);
    if (!zh) {
      for (const section of config.required) {
        if (!present.has(section)) errors.push(`${name}: missing section ## ${section}`);
      }
    }
    const changes = versionsOf(text, config.headings[lang].changes);
    if (changes !== null) {
      if (changes.length === 0) {
        errors.push(`${name}: ## ${config.headings[lang].changes} has no ### vX.Y.Z heading`);
      }
      for (const v of changes) {
        if (!isSemver(v))
          errors.push(`${name}: "### ${v}" is not a SemVer 2.0 version (v1.0.0, v1.1.0, …)`);
      }
    }
    checkInvariants(name, text, config.headings[lang].invariants, errors);

    if (zh && files.has(pair)) {
      const en = versionsOf(files.get(pair), config.headings.en.changes) ?? [];
      const own = changes ?? [];
      if (en.slice().sort().join() !== own.slice().sort().join()) {
        errors.push(`${name}: its ## ${config.headings.zh.changes} versions differ from ${pair}'s`);
      }
    }

    if (base?.has(name)) {
      const before = splitDoc(base.get(name)).body.trim();
      const after = splitDoc(text).body.trim();
      if (before !== after) {
        const was = highest(versionsOf(base.get(name), config.headings[lang].changes) ?? []);
        const now = highest(changes ?? []);
        if (!now || (was && compareSemver(now, was) <= 0)) {
          errors.push(
            `${name}: its body changed, so ## ${config.headings[lang].changes} needs a version above ${was ?? "none"}`,
          );
        }
      }
    } else if (base && changes === null && config.changesForNew) {
      errors.push(
        `${name}: a new RFC starts its ## ${config.headings[lang].changes} at ### v1.0.0`,
      );
    }
  }

  for (const [number, names] of numbers) {
    if (names.length > 1 && !config.duplicateAllowed.includes(number)) {
      errors.push(`${config.prefix}-${number} is used by ${names.join(", ")}`);
    }
  }
  return errors;
}

function readBase(ref, dir) {
  try {
    const listing = execFileSync("git", ["ls-tree", "--name-only", `${ref}:${dir}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const base = new Map();
    for (const name of listing.split("\n").filter(Boolean)) {
      base.set(
        name,
        execFileSync("git", ["show", `${ref}:${dir}/${name}`], {
          encoding: "utf8",
          maxBuffer: 16 << 20,
        }),
      );
    }
    return base;
  } catch {
    return null;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dir = "rfcs";
  const baseIdx = process.argv.indexOf("--base");
  const ref = baseIdx >= 0 ? process.argv[baseIdx + 1] : "origin/main";
  const files = new Map();
  if (existsSync(join(root, dir))) {
    for (const name of readdirSync(join(root, dir))) {
      if (name.endsWith(".md")) files.set(name, readFileSync(join(root, dir, name), "utf8"));
    }
  }
  const base = readBase(ref, dir);
  if (!base) console.log(`[check-rfcs] no ${ref} to compare with; the revision rule is skipped`);
  const errors = checkRfcs(files, base);
  for (const e of errors) console.log(`::error::${e}`);
  if (errors.length > 0) {
    console.log(
      `[check-rfcs] ${errors.length} problem(s); see ${dir}/TEMPLATE.md and ${dir}/README.md`,
    );
    process.exit(1);
  }
  console.log(`[check-rfcs] ${files.size} files checked, all good`);
}
