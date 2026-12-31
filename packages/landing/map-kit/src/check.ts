/**
 * What is wrong with a map, and what the project lacks. A problem is to be corrected in
 * `map.json` before the page is built; a gap is a result, and the page shows it as missing.
 */
import fs from "node:fs";
import path from "node:path";
import { ICONS } from "../../../ui/src/components/icons/icons";
import { METRICS } from "../../src/lib/map/metrics";
import { isIn, ownerOf, PLACES, plain, READERS } from "./input";
import type { Language, MapInput, Owned, Place, Reader, Words } from "./input";
import { typed } from "./measure";
import type { Measured } from "./measure";

export interface Findings {
  problems: string[];
  gaps: string[];
}

/** Longest texts, in columns: a Chinese character takes two. */
const LONGEST = {
  name: 24,
  lead: 90,
  core: 24,
  loop: 14,
  layer: 24,
  sideLink: 7,
  link: 20,
  line: 60,
  /** A word, and a whole name, of a module beside the core. */
  sideWord: 11,
  sideTitle: 22,
  plugins: 24,
  plugin: 28,
  group: 20,
  when: 16,
  relation: 14,
  scenario: 34,
  scenarioLine: 60,
  metric: 20,
  unit: 10,
  download: 26,
} as const;

/** What a row of modules has room for, and what a module takes of it, in the pixels of the board. */
const ROW = { across: 1340, inside: 884, card: 69, column: 7.7 } as const;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const columns = (text: string): number =>
  [...text].reduce((all, letter) => all + (letter > "\u2e80" ? 2 : 1), 0);

const READER: Record<Reader, string> = {
  person: "a person who uses it",
  developer: "an Agent that changes it",
  agent: "an Agent that uses it",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The anchor that a heading makes, as GitHub does. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

function hasSection(text: string, section: string): boolean {
  if (text.includes(`id="${section}"`) || text.includes(`name="${section}"`)) return true;
  const wanted = section.toLowerCase();
  return [...text.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)].some(
    ([, heading]) => anchorOf(heading!) === wanted || heading!.toLowerCase() === wanted,
  );
}

export function check(root: string, input: MapInput, measured: Measured): Findings {
  const problems: string[] = [];
  const gaps: string[] = [];
  /** What is missing -> where. */
  const missing = new Map<string, string[]>();
  const lacks = (what: string, where: string) =>
    missing.set(what, [...(missing.get(what) ?? []), where]);

  const list = (where: string, value: unknown): unknown[] => {
    if (Array.isArray(value)) return value;
    if (value !== undefined && value !== null) problems.push(`${where}: write a list, \`[ … ]\`.`);
    return [];
  };

  // The shape first: the rest of the check and the page rely on it.
  const languages = list("languages", input.languages).filter(
    (one): one is Language => one === "zh" || one === "en",
  );
  if (languages.length === 0) problems.push('languages: write ["en"], ["zh"] or ["zh", "en"].');
  const words = (where: string, value: unknown, most: number): value is Words => {
    const texts = isObject(value)
      ? languages.map((language) => [language, value[language]] as const)
      : [["", value] as const];
    let good = true;
    for (const [language, text] of texts) {
      const at = language === "" ? where : `${where}.${language}`;
      if (typeof text !== "string" || text.trim() === "") problems.push(`${at}: write a text.`);
      else if (columns(text) > most)
        problems.push(
          `${at}: "${text}" takes ${columns(text)} columns, and there is room for ${most}. Say it shorter.`,
        );
      else continue;
      good = false;
    }
    if (
      languages.length > 1 &&
      typeof value === "string" &&
      /\p{L}{2,}\s+\p{L}|\p{Script=Han}/u.test(value)
    )
      problems.push(`${where}: the page has two languages, so write { "zh": "…", "en": "…" }.`);
    return good;
  };
  for (const [name, value] of Object.entries({ project: input.project, core: input.core }))
    if (!isObject(value)) problems.push(`${name}: it is missing. See the example in the guide.`);
  if (problems.length > 0) return { problems, gaps };

  const isThere = (place: string) => measured.files.some((file) => isIn(file, plain(place)));
  const code = (where: string, value: unknown): string[] => {
    const places = list(where, value).map(String);
    for (const place of places)
      if (!isThere(place))
        problems.push(`${where}: ${place} is not among the files git tracks. Correct the path.`);
      else if (![...measured.lines.keys()].some((file) => isIn(file, plain(place))))
        problems.push(
          `${where}: ${place} holds no code that is counted (see \`measure\` for what is left out).`,
        );
    return places;
  };
  const commandOf = (command: string) =>
    (input.cli ?? []).some(({ name }) => measured.commands.has(typed(name, command)));
  const commands = (where: string, value: unknown) => {
    for (const command of list(where, value).map(String))
      if (!commandOf(command))
        problems.push(
          `${where}: the command \`${command}\` is not in \`cli\`, or its help does not work.`,
        );
  };
  const texts = (where: string, value: unknown) => {
    for (const file of list(where, value).map(String))
      if (!measured.texts.has(plain(file)))
        problems.push(`${where}: ${file} is not in \`skills\` or \`always\`.`);
  };
  /** What it has in the other trees. */
  const belongings = (where: string, owned: Owned) => {
    for (const place of list(`${where}.data`, owned.data).map((one) => plain(String(one))))
      if (measured.data && ![...measured.data.bytes.keys()].some((file) => isIn(file, place)))
        problems.push(
          `${where}.data: ${place} is not in the data folder. Names that are ids are written <id>.`,
        );
    commands(`${where}.commands`, owned.commands);
    texts(`${where}.skills`, owned.skills);
  };
  const icon = (where: string, value: unknown) => {
    if (value !== undefined && !(String(value) in ICONS))
      problems.push(
        `${where}: there is no icon "${value}". Take one of those \`map-kit.mjs icons\` lists.`,
      );
  };
  /** A document, or a line of code. */
  const document = (where: string, value: unknown) => {
    if (typeof value !== "string" || value === "")
      return problems.push(`${where}: write a path, or null where there is none.`);
    if (/^https?:\/\//.test(value)) return;
    const [file = "", section] = value.split("#");
    const whole = path.join(root, file);
    if (!fs.existsSync(whole))
      return problems.push(`${where}: ${file} does not exist. Correct it, or write null.`);
    if (section === undefined || !fs.statSync(whole).isFile()) return;
    const text = fs.readFileSync(whole, "utf8");
    const line = /^L(\d+)$/.exec(section)?.[1];
    if (line ? Number(line) > text.split("\n").length : !hasSection(text, section))
      problems.push(`${where}: ${file} has no ${line ? `line ${line}` : `section "${section}"`}.`);
  };

  const { project, core } = input;
  words("project.name", project.name, LONGEST.name);
  words("project.lead", project.lead, LONGEST.lead);
  words("core.title", core.title, LONGEST.core);
  const loop = list("core.loop", core.loop);
  if (loop.length !== 0 && loop.length !== 3)
    problems.push("core.loop: write the three steps the core repeats, or leave it out.");
  loop.forEach((step, at) => words(`core.loop[${at}]`, step, LONGEST.loop));
  if (code("core.code", core.code).length === 0)
    problems.push("core.code: name the code of the core.");
  belongings("core", core);

  // The layers and their modules.
  const layers = list("layers", input.layers) as MapInput["layers"];
  const ids = new Set<string>();
  const taken = new Map(
    list("core.code", core.code).map((place) => [plain(String(place)), "core"]),
  );
  const stands = new Set<Place>();
  for (const [at, layer] of layers.entries()) {
    const where = `layers[${at}]`;
    if (!PLACES.includes(layer.place)) {
      problems.push(`${where}.place: write one of ${PLACES.join(", ")}.`);
      continue;
    }
    if (stands.has(layer.place))
      problems.push(`${where}.place: there is a layer at ${layer.place} already.`);
    stands.add(layer.place);
    const isSide = layer.place === "left" || layer.place === "right";
    words(`${where}.title`, layer.title, LONGEST.layer);
    if (layer.place !== "inside")
      words(`${where}.link`, layer.link, isSide ? LONGEST.sideLink : LONGEST.link);
    const modules = list(`${where}.modules`, layer.modules) as (typeof layer)["modules"];
    if (modules.length === 0)
      problems.push(`${where}.modules: name its modules, or remove the layer.`);
    if (isSide && modules.length > 7)
      problems.push(`${where}.modules: there is room for seven beside the core.`);
    let titled = true;
    for (const [index, module] of modules.entries()) {
      const own = `${where}.modules[${index}]${module.id ? ` (${module.id})` : ""}`;
      if (!ID.test(module.id ?? ""))
        problems.push(`${own}.id: write lower-case words joined by hyphens.`);
      else if (ids.has(module.id)) problems.push(`${own}.id: another module has this id.`);
      ids.add(module.id);
      titled = words(`${own}.title`, module.title, isSide ? LONGEST.sideTitle : 40) && titled;
      if (isSide && titled)
        for (const title of typeof module.title === "string"
          ? [module.title]
          : Object.values(module.title))
          for (const word of title.split(/[\s-]+/))
            if (columns(word) > LONGEST.sideWord)
              problems.push(
                `${own}.title: "${word}" takes ${columns(word)} columns, and a line beside the core has ${LONGEST.sideWord}. Say it shorter, or put the module above or below the core.`,
              );
      words(`${own}.line`, module.line, LONGEST.line);
      icon(`${own}.icon`, module.icon);
      const places = code(`${own}.code`, module.code);
      if (places.length === 0)
        problems.push(
          `${own}.code: name the files or folders written for it. What has no code of its own is no module.`,
        );
      for (const place of places) {
        const other = taken.get(plain(place));
        if (other)
          problems.push(
            `${own}.code: ${place} belongs to ${other} already. Give it to one of them.`,
          );
        taken.set(plain(place), module.id);
      }
      belongings(own, module);
      if (!isObject(module.documents))
        problems.push(
          `${own}.documents: write { "person": …, "developer": …, "agent": … }, each a path or null.`,
        );
      else
        for (const reader of READERS)
          if (module.documents[reader] === null) lacks(`document for ${READER[reader]}`, module.id);
          else document(`${own}.documents.${reader}`, module.documents[reader]);
    }
    if (isSide || !titled) continue;
    const room = layer.place === "inside" ? ROW.inside : ROW.across;
    for (const language of languages) {
      const taken = modules.map(({ title }) =>
        columns(typeof title === "string" ? title : title[language]),
      );
      const wide = taken.reduce((all, one) => all + ROW.card + one * ROW.column, 0);
      if (wide > room)
        problems.push(
          `${where}.modules: the names take ${Math.ceil((wide - room) / ROW.column)} columns more than the row has${languages.length > 1 ? ` (${language})` : ""}. Shorten them, or move a module to another layer.`,
        );
    }
  }
  if (ids.size > 0 && (ids.size < 10 || ids.size > 25))
    gaps.push(
      `The map has ${ids.size} modules. Between 10 and 25 can be read at a glance; a small project may have fewer.`,
    );
  if (layers.length === 0) problems.push("layers: group the modules in up to five layers.");

  // The rest of the canvas.
  if (input.data) words("data.when", input.data.when, LONGEST.when);
  if (input.plugins) {
    words("plugins.title", input.plugins.title, LONGEST.plugins);
    if (input.plugins.from !== undefined) words("plugins.from", input.plugins.from, 40);
    for (const [at, group] of list("plugins.groups", input.plugins.groups).entries() as Iterable<
      [number, NonNullable<MapInput["plugins"]>["groups"][number]]
    >) {
      const where = `plugins.groups[${at}]`;
      words(`${where}.title`, group.title, LONGEST.group);
      group.plugins?.forEach((plugin, index) => {
        const own = `${where}.plugins[${index}]`;
        words(`${own}.title`, plugin.title, LONGEST.plugin);
        code(`${own}.code`, plugin.code);
        commands(`${own}.commands`, plugin.commands);
        texts(`${own}.skills`, plugin.skills);
      });
    }
  }
  const known = new Set([project.name]);
  for (const [at, repository] of (
    list("repositories", input.repositories) as NonNullable<MapInput["repositories"]>
  ).entries()) {
    const where = `repositories[${at}]`;
    words(`${where}.name`, repository.name, 40);
    icon(`${where}.icon`, repository.icon);
    const { from, to, label } = repository.relation ?? {};
    const other = from === repository.name ? to : to === repository.name ? from : undefined;
    if (other === undefined || !known.has(other))
      problems.push(
        `${where}.relation: write from and to, one of them ${repository.name}, the other ${project.name} or a repository above this one.`,
      );
    words(`${where}.relation.label`, label, LONGEST.relation);
    known.add(repository.name);
  }

  // The scenarios.
  const scenarios = list("scenarios", input.scenarios) as MapInput["scenarios"];
  if (scenarios.length < 3 || scenarios.length > 5)
    gaps.push(
      `The map has ${scenarios.length} scenarios. Three to five can be followed over the versions.`,
    );
  const named = new Set<string>();
  for (const [at, scenario] of scenarios.entries()) {
    const where = `scenarios[${at}]${scenario.id ? ` (${scenario.id})` : ""}`;
    if (!ID.test(scenario.id ?? ""))
      problems.push(`${where}.id: write lower-case words joined by hyphens.`);
    else if (named.has(scenario.id)) problems.push(`${where}.id: another scenario has this id.`);
    named.add(scenario.id);
    words(`${where}.title`, scenario.title, LONGEST.scenario);
    words(`${where}.line`, scenario.line, LONGEST.scenarioLine);
    const steps = list(`${where}.steps`, scenario.steps) as typeof scenario.steps;
    if (steps.length === 0)
      problems.push(`${where}.steps: write what is done, and what is to be seen after each step.`);
    steps.forEach((step, index) => {
      words(`${where}.steps[${index}].do`, step.do, 400);
      words(`${where}.steps[${index}].see`, step.see, 240);
    });
    for (const name of ["needs", "cleanUp", "how"] as const)
      if (scenario[name] !== undefined) words(`${where}.${name}`, scenario[name], 400);
    for (const metric of METRICS) {
      const own = scenario.metrics?.[metric];
      if (!isObject(own)) {
        problems.push(
          `${where}.metrics.${metric}: write { "name": …, "unit": …, "better": "higher" or "lower" }.`,
        );
        continue;
      }
      words(`${where}.metrics.${metric}.name`, own.name, LONGEST.metric);
      if (own.unit !== "") words(`${where}.metrics.${metric}.unit`, own.unit, LONGEST.unit);
      if (own.better !== "higher" && own.better !== "lower")
        problems.push(`${where}.metrics.${metric}.better: write "higher" or "lower".`);
      const measures = list(`${where}.measured`, scenario.measured) as NonNullable<
        typeof scenario.measured
      >;
      if (!measures.some(({ runs }) => runs?.some((run) => run[metric] !== undefined)))
        lacks(`measurement of ${metric}`, scenario.id);
    }
    for (const [index, { version, date, runs }] of (scenario.measured ?? []).entries()) {
      const own = `${where}.measured[${index}]`;
      if (typeof version !== "string" || version === "")
        problems.push(`${own}.version: write the version, or "next".`);
      if (!DAY.test(date ?? "")) problems.push(`${own}.date: write the day, YYYY-MM-DD.`);
      const numbers = list(`${own}.runs`, runs) as typeof runs;
      if (numbers.length === 0)
        problems.push(
          `${own}.runs: write the numbers of every run. Remove a version that was not measured.`,
        );
      for (const run of numbers)
        for (const [metric, value] of Object.entries(run))
          if (
            !METRICS.some((one) => one === metric) ||
            typeof value !== "number" ||
            !Number.isFinite(value)
          )
            problems.push(
              `${own}.runs: "${metric}": ${JSON.stringify(value)}. A run has numbers for ${METRICS.join(", ")}; leave out what was not measured.`,
            );
      if (numbers.length > 0 && numbers.length < 3)
        gaps.push(
          `${scenario.id}: ${version} has ${numbers.length} ${numbers.length === 1 ? "run" : "runs"}. With three, a change can be told from chance.`,
        );
    }
  }

  for (const [at, download] of (
    list("downloads", input.downloads) as NonNullable<MapInput["downloads"]>
  ).entries()) {
    const where = `downloads[${at}]`;
    words(`${where}.title`, download.title, LONGEST.download);
    words(`${where}.origin`, download.origin, 40);
    for (const name of ["mirror", "fallback"] as const)
      if (download[name] === null) lacks(name, where);
      else document(`${where}.${name}`, download[name]);
  }

  if (measured.withoutHelp.length > 0)
    gaps.push(
      `These commands print the help of the command above them: ${measured.withoutHelp.join(", ")}. They count 0. Remove from \`cli\` what is no command.`,
    );

  // Code that is on the map, and in no module.
  const places = new Map([...taken].filter(([place]) => place !== "."));
  const free = new Map<string, number>();
  let all = 0;
  for (const [file, size] of measured.lines) {
    all += size;
    if (ownerOf(file, places) !== undefined) continue;
    const folder = file.includes("/") ? `${file.split("/").slice(0, 2).join("/")}` : file;
    free.set(folder, (free.get(folder) ?? 0) + size);
  }
  const left = [...free.values()].reduce((sum, size) => sum + size, 0);
  if (all > 0 && left > 0.15 * all) {
    const largest = [...free].sort((a, b) => b[1] - a[1]).slice(0, 5);
    gaps.push(
      `${Math.round((100 * left) / all)}% of the lines are in no module. The most: ${largest.map(([folder, size]) => `${folder} (${size})`).join(", ")}.`,
    );
  }
  const lines = [...missing].map(([what, where]) => `No ${what}: ${where.join(", ")}.`);
  return { problems: [...new Set([...measured.problems, ...problems])], gaps: [...lines, ...gaps] };
}
