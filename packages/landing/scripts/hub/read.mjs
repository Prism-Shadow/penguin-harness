/**
 * Readers for the site's Plugins, Benchmarks and Leaderboards pages. They read the source files
 * where they live — this repository's `plugins/` and a checkout of penguin-harness-benchmark
 * (see source.mjs) — at build time, and hand the pages plain records; nothing is copied into
 * this package.
 *
 * File formats: plugins follow the plugin package (RFC-0003: npm's `package.json`, and the
 * contributions its built `ifaces.json` carries), benchmarks
 * `benchmark_config.toml` / `task_config.toml` with their statement and rubric, plus the optional
 * task files in the repository named by `data_url` (RFC-0001), experiments `meta_info.yaml`, `<phase>/summary.yaml`
 * and `<phase>/attempt-<n>.yaml` (RFC-0002), and leaderboards one `leaderboard.yaml` (RFC-0005).
 * A file that breaks its format fails the build: a page silently missing a benchmark is worse
 * than a deploy that waits for the source to be fixed. Only what is `published` is shown: a
 * benchmark or leaderboard still in review (`draft`) is read past.
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";
import { readPluginIcon } from "./icon.mjs";
import { readLibraryEntries } from "./plugin-table.mjs";
import { externalDataRepo } from "./source.mjs";

export const PLUGINS_SOURCE = "https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins";
export const BENCHMARK_SOURCE = "https://github.com/Prism-Shadow/penguin-harness-benchmark";

const ID = /^[A-Za-z0-9-]+$/;
/** The points a hook package's commands run at, as its `hooks` contribution names them. */
const HOOK_POINTS = ["stop", "pre_tool_use", "user_prompt"];
/** The most data files one task lists; the folder link shows the rest. */
const MAX_TASK_FILES = 200;

/** Sub-directories of `dir` in name order; none when `dir` does not exist. */
function subdirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

const readText = (file) => readFileSync(file, "utf8");
const optionalText = (file) => (existsSync(file) ? readText(file) : undefined);

// Only regular files from a data repository can supply text for the page.
const dataText = (file) =>
  lstatSync(file, { throwIfNoEntry: false })?.isFile() ? readText(file) : undefined;

function fail(file, message) {
  throw new Error(`${file}: ${message}`);
}

function requireText(record, key, file) {
  const value = record[key];
  if (typeof value !== "string" || value.trim() === "") fail(file, `${key} is required`);
  return value;
}

function optionalString(value) {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function stringList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

/** `{ name, homepage? }` from an RFC author table or npm's `author` (a string or `{ name, url }`). */
export function readAuthor(value) {
  if (typeof value === "string") {
    const match = /^([^<(]+?)\s*(?:<[^>]*>)?\s*(?:\(([^)]+)\))?$/.exec(value.trim());
    const name = match?.[1]?.trim();
    if (!name) return undefined;
    return match[2] ? { name, homepage: match[2] } : { name };
  }
  if (value && typeof value === "object" && typeof value.name === "string") {
    const homepage = optionalString(value.homepage) ?? optionalString(value.url);
    return homepage ? { name: value.name, homepage } : { name: value.name };
  }
  return undefined;
}

/** The YAML frontmatter of a Markdown file, or `{}` when it has none. */
function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const parsed = parseYaml(match[1]);
  return parsed && typeof parsed === "object" ? parsed : {};
}

/** A dated version, `YYYY.MM.DD.N` (the UTC day, then that day's sequence number). */
const DATED_VERSION = /^(\d{4})\.(0[1-9]|1[0-2])\.(0[1-9]|[12]\d|3[01])\.\d+$/;

/**
 * The newest day among `versions`, as an ISO date (`YYYY-MM-DD`); undefined when none of them is
 * a dated version. A plain semver (`1.0.0`, a hook package's `1`) says nothing about when.
 */
function newestDay(versions) {
  let newest;
  for (const version of versions) {
    const match = typeof version === "string" ? DATED_VERSION.exec(version) : null;
    if (!match) continue;
    const day = `${match[1]}-${match[2]}-${match[3]}`;
    if (newest === undefined || day > newest) newest = day;
  }
  return newest;
}

/** A Workbench's own `penguin.version`, from the package.json in its folder. */
function workbenchVersion(dir, workbench) {
  if (typeof workbench.path !== "string") return undefined;
  const file = join(dir, workbench.path, "package.json");
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readText(file))?.penguin?.version;
  } catch {
    return undefined;
  }
}

/**
 * Every plugin package under `pluginsDir` (one directory per package): its npm fields from
 * `package.json`, and what it declares for the library — card, Skills, hook package, Workbenches —
 * from its built `ifaces.json` (plugin-table.mjs). `updated` is the newest day among its parts'
 * dated versions (`newestDay`), absent when none is dated.
 */
export function readPlugins(pluginsDir, externalPlugins = []) {
  const plugins = [];
  const sources = subdirs(pluginsDir).map((name) => ({
    dir: join(pluginsDir, name),
    sourceUrl: `${PLUGINS_SOURCE}/${name}`,
  }));
  for (const { dir, sourceUrl } of [...sources, ...externalPlugins]) {
    const file = join(dir, "package.json");
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(readText(file));
    const packageName = requireText(pkg, "name", file);
    const id = packageName.replace(/^@[^/]+\//, "");
    if (!ID.test(id)) fail(file, `plugin id "${id}" may hold only letters, digits and "-"`);
    const description = optionalString(pkg.description);
    if (description === undefined) fail(file, "a description is required");
    const { card = {}, skills, hooks = {}, workbenches } = readLibraryEntries(dir);
    const quickStart = card.quickStart;
    const skillFiles = skills
      .filter((skill) => typeof skill.path === "string")
      .map((skill) => ({ name: skill.name, skillFile: join(dir, skill.path, "SKILL.md") }))
      .filter(({ skillFile }) => existsSync(skillFile))
      .map(({ name, skillFile }) => ({ name, meta: frontmatter(readText(skillFile)) }));
    // The only ordering signal besides curation: when the plugin's parts last changed.
    const updated = newestDay([
      ...skillFiles.map(({ meta }) => meta.version),
      hooks.version,
      ...workbenches.map((workbench) => workbenchVersion(dir, workbench)),
    ]);
    plugins.push({
      id,
      packageName,
      title: optionalString(card.title) ?? id,
      titleZh: optionalString(card.titleZh),
      description,
      descriptionZh: optionalString(card.descriptionZh),
      short: optionalString(card.shortDescription) ?? description,
      shortZh: optionalString(card.shortDescriptionZh),
      category: optionalString(card.category) ?? "other",
      version: requireText(pkg, "version", file),
      license: optionalString(pkg.license),
      author: readAuthor(pkg.author),
      preinstall: card.preinstall !== false,
      icon: readPluginIcon(dir, optionalString(card.icon)),
      references: stringList(card.references),
      quickStart:
        quickStart && typeof quickStart.prompt === "string"
          ? {
              prompt: quickStart.prompt,
              promptZh: optionalString(quickStart.promptZh),
              skills: stringList(quickStart.skills),
            }
          : undefined,
      skills: skillFiles.map(({ name, meta }) => ({
        name: optionalString(meta.name) ?? name,
        description: optionalString(meta.short_description) ?? optionalString(meta.description),
        descriptionZh: optionalString(meta.short_description_zh),
      })),
      hooks: Object.keys(hooks).filter(
        (key) => HOOK_POINTS.includes(key) && Array.isArray(hooks[key]),
      ),
      workbenches: workbenches
        .map((workbench) => workbench.name)
        .filter((name) => typeof name === "string"),
      readme: optionalText(join(dir, "README.md")),
      sourceUrl,
      ...(updated !== undefined ? { updated } : {}),
    });
  }
  return plugins;
}

/**
 * A task's folder under the package's tasks directory: the one its statement links to, else the
 * task id without its `CASE-NNN-` prefix, when that folder has files.
 */
function taskDataName(prefix, taskId, statement, folders) {
  const linked = new RegExp(`/${prefix}tasks/([^/\\s)#?]+)`).exec(statement)?.[1];
  for (const name of [linked, taskId.replace(/^CASE-\d+-/, ""), taskId]) {
    if (name && folders.has(name)) return name;
  }
  return undefined;
}

/**
 * The top level of a data folder from its file paths: each file, and each directory with the
 * number of files under it; directories first, then by name.
 */
function dataEntries(paths) {
  const entries = new Map();
  for (const path of paths) {
    const [head, ...rest] = path.split("/");
    const entry = entries.get(head) ?? { name: head, dir: rest.length > 0, files: 0 };
    entry.files += 1;
    entries.set(head, entry);
  }
  return [...entries.values()].sort(
    (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name),
  );
}

/**
 * Every Benchmark package under `<repo>/packages`, its tasks included. `dataFiles` lists the
 * repository's files under `data/` (paths from the repository root): a checkout carries only the
 * small text files, so the listing comes from git rather than the disk.
 */
export function readBenchmarks(repo, dataFiles = []) {
  const root = join(repo, "packages");
  const benchmarks = [];
  const sources = new Map([
    [BENCHMARK_SOURCE, { root: repo, tree: `${BENCHMARK_SOURCE}/tree/main`, files: dataFiles }],
  ]);
  for (const dirName of subdirs(root)) {
    const dir = join(root, dirName);
    const file = join(dir, "benchmark_config.toml");
    if (!existsSync(file)) continue;
    const config = parseToml(readText(file));
    if (config.id !== dirName) fail(file, `id "${config.id}" does not match its directory`);
    if (requireText(config, "status", file) !== "published") continue;
    const author = readAuthor(config.author);
    if (author === undefined) fail(file, "[author] name is required");
    const dataUrl = optionalString(config.data_url)?.trim();
    const repository = dataUrl ?? BENCHMARK_SOURCE;
    if (!sources.has(repository)) sources.set(repository, externalDataRepo(repo, repository));
    const source = sources.get(repository);
    const files = source?.files ?? [];
    const legacyPrefix = `data/${dirName}/`;
    const dataPrefix = dataUrl
      ? ([`${dirName}/`, legacyPrefix].find((prefix) =>
          files.some((path) => path.startsWith(`${prefix}tasks/`)),
        ) ?? "")
      : legacyPrefix;
    const ownData = files.filter((path) => path.startsWith(dataPrefix));
    const taskFolders = new Map();
    for (const path of ownData) {
      const match = /^tasks\/([^/]+)\/(.+)$/.exec(path.slice(dataPrefix.length));
      if (match) taskFolders.set(match[1], [...(taskFolders.get(match[1]) ?? []), match[2]]);
    }
    const tasks = subdirs(dir)
      .filter((name) => existsSync(join(dir, name, "task_config.toml")))
      .map((name) => {
        const taskFile = join(dir, name, "task_config.toml");
        const task = parseToml(readText(taskFile));
        if (task.id !== name) fail(taskFile, `id "${task.id}" does not match its directory`);
        const budget = task.budget && typeof task.budget === "object" ? task.budget : {};
        const statement = optionalText(join(dir, name, "statement", "README.md")) ?? "";
        const dataName = taskDataName(dataPrefix, name, statement, taskFolders);
        return {
          id: name,
          title: requireText(task, "title", taskFile),
          titleZh: optionalString(task.title_zh),
          description: requireText(task, "description", taskFile),
          descriptionZh: optionalString(task.description_zh),
          budget: Object.fromEntries(
            ["timeout", "cpus", "ram", "disk", "gpus"]
              .filter((key) => typeof budget[key] === "number")
              .map((key) => [key, budget[key]]),
          ),
          statement,
          rubric: optionalText(join(dir, name, "rubric", "README.md")) ?? "",
          data: dataName
            ? {
                url: `${source.tree}/${dataPrefix}tasks/${dataName}`,
                instruction: dataText(
                  join(source.root, dataPrefix, "tasks", dataName, "instruction.md"),
                ),
                files: taskFolders.get(dataName).sort().slice(0, MAX_TASK_FILES),
                fileCount: taskFolders.get(dataName).length,
              }
            : undefined,
        };
      });
    const listed = dataUrl ? files : ownData.map((path) => path.slice(dataPrefix.length));
    const listingPrefix = dataUrl ? "" : dataPrefix;
    benchmarks.push({
      id: dirName,
      title: requireText(config, "title", file),
      titleZh: optionalString(config.title_zh),
      description: requireText(config, "description", file),
      descriptionZh: optionalString(config.description_zh),
      version: requireText(config, "version", file),
      lastUpdate: requireText(config, "last_update", file),
      status: requireText(config, "status", file),
      author,
      references: stringList(config.references),
      dataUrl: dataUrl && /^https?:\/\//i.test(dataUrl) ? dataUrl : undefined,
      tasks,
      data:
        listed.length > 0
          ? {
              url: listingPrefix ? `${source.tree}/${listingPrefix.slice(0, -1)}` : source.tree,
              readme: dataText(join(source.root, listingPrefix, "README.md")),
              fileCount: listed.length,
              entries: dataEntries(listed),
            }
          : undefined,
      sourceUrl: `${BENCHMARK_SOURCE}/tree/main/packages/${dirName}`,
    });
  }
  return benchmarks;
}

/** An experiment's folder, filed under its leaderboard (RFC-0002). */
function experimentDir(repo, leaderboardId, experimentId) {
  const dir = join(repo, "experiments", leaderboardId, experimentId);
  return existsSync(join(dir, "meta_info.yaml")) ? dir : undefined;
}

function readYaml(file) {
  if (!existsSync(file)) fail(file, "missing");
  return parseYaml(readText(file));
}

/** One experiment phase: the experiment's meta, the phase summary and its attempts in order. */
function readPhase(repo, leaderboardId, experimentId, phase, cache, file) {
  const key = `${experimentId}/${phase}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const dir = experimentDir(repo, leaderboardId, experimentId);
  if (dir === undefined) fail(file, `experiment "${experimentId}" not found`);
  const meta = readYaml(join(dir, "meta_info.yaml"));
  const summary = readYaml(join(dir, phase, "summary.yaml"));
  const attempts = [];
  for (let n = 1; existsSync(join(dir, phase, `attempt-${n}.yaml`)); n += 1) {
    const records = readYaml(join(dir, phase, `attempt-${n}.yaml`));
    attempts.push(Array.isArray(records) ? records : []);
  }
  const path = relative(repo, dir).split(sep).join("/");
  const value = { meta, summary, attempts, url: `${BENCHMARK_SOURCE}/tree/main/${path}` };
  cache.set(key, value);
  return value;
}

/** The phase's benchmarks: `test` reads test_data, `train-N` training_data, `val-N` validation_data. */
function phaseBenchmarks(meta, phase) {
  if (phase === "test") return stringList(meta.test_data);
  if (phase.startsWith("train-")) return stringList(meta.training_data);
  if (phase.startsWith("val-")) return stringList(meta.validation_data);
  return [];
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function sampleStd(values) {
  if (values.length < 2) return null;
  const avg = mean(values);
  return Math.sqrt(values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (values.length - 1));
}

const finite = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * Weights of a linear op over `count` arguments, or null for `div`. `weighted_mean` takes its
 * weights from the expression's `weights` list, normalised to sum to one.
 */
function linearWeights(expr, count, file) {
  switch (expr.op) {
    case "mean":
      return Array(count).fill(1 / count);
    case "sum":
      return Array(count).fill(1);
    case "sub":
      if (count !== 2) fail(file, "sub takes two args");
      return [1, -1];
    case "weighted_mean": {
      const weights = expr.weights;
      if (!Array.isArray(weights) || weights.length !== count || !weights.every(finite)) {
        fail(file, "weighted_mean needs one numeric weight per arg (weights)");
      }
      const total = weights.reduce((sum, w) => sum + w, 0);
      return weights.map((w) => w / total);
    }
    case "div":
      if (count !== 2) fail(file, "div takes two args");
      return null;
    default:
      fail(file, `unknown op "${expr.op}"`);
  }
}

/**
 * Evaluate one value: a leaf `{ experiment_id, phase, metric }` (metric defaults to score_mean) or
 * `{ op, args }`. `value` follows the op over the leaves' summary metrics. `series` is the
 * per-attempt composite Y_j when every leaf is a score with the same number of attempts;
 * `variance` is the composite's variance from each leaf's score_std, taken as independent. RFC-0005
 * gives both standard deviations; the attempts one is preferred (see `entryFor`).
 */
function evaluate(expr, ctx) {
  if (expr && typeof expr === "object" && "experiment_id" in expr) {
    const phase = optionalString(expr.phase) ?? "test";
    const metric = optionalString(expr.metric) ?? "score_mean";
    const read = readPhase(
      ctx.repo,
      ctx.leaderboardId,
      expr.experiment_id,
      phase,
      ctx.cache,
      ctx.file,
    );
    const value = read.summary[metric];
    if (!finite(value)) fail(ctx.file, `${expr.experiment_id}/${phase}: ${metric} is not a number`);
    const score = metric === "score_mean";
    return {
      value,
      series:
        score && read.attempts.length > 0
          ? read.attempts.map((records) => mean(records.map((record) => Number(record.score))))
          : null,
      variance: score && finite(read.summary.score_std) ? read.summary.score_std ** 2 : null,
      leaves: [{ experimentId: expr.experiment_id, phase, metric, ...read }],
    };
  }
  if (!expr || typeof expr !== "object" || !Array.isArray(expr.args) || expr.args.length === 0) {
    fail(ctx.file, "a value is a leaf { experiment_id, phase, metric } or { op, args }");
  }
  const parts = expr.args.map((arg) => evaluate(arg, ctx));
  const weights = linearWeights(expr, parts.length, ctx.file);
  const combine = (values) =>
    weights === null
      ? values[0] / values[1]
      : values.reduce((sum, value, i) => sum + weights[i] * value, 0);
  const n = parts[0].series?.length ?? 0;
  const aligned = n > 0 && parts.every((part) => part.series?.length === n);
  return {
    value: combine(parts.map((part) => part.value)),
    series: aligned
      ? Array.from({ length: n }, (_, j) => combine(parts.map((part) => part.series[j])))
      : null,
    variance:
      weights !== null && parts.every((part) => part.variance !== null)
        ? parts.reduce((total, part, i) => total + weights[i] ** 2 * part.variance, 0)
        : null,
    leaves: parts.flatMap((part) => part.leaves),
  };
}

const sum = (values) => values.reduce((total, value) => total + (finite(value) ? value : 0), 0);
const distinct = (values) => [...new Set(values.filter((value) => value !== ""))];
const metaText = (value) => (value === undefined || value === null ? "" : String(value));

/**
 * The std an entry shows: across the attempts' composites when every experiment ran the same
 * number of attempts (two or more), else composed from each experiment's score_std.
 */
function entryStd(series, variance) {
  const fromAttempts = series !== null ? sampleStd(series) : null;
  if (fromAttempts !== null) return { std: fromAttempts, stdFrom: "attempts" };
  if (variance !== null) return { std: Math.sqrt(variance), stdFrom: "experiments" };
  return { std: null, stdFrom: null };
}

/** One leaderboard entry, named by the (harness, model, algorithm, phase) its leaves share. */
function entryFor(expr, ctx) {
  const { value, series, variance, leaves } = evaluate(expr, ctx);
  const first = leaves[0];
  const identity = (leaf) =>
    [leaf.meta.harness_name, leaf.meta.model_name, leaf.meta.algorithm ?? "", leaf.phase].join(
      "\n",
    );
  if (!leaves.every((leaf) => identity(leaf) === identity(first))) {
    fail(ctx.file, "the experiments of one value must share harness, model, algorithm and phase");
  }
  const tokens = (leaf) => sum([leaf.summary.n_input_tokens, leaf.summary.n_output_tokens]);
  return {
    key: identity(first).replaceAll("\n", "|"),
    harness: String(first.meta.harness_name),
    harnessVersion: distinct(leaves.map((leaf) => metaText(leaf.meta.harness_version))).join(", "),
    model: String(first.meta.model_name),
    provider: optionalString(first.meta.model_provider),
    thinking: distinct(leaves.map((leaf) => metaText(leaf.meta.thinking_level))).join(", "),
    algorithm: optionalString(first.meta.algorithm) ?? null,
    phase: first.phase,
    op: typeof expr.op === "string" ? expr.op : null,
    value,
    ...entryStd(series, variance),
    attempts: series?.length ?? 0,
    cost: sum(leaves.map((leaf) => leaf.summary.cost)),
    durationMs: sum(leaves.map((leaf) => leaf.summary.duration_ms)),
    tokens: sum(leaves.map(tokens)),
    submitted:
      leaves
        .map((leaf) => metaText(leaf.meta.submit_time))
        .sort()
        .at(-1) ?? "",
    author: readAuthor(first.meta.author),
    references: distinct(leaves.flatMap((leaf) => stringList(leaf.meta.references))),
    parts: leaves.map((leaf) => ({
      experimentId: leaf.experimentId,
      url: leaf.url,
      phase: leaf.phase,
      metric: leaf.metric,
      value: leaf.summary[leaf.metric],
      scoreStd: finite(leaf.summary.score_std) ? leaf.summary.score_std : null,
      attempts: finite(leaf.summary.n_attempt) ? leaf.summary.n_attempt : leaf.attempts.length,
      cost: finite(leaf.summary.cost) ? leaf.summary.cost : 0,
      durationMs: finite(leaf.summary.duration_ms) ? leaf.summary.duration_ms : 0,
      inputTokens: sum([leaf.summary.n_input_tokens]),
      cacheTokens: sum([leaf.summary.n_cache_tokens]),
      outputTokens: sum([leaf.summary.n_output_tokens]),
      finished: metaText(leaf.summary.time),
      benchmarks: phaseBenchmarks(leaf.meta, leaf.phase),
      harnessVersion: metaText(leaf.meta.harness_version),
      ...(leaf.meta.harness_setting && typeof leaf.meta.harness_setting === "object"
        ? { harnessSetting: leaf.meta.harness_setting }
        : {}),
    })),
    leaves,
  };
}

/**
 * The per-task grid: the tasks the entries' attempts scored (a training step can score several
 * tasks as one record), in benchmark and task order, and per entry one list of attempt scores
 * per task (empty where the entry has no record of that task).
 */
function waffle(entries) {
  const tasks = new Map();
  const rows = entries.map((entry) => {
    const scores = new Map();
    for (const leaf of entry.leaves) {
      for (const records of leaf.attempts) {
        for (const record of records) {
          const source = Array.isArray(record.source) ? record.source : [];
          const task = {
            benchmarkId: String(source[0]?.benchmark_id ?? ""),
            taskIds: source.map((item) => String(item.task_id)),
          };
          const key = `${task.benchmarkId}/${task.taskIds.join("+")}`;
          if (!tasks.has(key)) tasks.set(key, task);
          scores.set(key, [...(scores.get(key) ?? []), Number(record.score)]);
        }
      }
    }
    return { key: entry.key, scores };
  });
  const keys = [...tasks.keys()].sort((a, b) => a.localeCompare(b));
  return {
    tasks: keys.map((key) => tasks.get(key)),
    rows: rows.map((row) => ({
      key: row.key,
      scores: keys.map((key) => row.scores.get(key) ?? []),
    })),
  };
}

const publicEntry = ({ leaves, ...entry }) => entry;

/** Public comparison data kept alongside (and separate from) RFC-0002 experiments. */
function readComparison(directory, entries) {
  const file = join(directory, "comparison.json");
  if (!existsSync(file)) return undefined;
  const data = JSON.parse(readText(file));
  const model = requireText(data, "model", file);
  const effort = requireText(data, "effort", file);
  if (
    !Number.isSafeInteger(data.taskCount) ||
    data.taskCount < 1 ||
    !Number.isSafeInteger(data.rounds) ||
    data.rounds < 1 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.snapshot)
  ) {
    fail(file, "comparison requires a date, task count and number of rounds");
  }
  const links = Object.fromEntries(
    ["sourceUrl", "evidenceUrl", "candidateUrl"].map((key) => {
      const url = requireText(data, key, file);
      if (new URL(url).protocol !== "https:") fail(file, key + " must use HTTPS");
      return [key, url];
    }),
  );
  const { submissionComparison } = data;
  if (
    submissionComparison !== undefined &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(submissionComparison?.date) ||
      !Number.isSafeInteger(submissionComparison.rank) ||
      submissionComparison.rank < 1)
  ) {
    fail(file, "invalid original submission comparison");
  }
  if (!Array.isArray(data.rows) || data.rows.length === 0)
    fail(file, "comparison rows are required");
  const ids = new Set();
  const rows = data.rows.map((row) => {
    const id = requireText(row, "id", file);
    const name = requireText(row, "name", file);
    const version = requireText(row, "version", file);
    const { passed, trials, meanCostUsd, costTrials, candidate } = row;
    if (
      ids.has(id) ||
      !Number.isSafeInteger(passed) ||
      passed < 0 ||
      trials !== data.taskCount * data.rounds ||
      passed > trials ||
      !Number.isSafeInteger(costTrials) ||
      costTrials < 0 ||
      costTrials > trials ||
      (costTrials === 0 ? meanCostUsd !== null : !finite(meanCostUsd) || meanCostUsd < 0)
    ) {
      fail(file, "invalid comparison row for " + id);
    }
    ids.add(id);
    if (
      candidate === true &&
      !entries.some(
        (entry) =>
          entry.harness === name &&
          entry.harnessVersion === version &&
          entry.model === model &&
          entry.thinking === effort &&
          entry.attempts === data.rounds &&
          Math.abs(entry.value - (100 * passed) / trials) < 1e-6,
      )
    ) {
      fail(file, "comparison candidate does not match its RFC-0002 record: " + id);
    }
    return {
      id,
      name,
      version,
      passed,
      trials,
      meanCostUsd: costTrials === trials ? meanCostUsd : null,
      costTrials,
      candidate: candidate === true,
    };
  });

  return {
    ...links,
    model,
    effort,
    taskCount: data.taskCount,
    rounds: data.rounds,
    snapshot: data.snapshot,
    submissionComparison,
    rows,
  };
}

/** Every published leaderboard under `<repo>/leaderboards`, one `leaderboard.yaml` each. */
export function readLeaderboards(repo, comparisonRoot) {
  const root = join(repo, "leaderboards");
  const cache = new Map();
  const leaderboards = [];
  for (const dirName of subdirs(root)) {
    const file = join(root, dirName, "leaderboard.yaml");
    if (!existsSync(file)) continue;
    const config = readYaml(file);
    if (config?.leaderboard_id !== dirName) {
      fail(file, "leaderboard_id does not match its directory");
    }
    if (!ID.test(dirName)) fail(file, 'leaderboard_id may hold only letters, digits and "-"');
    if (requireText(config, "status", file) !== "published") continue;
    const author = readAuthor(config.author);
    if (author === undefined) fail(file, "author.name is required");
    if (!Array.isArray(config.values) || config.values.length === 0) {
      fail(file, "values is required");
    }
    const ctx = { repo, leaderboardId: dirName, cache, file };
    const entries = config.values.map((value) => entryFor(value, ctx));
    const comparison = comparisonRoot
      ? readComparison(join(comparisonRoot, dirName), entries)
      : undefined;
    leaderboards.push({
      ...(comparison && { comparison }),
      id: dirName,
      title: requireText(config, "title", file),
      titleZh: optionalString(config.title_zh),
      author,
      entries: entries.map(publicEntry),
      waffle: waffle(entries),
      benchmarks: distinct(
        entries.flatMap((entry) => entry.parts.flatMap((part) => part.benchmarks)),
      ).sort(),
      updated:
        entries
          .map((entry) => entry.submitted)
          .sort()
          .at(-1) ?? "",
      sourceUrl: `${BENCHMARK_SOURCE}/blob/main/leaderboards/${dirName}/leaderboard.yaml`,
      experimentsUrl: `${BENCHMARK_SOURCE}/tree/main/experiments/${dirName}`,
    });
  }
  return leaderboards;
}
