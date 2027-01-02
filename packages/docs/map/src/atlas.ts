/**
 * Joins what the code says with what the content files write, into one `Atlas`.
 *
 * Two kinds of trouble come out of it. A reference into the code that no longer holds (a path, a
 * constant, a node id) is an `error`: the page would state something false. Something in the code
 * that no content file places, or a count past its limit, is an `omission`: the page is right but
 * nobody decided. Both fail the map's test; only errors stop the site's build.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { extractAll } from "../../references/src/extract/index";
import type { ExtractedData } from "../../references/src/types";
import { regionOf } from "./world";
import { checkDecisions } from "./decisions";
import { FactResolver, MapReferenceError } from "./extract/facts";
import { namesPath, readDataPaths } from "./extract/files";
import { codeCounts, codePages, commandLeaves, DEFAULT_GROUPS, findPlaces } from "./extract/found";
import type { FoundPlace } from "./extract/found";
import { readDataSnapshot } from "./extract/data-folder";
import { linesOf } from "./extract/lines";
import { repositoryWires } from "./extract/repositories";
import { readFolders, readSkills } from "./extract/skills";
import { readPinnedPlugins, readWorkspaces, runsOn } from "./extract/workspaces";
import type { Workspace } from "./extract/workspaces";
import { HELP_FILE, trackedFiles } from "./extract/tracked";
import { buildChecklist } from "./checklist";
import { checkDownloads } from "./downloads";
import type { DownloadsContent } from "./downloads";
import { buildFootprints, columns, measureSkills } from "./footprints";
import { buildLegends } from "./legends";
import { checkScenarios, RESULTS_FILE, withResults } from "./scenarios";
import { readShipped, withEntries } from "./shipped";
import { measureSystemPrompt } from "./system-prompt";
import { buildTrees } from "./trees";
import { COMPONENT_GROUPS, REGION_IDS } from "./types";
import type {
  Atlas,
  Budget,
  ContentModule,
  MapEdge,
  MapLink,
  MapNode,
  MapNodeInput,
  Repositories,
  ScenarioResults,
  Text,
} from "./types";

export interface MapContent {
  /** The regions that have a content file. One without asks for nothing and shows its bare name. */
  regions: string[];
  nodes: MapNodeInput[];
  edges: MapEdge[];
  repositories?: Repositories;
  downloads?: DownloadsContent;
  /** Missing until the scenarios are measured. */
  results?: ScenarioResults;
}

export interface AtlasResult {
  atlas: Atlas;
  errors: string[];
  omissions: string[];
  /** Repository path -> the place that explains it, for the way back from a code page. */
  owners: [path: string, id: string][];
  workspaces: Workspace[];
  /** Circles in the library and package graphs. */
  cycles: string[][];
  commands: string[];
}

const LINE_LIMIT = { zh: 30, en: 80 } as const;
/** In columns, a Chinese character taking two: a capability's phrase, on one row. */
const PHRASE_LIMIT = { zh: 26, en: 24 } as const;
/** In characters: a caution or a step of `begin`, one sentence in the detail panel. */
const SENTENCE_LIMIT = { zh: 45, en: 120 } as const;
const MOST_STEPS = 3;
/** Code pages one place links to; its other files stay a path beside their role. */
const MAX_CODE_LINKS = 8;

/** What content files export beside the places of a region. */
type Extras = {
  repositoryGuides?: Repositories["guides"];
  repositoryRelations?: Repositories["relations"];
  setupPrompt?: Text;
} & Partial<DownloadsContent>;

/** Reads `content/`: one module per region, the prompt and the measured scenarios. */
export async function loadContent(dir: string): Promise<MapContent> {
  const read = async (name: string): Promise<Partial<ContentModule> & Extras> => {
    const file = path.join(dir, `${name}.ts`);
    return fs.existsSync(file) ? await import(/* @vite-ignore */ pathToFileURL(file).href) : {};
  };
  const regions = await Promise.all(REGION_IDS.map(read));
  const { repositoryGuides: guides, repositoryRelations: relations = [] } =
    await read("repositories");
  const { setupPrompt } = await read("setup-prompt");
  const { downloads, noDownloads = {} } = await read("downloads");
  const results = path.join(dir, RESULTS_FILE);
  return {
    regions: REGION_IDS.filter((_, index) => regions[index]!.nodes !== undefined),
    nodes: regions.flatMap((module) => module.nodes ?? []),
    edges: regions.flatMap((module) => module.edges ?? []),
    ...(guides && setupPrompt && { repositories: { guides, relations, setupPrompt } }),
    ...(downloads && { downloads: { downloads, noDownloads } }),
    ...(fs.existsSync(results) && {
      results: JSON.parse(fs.readFileSync(results, "utf8")) as ScenarioResults,
    }),
  };
}

/** The commit the map is read from. A checkout without history (a copy) gets none. */
export function readCommit(repo: string): Pick<Atlas, "commit" | "date"> {
  try {
    const [commit = "", date = ""] = execFileSync(
      "git",
      ["-C", repo, "log", "-1", "--format=%H%n%cI"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    )
      .trim()
      .split("\n");
    return { commit, date };
  } catch {
    return { commit: "", date: "" };
  }
}

const covers = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer}/`);

export function buildAtlas(
  repo: string,
  content: MapContent,
  data: ExtractedData = extractAll(repo),
): AtlasResult {
  const errors: string[] = [];
  const omissions: string[] = [];
  const workspaces = readWorkspaces(repo);
  const skills = readSkills(repo);
  const files = readDataPaths(repo);
  // A path no function gives and nothing joins to the root stands on the code its content names.
  for (const { id, source = "", code = [] } of content.nodes) {
    const [, file] = /^file:(.+)$/.exec(source) ?? [];
    if (file === undefined || files.has(file)) continue;
    if (code.some((ref) => namesPath(repo, ref.path, file))) files.set(file, []);
    else errors.push(`${id}: no \`code\` of it names ${file}, so nothing shows that it is made`);
  }
  const { places, cycles } = findPlaces({
    data,
    workspaces,
    skills,
    folders: readFolders(repo),
    files,
    pins: readPinnedPlugins(repo),
  });
  const pages = codePages(data);
  const counts = codeCounts(data, workspaces, skills);
  // A plugin pinned from another repository brings Skills that only the content can name.
  counts.skills += content.nodes.filter((node) => node.kind === "skill" && !node.source).length;

  // Bind each written node to what it names in the code; place the rest where they belong by default.
  const found = new Map(places.map((place) => [place.source, place]));
  const bound = new Map<string, string>();
  const drafts: { input: MapNodeInput; place?: FoundPlace }[] = [];
  for (const input of content.nodes) {
    if (input.source === undefined) {
      drafts.push({ input });
      continue;
    }
    const place = found.get(input.source);
    if (place === undefined) {
      // A file without proof has its own message.
      if (!input.source.startsWith("file:"))
        errors.push(`${input.id}: there is no ${input.source} in the code`);
    } else if (bound.has(input.source)) {
      errors.push(`${input.id}: ${input.source} is already placed at ${bound.get(input.source)}`);
    } else {
      bound.set(input.source, input.id);
      drafts.push({ input, place });
    }
  }
  for (const place of places) {
    if (bound.has(place.source)) continue;
    const region = regionOf(place.id);
    const file = { file: "data-folder", skill: "skills" }[place.kind as string] ?? region;
    if (content.regions.includes(region))
      omissions.push(
        `${place.source} (${place.code[0]!.path}) is not on the map. Fold it into something that exists, or place it in packages/docs/map/content/${file}.ts.`,
      );
    bound.set(place.source, place.id);
    drafts.push({ input: { id: place.id, parent: place.parent, source: place.source }, place });
  }
  const ids = new Set(drafts.map(({ input }) => input.id));
  for (const region of REGION_IDS) {
    if (content.regions.includes(region)) continue;
    const name = { zh: region, en: region };
    ids.add(region);
    drafts.push({
      input: {
        id: region,
        parent: null,
        kind: "region",
        title: name,
        line: name,
        status: "shipped",
        weight: 1,
      },
    });
  }
  const addGroup = (id: string | null) => {
    if (id === null || ids.has(id) || DEFAULT_GROUPS[id] === undefined) return;
    ids.add(id);
    const group = DEFAULT_GROUPS[id];
    drafts.push({ input: { id, kind: "group", status: "shipped", weight: 1, ...group } });
    addGroup(group.parent);
  };
  for (const { input } of [...drafts]) addGroup(input.parent);

  const resolver = new FactResolver({
    repo,
    data,
    workspaces,
    counts,
    nodes: drafts.map(({ input, place }) => ({
      id: input.id,
      parent: input.parent,
      kind: input.kind ?? place!.kind,
      status: input.status ?? "shipped",
    })),
  });
  const resolve = <In, Out>(id: string, items: readonly In[], read: (item: In) => Out): Out[] =>
    items.flatMap((item) => {
      try {
        return [read(item)];
      } catch (error) {
        if (!(error instanceof MapReferenceError)) throw error;
        errors.push(`${id}: ${error.message}`);
        return [];
      }
    });

  const drawn = drafts.map(({ input, place }): MapNode => {
    const { stat, facts = [], code = [], links = [], source, ...rest } = input;
    const {
      wires: _wires,
      owns: _owns,
      usage: _usage,
      principle: _principle,
      guides: _guides,
      documents: _documents,
      ...written
    } = rest;
    const codePlaces = [
      ...resolve(input.id, code, (ref) => resolver.code(ref)),
      ...(place?.code ?? []).filter((own) => !code.some((ref) => ref.path === own.path)),
    ];
    const hrefs = new Set(links.map((link) => link.href));
    const linked = [
      ...(place?.links ?? []),
      ...codePlaces.flatMap((ref) => pages.get(ref.path) ?? []),
    ]
      .filter((link) => !hrefs.has(link.href) && hrefs.add(link.href))
      .slice(0, MAX_CODE_LINKS);
    const allFacts = [
      ...resolve(input.id, facts, (ref) => resolver.fact(ref)),
      ...(place?.facts ?? []),
    ];
    const allLinks: MapLink[] = [...links, ...linked];
    return {
      ...(place && {
        kind: place.kind,
        title: place.title,
        line: place.line,
        status: "shipped",
        weight: 2,
        source,
        ...(place.layer !== undefined && { layer: place.layer }),
        ...(place.size !== undefined && { size: place.size }),
      }),
      ...written,
      ...(stat && { stat: resolve(input.id, [stat], (ref) => resolver.fact(ref))[0] }),
      ...(allFacts.length > 0 && { facts: allFacts }),
      ...(codePlaces.length > 0 && { code: codePlaces }),
      ...(allLinks.length > 0 && { links: allLinks }),
    } as MapNode;
  });

  checkScenarios(repo, drawn, errors);
  const nodes = withResults(drawn, content.results, errors);

  const edges = joinEdges(content.edges, nodes, found, bound);
  checkShape(repo, nodes, edges, pages, errors);
  if (content.regions.includes("capabilities")) checkPages(data, nodes, omissions);

  const limits = JSON.parse(
    fs.readFileSync(path.join(repo, "packages/docs/map/budgets.json"), "utf8"),
  ) as Budget[];
  const budgets = limits.map((budget) => ({ ...budget, value: counts[budget.key] }));
  for (const { key, limit, value } of budgets) {
    if (value > limit)
      omissions.push(
        `${value} ${key}, and the limit is ${limit}. Fold the new one into an existing one, or raise the limit in packages/docs/map/budgets.json with the reason, in this change.`,
      );
  }

  const help = JSON.parse(fs.readFileSync(path.join(repo, HELP_FILE), "utf8")) as Record<
    string,
    number
  >;
  const { elsewhere, written } = repositoryWires(
    nodes,
    new Map(content.nodes.map((node) => [node.id, node.source ? [] : (node.wires ?? [])])),
    errors,
  );
  const { trees, wires, ...troubles } = buildTrees(
    nodes,
    found,
    written,
    // The program itself knows more of them than its source shows: some are made in a loop.
    [...commandLeaves(data), ...Object.keys(help)],
  );
  errors.push(...troubles.errors);
  const skillSizes = measureSkills(repo, nodes, errors);
  const described = content.nodes.filter(
    (node) => node.owns ?? node.usage ?? node.guides ?? node.documents,
  );
  const { footprints, lines } = buildFootprints(
    repo,
    new Map(described.map((node) => [node.id, node])),
    nodes,
    workspaces,
    { trees, wires, skills: skillSizes },
    errors,
  );
  const tracked = trackedFiles(repo);
  const { shipped: plugins, ...unshipped } = readShipped(repo, data);
  errors.push(...unshipped.errors);
  omissions.push(...unshipped.omissions);
  const preinstalled = new Set(plugins["default-agent"].flatMap(({ entries }) => entries));
  const { legends, reach, ...unplaced } = buildLegends({
    nodes,
    trees,
    wires,
    footprints,
    data: readDataSnapshot(repo),
    source: linesOf(repo, tracked),
    help,
    skills: skillSizes,
    prompt: measureSystemPrompt(
      nodes.flatMap(({ id, parent }) => {
        const skill = preinstalled.has(parent ?? "") && skillSizes.get(id);
        return skill ? [skill] : [];
      }),
    ),
  });
  omissions.push(...unplaced.omissions);

  const downloads = content.downloads && checkDownloads(repo, tracked, content.downloads);
  errors.push(...(downloads?.errors ?? []));
  omissions.push(...(downloads?.omissions ?? []));

  checkDecisions(repo, nodes, footprints, errors);
  for (const id of content.repositories?.guides
    .flatMap((guide) => [guide.id, ...(guide.via ? [guide.via] : [])])
    .concat(content.repositories.relations.flatMap(({ from, to }) => [from, to])) ?? [])
    if (!nodes.some((node) => node.id === id))
      errors.push(`the repositories: ${id} is not on the map`);

  const version = (
    JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")) as { version: string }
  ).version;
  return {
    atlas: {
      ...readCommit(repo),
      version,
      nodes,
      edges,
      trees,
      wires,
      legends,
      reach,
      elsewhere: Object.fromEntries(
        [...elsewhere].map(([id, names]) => [id, names.map((name) => `repositories/${name}`)]),
      ),
      footprints,
      checklist: buildChecklist(footprints),
      downloads: downloads?.checked ?? [],
      shipped: withEntries(plugins, legends, edges),
      ...(content.results && {
        measurement: { model: content.results.model },
      }),
      lines,
      dependencies: counts.dependencies,
      ...(content.repositories && { repositories: content.repositories }),
    },
    errors,
    omissions,
    owners: ownersOf(nodes),
    workspaces,
    cycles,
    commands: commandLeaves(data),
  };
}

/**
 * The written edges, plus what the code shows: a package uses what its sources import; a command
 * uses the package it lives in; and a capability reaches whatever its `code` paths fall in. A
 * capability's thread is these edges followed down.
 */
function joinEdges(
  written: readonly MapEdge[],
  nodes: readonly MapNode[],
  found: ReadonlyMap<string, FoundPlace>,
  idOf: ReadonlyMap<string, string>,
): MapEdge[] {
  const edges = new Map<string, MapEdge>();
  const add = (from: string | undefined, to: string | undefined, kind: MapEdge["kind"]) => {
    if (from === undefined || to === undefined || from === to) return;
    // One line between two places: what content says wins, then what comes first.
    if (!edges.has(`${from} ${to}`)) edges.set(`${from} ${to}`, { from, to, kind });
  };
  for (const edge of written) add(edge.from, edge.to, edge.kind);

  const places = [...found.values()];
  const packageAt = (file: string) =>
    places.find((place) => place.workspace !== undefined && covers(place.workspace.dir, file));
  const byName = new Map(
    places.flatMap((place) => (place.workspace ? [[place.workspace.name, place] as const] : [])),
  );
  for (const place of places) {
    const from = idOf.get(place.source);
    const { workspace } = place;
    for (const name of workspace?.imports.keys() ?? [])
      if (runsOn(workspace!, name)) add(from, idOf.get(byName.get(name)!.source), "uses");
    if (place.file !== undefined) add(from, idOf.get(packageAt(place.file)?.source ?? ""), "uses");
  }
  // The server carries the built-in plugins; the CLI and the desktop app list the same set.
  const server = found.get("package:server");
  for (const name of server?.workspace?.declared ?? []) {
    const plugin = byName.get(name);
    if (plugin?.kind === "plugin") add(idOf.get(server!.source), idOf.get(plugin.source), "ships");
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    if (node.kind !== "capability" && node.kind !== "part") continue;
    // A part's code belongs to its capability's thread as well.
    const threads = [node.id];
    for (let up = node.parent; up !== null; up = byId.get(up)?.parent ?? null)
      if (byId.get(up)?.kind === "capability") threads.push(up);
    for (const { path: file } of node.code ?? []) {
      const owner = packageAt(file);
      const commands = places.filter(
        (place) =>
          place.file !== undefined && covers(file, place.file) && file !== owner?.workspace?.dir,
      );
      for (const thread of threads) {
        if (owner?.kind === "plugin") add(idOf.get(owner.source), thread, "serves");
        else add(thread, owner && idOf.get(owner.source), "uses");
        for (const command of commands) add(idOf.get(command.source), thread, "serves");
      }
    }
  }
  return [...edges.values()];
}

function checkShape(
  repo: string,
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
  pages: ReadonlyMap<string, MapLink[]>,
  errors: string[],
): void {
  const byId = new Map<string, MapNode>();
  for (const node of nodes) {
    if (byId.has(node.id)) errors.push(`${node.id}: two places share this id`);
    byId.set(node.id, node);
  }
  const codeHrefs = new Set([...pages.values()].flat().map((link) => link.href));
  for (const node of nodes) {
    const { id, parent } = node;
    if (!/^[a-z0-9]+(?:[-/.][a-z0-9]+)*$/.test(id))
      errors.push(`${id}: an id is lower case, words joined by "-" and levels by "/"`);
    if (id.startsWith("code/") || !(REGION_IDS as readonly string[]).includes(regionOf(id)))
      errors.push(`${id}: its first segment is not a region`);
    if ((parent === null) !== (node.kind === "region"))
      errors.push(`${id}: a region, and only a region, has no parent`);
    if (parent !== null) {
      const chain = new Set([id]);
      let up: string | null = parent;
      while (up !== null && !chain.has(up) && byId.has(up)) {
        chain.add(up);
        up = byId.get(up)!.parent;
      }
      if (up !== null)
        errors.push(
          `${id}: its parent ${up} is ${chain.has(up) ? "itself below it" : "not on the map"}`,
        );
      else if (![...chain].includes(regionOf(id)))
        errors.push(`${id}: it sits in another region than its id says`);
    }
    if (
      node.kind === "capability" &&
      !(COMPONENT_GROUPS as readonly (string | null)[]).includes(node.parent)
    )
      errors.push(`${id}: ${node.parent} is none of ${COMPONENT_GROUPS.join(", ")}`);
    for (const language of ["zh", "en"] as const) {
      const length = [...node.line[language]].length;
      if (length === 0 || length > LINE_LIMIT[language])
        errors.push(
          `${id}: the ${language} line has ${length} characters, not 1 to ${LINE_LIMIT[language]}`,
        );
      const width = columns(node.line[language]);
      if (node.kind === "capability" && width > PHRASE_LIMIT[language])
        errors.push(
          `${id}: the ${language} line takes ${width} columns, and a box has room for ${PHRASE_LIMIT[language]}`,
        );
      const sentences = [
        ...(node.caution ? [["caution", node.caution] as const] : []),
        ...(node.begin ?? []).map((step, i) => [`step ${i + 1} of begin`, step] as const),
      ];
      for (const [name, text] of sentences) {
        const size = [...text[language]].length;
        if (size === 0 || size > SENTENCE_LIMIT[language])
          errors.push(
            `${id}: the ${language} ${name} has ${size} characters, not 1 to ${SENTENCE_LIMIT[language]}`,
          );
      }
    }
    if (node.begin && (node.begin.length < 2 || node.begin.length > MOST_STEPS))
      errors.push(`${id}: begin has ${node.begin.length} steps, not 2 or ${MOST_STEPS}`);
    for (const { href } of node.links ?? []) {
      const page = href.replace(/[#?].*$/, "");
      const doc = /^\/docs\/([^/]+)\/$/.exec(page)?.[1];
      const place = /^\/map\/(?!code\/)(.+)\/$/.exec(page)?.[1];
      const missing =
        (doc !== undefined &&
          !fs.existsSync(path.join(repo, `packages/docs/content/${doc}.en.md`))) ||
        (place !== undefined && !byId.has(place)) ||
        (/^\/map\/code\/(?:modules|interfaces|apis\/\w+)\/./.test(page) && !codeHrefs.has(page));
      if (
        missing ||
        !/^(?:https:\/\/|\/)/.test(href) ||
        (href.startsWith("/") && !page.endsWith("/"))
      )
        errors.push(`${id}: the link ${href} leads nowhere`);
    }
  }
  for (const region of REGION_IDS)
    if (byId.get(region)?.kind !== "region")
      errors.push(`${region}: the region itself is not written`);
  const known = (owner: string, id: string) => {
    if (!byId.has(id)) errors.push(`${owner}: ${id} is not on the map`);
  };
  for (const { from, to } of edges) {
    known("an edge", from);
    known("an edge", to);
  }
}

/**
 * A page of the Web App that has a title, in the sidebar or the App Center, is something people see
 * the product can do: a capability must account for it.
 */
function checkPages(data: ExtractedData, nodes: readonly MapNode[], omissions: string[]): void {
  const paths = nodes
    .filter((node) => node.kind === "capability" || node.kind === "part")
    .flatMap((node) => (node.code ?? []).map((ref) => ref.path));
  for (const module of data.modules) {
    const contributed = module.contributes["WebAppModule.pages"];
    const titled = (Array.isArray(contributed) ? contributed : []).find(
      (page: { title?: unknown }) => typeof page?.title === "string",
    ) as { title: string } | undefined;
    if (titled !== undefined && !paths.some((item) => covers(item, module.file)))
      omissions.push(
        `The page "${titled.title}" (${module.file}) belongs to no capability on the map. Name its file, or a directory above it, in a capability's \`code\` in packages/docs/map/content/capabilities.ts.`,
      );
  }
}

/** The narrowest place for each path: a capability's part before the capability, before a package. */
function ownersOf(nodes: readonly MapNode[]): [string, string][] {
  const rank = (node: MapNode) =>
    node.kind === "command" || node.kind === "part" ? 0 : node.kind === "capability" ? 1 : 2;
  const owners = new Map<string, MapNode>();
  for (const node of nodes) {
    for (const { path: file } of node.code ?? []) {
      const held = owners.get(file);
      if (held === undefined || rank(node) < rank(held)) owners.set(file, node);
    }
  }
  return [...owners].map(([file, node]): [string, string] => [file, node.id]);
}

/** The place that explains a file: the one whose path reaches furthest down to it. */
export function ownerOf(owners: AtlasResult["owners"], file: string): string | undefined {
  let best: [string, string] | undefined;
  for (const owner of owners)
    if (covers(owner[0], file) && (best === undefined || owner[0].length > best[0].length))
      best = owner;
  return best?.[1];
}
