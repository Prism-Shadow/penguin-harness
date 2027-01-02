/**
 * The spell-check dictionaries the desktop app downloads from our release bucket, collected for
 * the Electron release in pnpm-lock.yaml (packages/desktop/src/spellcheck-dictionaries.ts).
 *
 *   node scripts/spellcheck-dictionaries.mjs collect <new-dir>   fill <new-dir> with the files to publish
 *   node scripts/spellcheck-dictionaries.mjs check               are they published? exit 1 when not
 *
 * Chromium names each dictionary by language and version, and an Electron release asks for the
 * names its Chromium was built with. Electron ships exactly those as `hunspell_dictionaries.zip`.
 * Nothing is taken on trust: the electron package must match the lockfile, the zip the checksum
 * inside that package, and every dictionary the one in the Chromium source commit that the same
 * Electron was built from, whose word lists are published beside them.
 *
 *   <file>.bdic                       every dictionary of the zip, under the lower-case name asked for
 *   source/<commit>/                  the notice, the licence texts and `source.tar`, the word lists
 *                                     with each one's own README: what the copyleft licences ask for
 *   electron-<version>.sha256         what this Electron needs, `sha256sum -c` format; published last,
 *                                     so its presence says the rest is there
 *
 * Every name holds its own version, so nothing published is ever replaced.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_REPO = "https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries";
const PUBLIC_ROOT =
  "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com/releases/spellcheck-dictionaries";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function found(text, pattern, what) {
  const match = pattern.exec(text);
  if (match === null) throw new Error(`${what} was not found`);
  return match[1];
}

function expectHash(what, actual, expected) {
  if (actual !== expected) throw new Error(`${what}: the hash is ${actual}, expected ${expected}`);
}

/** The Electron the lockfile pins: version and the npm package's integrity. */
function lockedElectron() {
  const lock = fs.readFileSync(path.join(ROOT, "pnpm-lock.yaml"), "utf8");
  const [, version, integrity] =
    /^ {2}electron@(\d[\w.-]*):\n {4}resolution: \{integrity: sha512-([\w+/=]+)\}/m.exec(lock) ??
    [];
  if (version === undefined) throw new Error("pnpm-lock.yaml names no electron release");
  return { version, integrity };
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const text = async (url) => (await download(url)).toString("utf8");
/** One file of a googlesource.com repository, which serves it as base64. */
const gitiles = async (url) =>
  Buffer.from(await text(`${url}?format=TEXT`), "base64").toString("utf8");

/** Every file under `dir`, relative, sorted. */
const filesIn = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();

const NOTICE = (commit) => `Spell-check dictionaries for the PenguinHarness desktop app

These are the Hunspell dictionaries of the Chromium project in its binary .bdic form, unchanged, as
Electron publishes them (hunspell_dictionaries.zip). PenguinHarness did not write them and
holds no rights in them. Each language keeps its own authors and licence.

Source: ${SOURCE_REPO}
Commit: ${commit}

source.tar holds the word lists and affix files the binary files are made from, the script that
converts them, and a README for each language with its authors and its licence. The licences named
there are, by language, permissive (BSD style, MIT, Apache 2.0, CC BY), LGPL, MPL, GPL or a choice
of these; LICENSE and the COPYING files beside this notice are their texts.

Every copy may be passed on under the same terms.
`;

async function collect(out) {
  fs.mkdirSync(out); // A folder that exists is refused: what it holds would be published.
  const work = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), "dictionaries-work-"));
  const unpack = (archive, bytes, ...args) => {
    const dir = path.join(work, archive);
    fs.mkdirSync(dir);
    const file = path.join(work, `${archive}.download`);
    fs.writeFileSync(file, bytes);
    if (args[0] === "unzip") execFileSync("unzip", ["-q", file, "-d", dir]);
    else execFileSync("tar", ["-xzf", file, "-C", dir]);
    return dir;
  };

  const { version, integrity } = lockedElectron();
  const pkg = await download(`https://registry.npmjs.org/electron/-/electron-${version}.tgz`);
  expectHash("the electron package", createHash("sha512").update(pkg).digest("base64"), integrity);
  const checksums = JSON.parse(
    fs.readFileSync(path.join(unpack("package", pkg), "package/checksums.json"), "utf8"),
  );
  const zip = await download(
    `https://github.com/electron/electron/releases/download/v${version}/hunspell_dictionaries.zip`,
  );
  expectHash("hunspell_dictionaries.zip", sha256(zip), checksums["hunspell_dictionaries.zip"]);
  const built = unpack("built", zip, "unzip");

  const chromium = found(
    await text(`https://raw.githubusercontent.com/electron/electron/v${version}/DEPS`),
    /'chromium_version':\s*'([\d.]+)'/,
    "the Chromium version",
  );
  const commit = found(
    await gitiles(`https://chromium.googlesource.com/chromium/src/+/refs/tags/${chromium}/DEPS`),
    /hunspell_dictionaries\.git'\s*\+\s*'@'\s*\+\s*'([0-9a-f]{40})'/,
    "the dictionaries' source commit",
  );
  const source = unpack("source", await download(`${SOURCE_REPO}/+archive/${commit}.tar.gz`));

  const sums = [];
  const dictionaries = filesIn(built).filter((name) => name.endsWith(".bdic"));
  if (dictionaries.length === 0) throw new Error("hunspell_dictionaries.zip has no dictionaries");
  for (const name of dictionaries) {
    const bytes = fs.readFileSync(path.join(built, name));
    expectHash(name, sha256(bytes), sha256(fs.readFileSync(path.join(source, name))));
    fs.writeFileSync(path.join(out, name.toLowerCase()), bytes);
    sums.push(`${sha256(bytes)}  ${name.toLowerCase()}\n`);
  }

  const beside = path.join(out, "source", commit);
  fs.mkdirSync(beside, { recursive: true });
  fs.writeFileSync(path.join(beside, "NOTICE.txt"), NOTICE(commit));
  const sources = filesIn(source).filter((name) => !name.endsWith(".bdic"));
  for (const name of sources.filter((name) => /^(LICENSE|COPYING)/.test(name))) {
    fs.copyFileSync(path.join(source, name), path.join(beside, name));
  }
  // The same bytes every time it is made, so publishing again finds them in place.
  const list = path.join(work, "source.list");
  fs.writeFileSync(list, sources.join("\n") + "\n");
  execFileSync("tar", [
    ...["--format=ustar", "--mtime=@0", "--owner=0", "--group=0", "--numeric-owner"],
    ...["--mode=a=r,u+w", "-cf", path.resolve(beside, "source.tar"), "-C", source, "-T", list],
  ]);

  fs.writeFileSync(path.join(out, `electron-${version}.sha256`), sums.sort().join(""));
  fs.rmSync(work, { recursive: true });
  console.log(`${dictionaries.length} dictionaries of Electron ${version}, source ${commit}`);
}

async function check() {
  const { version } = lockedElectron();
  const url = `${PUBLIC_ROOT}/electron-${version}.sha256`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (res.ok) {
    console.log(`The spell-check dictionaries of Electron ${version} are published.`);
    return;
  }
  console.log(
    `::warning title=Spell-check dictionaries::Those of Electron ${version} are not published (${url} answered ${res.status}): the desktop app has no spell check for a language whose file is missing. Run the "Publish spell-check dictionaries" workflow.`,
  );
  process.exitCode = 1;
}

const [command, out] = process.argv.slice(2);
if (command === "collect" && out !== undefined) await collect(out);
else if (command === "check") await check();
else {
  console.error("usage: spellcheck-dictionaries.mjs collect <new-dir> | check");
  process.exitCode = 2;
}
