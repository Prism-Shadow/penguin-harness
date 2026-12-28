/**
 * Scoped changelog tooling for independently released packages in this monorepo.
 *
 * Uses the Keep a Changelog specification via `keep-a-changelog` for parsing and generating
 * `<scope-dir>/CHANGELOG.md`, while authoring stays zero-conflict in `changelog/unreleased/`
 * with path-prefixed scopes (e.g. `Scope: \`plugins/agent-state-gix\``).
 *
 * Usage:
 *   node scripts/plugin-changelog.mjs collect <scope-dir> <version> [--date YYYY-MM-DD] [--from changelog/unreleased]
 *   node scripts/plugin-changelog.mjs extract <scope-dir> <version>
 *   node scripts/plugin-changelog.mjs merge-monthly --pkg <pkg> --version <ver> --tag <tag> --notes <file> [--existing <file>] [--repo <owner/repo>]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Changelog, Release, parser } from "keep-a-changelog";

const DEFAULT_REPO = "Prism-Shadow/penguin-harness";
const TYPE_TO_SECTION = {
  feature: "added",
  fix: "fixed",
  refactor: "changed",
  process: "changed",
};

function normalizeScope(raw) {
  return raw.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/**
 * Parses one artspec-changelog entry file (`changelog/unreleased/*.md`).
 */
export function parseUnreleasedEntry(text, filename = "") {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const titleLine = lines.find((l) => /^#\s+/.test(l));
  const title = titleLine ? titleLine.replace(/^#\s+/, "").trim() : filename;

  let date = "";
  let type = "changed";
  let pr = "";
  let breaking = "";
  const scopes = [];

  for (const line of lines) {
    const m = line.match(/^-\s+\*\*(Date|Type|Scope|PR|Breaking):\*\*\s*(.+)$/);
    if (!m) continue;
    const [, key, val] = m;
    if (key === "Date") date = val.trim();
    else if (key === "Type") type = val.trim().toLowerCase();
    else if (key === "PR") pr = val.trim();
    else if (key === "Breaking") breaking = val.trim();
    else if (key === "Scope") {
      for (const token of val.matchAll(/`([^`]+)`/g)) {
        scopes.push(normalizeScope(token[1].trim()));
      }
    }
  }

  // Extract lead paragraph (first non-empty non-link paragraph after metadata)
  let lead = "";
  let pastMeta = false;
  for (const line of lines) {
    if (line.startsWith("## ")) break;
    if (/^-\s+\*\*(Date|Type|Scope|PR|Issue|Breaking):\*\*/.test(line)) {
      pastMeta = true;
      continue;
    }
    if (!pastMeta) continue;
    const trimmed = line.trim();
    if (trimmed === "" || /^\[[^\]]+\]\([^)]+\)$/.test(trimmed)) continue;
    lead = trimmed;
    break;
  }

  return { title, date, type, scopes, pr, breaking, lead, filename };
}

/**
 * Collects all entries in `unreleasedDir` whose `Scope` includes `scopeDir` and writes/updates
 * `<scopeDir>/CHANGELOG.md` in canonical Keep a Changelog format.
 */
export function collectScopedChangelog({
  rootDir,
  scopeDir,
  version,
  date = new Date().toISOString().slice(0, 10),
  unreleasedDir = path.join(rootDir, "changelog", "unreleased"),
  repo = DEFAULT_REPO,
}) {
  const targetScope = normalizeScope(scopeDir);
  const pkgShort = path.basename(targetScope);
  const absScopeDir = path.isAbsolute(scopeDir) ? scopeDir : path.join(rootDir, targetScope);
  const changelogPath = path.join(absScopeDir, "CHANGELOG.md");

  if (!fs.existsSync(unreleasedDir)) {
    throw new Error(`Unreleased changelog directory not found: ${unreleasedDir}`);
  }

  const files = fs
    .readdirSync(unreleasedDir)
    .filter((f) => f.endsWith(".md") && !f.endsWith(".zh.md"))
    .sort();

  const matched = [];
  for (const file of files) {
    const entry = parseUnreleasedEntry(
      fs.readFileSync(path.join(unreleasedDir, file), "utf8"),
      file,
    );
    if (entry.scopes.includes(targetScope)) matched.push(entry);
  }

  if (matched.length === 0) {
    throw new Error(`No entries in ${unreleasedDir} matched scope "${targetScope}".`);
  }

  const changelog = fs.existsSync(changelogPath)
    ? parser(fs.readFileSync(changelogPath, "utf8"))
    : new Changelog(
        "Changelog",
        `All notable changes to \`${targetScope}\` are documented in this file.\n\nThe format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).`,
      );

  changelog.url = `https://github.com/${repo}`;
  changelog.tagNameBuilder = (rel) => `${pkgShort}/v${rel.version}`;
  changelog.tagLinkBuilder = (url, tag, prev) =>
    prev ? `${url}/compare/${prev}...${tag}` : `${url}/tree/${tag}`;

  let release = changelog.findRelease(version);
  if (release !== undefined) {
    changelog.releases = changelog.releases.filter((r) => r !== release);
  }
  release = new Release(version, date);

  for (const entry of matched) {
    const section = TYPE_TO_SECTION[entry.type] ?? "changed";
    const summary = entry.lead !== "" ? `${entry.title}: ${entry.lead}` : entry.title;
    const suffix = entry.pr !== "" ? ` (${entry.pr})` : "";
    const text = entry.breaking !== "" ? `BREAKING: ${summary}${suffix}` : `${summary}${suffix}`;
    release.addChange(section, text);
  }

  changelog.addRelease(release);
  const output = `${changelog.toString().trimEnd()}\n`;
  fs.writeFileSync(changelogPath, output, "utf8");
  return { changelogPath, matchedCount: matched.length, output };
}

/**
 * Extracts a single version's release notes from `<scopeDir>/CHANGELOG.md` using `keep-a-changelog`.
 * Fails if the file or version is missing or has no recorded changes.
 */
export function extractVersionNotes({ rootDir, scopeDir, version }) {
  const targetScope = normalizeScope(scopeDir);
  const absScopeDir = path.isAbsolute(scopeDir) ? scopeDir : path.join(rootDir, targetScope);
  const changelogPath = path.join(absScopeDir, "CHANGELOG.md");

  if (!fs.existsSync(changelogPath)) {
    throw new Error(
      `Missing ${targetScope}/CHANGELOG.md. Run: node scripts/plugin-changelog.mjs collect ${targetScope} ${version}`,
    );
  }

  const changelog = parser(fs.readFileSync(changelogPath, "utf8"));
  const release = changelog.findRelease(version);
  if (release === undefined) {
    throw new Error(
      `Version ${version} not found in ${targetScope}/CHANGELOG.md. Add a [${version}] section via collect before tagging.`,
    );
  }
  if (release.isEmpty()) {
    throw new Error(`Version ${version} in ${targetScope}/CHANGELOG.md has no changelog items.`);
  }

  // Render the release body without the top `## [x.y.z]` heading so callers can embed it cleanly.
  const full = release.toString(changelog).trim();
  const lines = full.split("\n");
  const body = lines.slice(1).join("\n").trim();
  if (body === "") {
    throw new Error(`Version ${version} in ${targetScope}/CHANGELOG.md rendered an empty body.`);
  }
  return {
    version: release.version,
    date: release.date ? release.date.toISOString().slice(0, 10) : undefined,
    body,
    full,
  };
}

/**
 * Idempotently inserts or replaces one plugin version section inside a monthly rolling pre-release body.
 */
export function mergeMonthlyReleaseNotes({
  existingBody = "",
  pkg,
  version,
  tag,
  notes,
  repo = DEFAULT_REPO,
  month = "",
}) {
  const startMarker = `<!-- plugin-release:${pkg}@${version} -->`;
  const endMarker = `<!-- /plugin-release:${pkg}@${version} -->`;
  const treeUrl = `https://github.com/${repo}/tree/${encodeURIComponent(tag).replace(/%2F/g, "/")}`;

  const block = [
    startMarker,
    `## ${pkg} \`v${version}\``,
    "",
    `- Source tag: [\`${tag}\`](${treeUrl})`,
    "",
    notes.trim(),
    endMarker,
  ].join("\n");

  const header =
    month !== ""
      ? `Rolling pre-release collecting independently versioned plugin packages published in **${month}**.\n\nEach package keeps its own git tag (\`<pkg>/v<x.y.z>\`) and \`CHANGELOG.md\`.`
      : `Rolling monthly pre-release collecting independently versioned plugin packages.`;

  const trimmedExisting = existingBody.replace(/\r\n/g, "\n").trim();
  if (trimmedExisting === "") {
    return `${header}\n\n${block}\n`;
  }

  const startIdx = trimmedExisting.indexOf(startMarker);
  const endIdx = trimmedExisting.indexOf(endMarker);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = trimmedExisting.slice(0, startIdx).trimEnd();
    const after = trimmedExisting.slice(endIdx + endMarker.length).trimStart();
    return [before, block, after].filter(Boolean).join("\n\n") + "\n";
  }

  // Insert newest plugin release right after the intro header (before older entries).
  const firstMarkerIdx = trimmedExisting.indexOf("<!-- plugin-release:");
  if (firstMarkerIdx !== -1) {
    const before = trimmedExisting.slice(0, firstMarkerIdx).trimEnd();
    const after = trimmedExisting.slice(firstMarkerIdx).trimStart();
    return `${before}\n\n${block}\n\n${after}\n`;
  }

  return `${trimmedExisting}\n\n${block}\n`;
}

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        flags[key] = "true";
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { positional, flags } = parseFlags(rest);
  const rootDir = process.cwd();

  if (cmd === "collect") {
    const [scopeDir, version] = positional;
    if (!scopeDir || !version) {
      throw new Error(
        "Usage: plugin-changelog.mjs collect <scope-dir> <version> [--date YYYY-MM-DD]",
      );
    }
    const res = collectScopedChangelog({
      rootDir,
      scopeDir,
      version,
      ...(flags.date ? { date: flags.date } : {}),
      ...(flags.from ? { unreleasedDir: path.resolve(rootDir, flags.from) } : {}),
      ...(flags.repo ? { repo: flags.repo } : {}),
    });
    console.log(
      `Updated ${res.changelogPath} (${res.matchedCount} entries collected for ${version})`,
    );
    return;
  }

  if (cmd === "extract") {
    const [scopeDir, version] = positional;
    if (!scopeDir || !version) {
      throw new Error("Usage: plugin-changelog.mjs extract <scope-dir> <version>");
    }
    const res = extractVersionNotes({ rootDir, scopeDir, version });
    if (flags.out) {
      fs.writeFileSync(path.resolve(rootDir, flags.out), `${res.body}\n`, "utf8");
    } else {
      process.stdout.write(`${res.body}\n`);
    }
    return;
  }

  if (cmd === "merge-monthly") {
    const pkg = flags.pkg;
    const version = flags.version;
    const tag = flags.tag;
    const notesFile = flags.notes;
    if (!pkg || !version || !tag || !notesFile) {
      throw new Error(
        "Usage: plugin-changelog.mjs merge-monthly --pkg <pkg> --version <ver> --tag <tag> --notes <file> [--existing <file>] [--month YYYY-MM] [--out <file>]",
      );
    }
    const existingBody =
      flags.existing && fs.existsSync(flags.existing)
        ? fs.readFileSync(flags.existing, "utf8")
        : "";
    const notes = fs.readFileSync(notesFile, "utf8");
    const merged = mergeMonthlyReleaseNotes({
      existingBody,
      pkg,
      version,
      tag,
      notes,
      ...(flags.repo ? { repo: flags.repo } : {}),
      ...(flags.month ? { month: flags.month } : {}),
    });
    if (flags.out) {
      fs.writeFileSync(flags.out, merged, "utf8");
    } else {
      process.stdout.write(merged);
    }
    return;
  }

  throw new Error(`Unknown command "${cmd ?? ""}". Expected: collect | extract | merge-monthly`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
