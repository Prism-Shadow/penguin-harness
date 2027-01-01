/**
 * What each capability consists of: lines of code, commands, Skills and data by what content says it
 * owns and the wires of the trees, and the documents about it.
 */
import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, slugifyHeading } from "@prismshadow/penguin-ui/site-text";
import { parseFrontmatter as parseSkill } from "../../../skills/src/vendor/vercel-skills/frontmatter";
import type { Workspace } from "./extract/workspaces";
import { countTokens } from "./tokens";
import type {
  Atlas,
  Footprint,
  Guide,
  MapDocument,
  MapNode,
  MapNodeInput,
  Reader,
  SkillSize,
  Text,
  Tree,
  TreeEntry,
  Wire,
} from "./types";

/** In columns, a Chinese character taking two: a way of use, in its column of the table. */
const USAGE_LIMIT = { zh: 40, en: 44 } as const;
export const columns = (text: string) =>
  [...text].length + (text.match(/[\u2e80-\uffef]/g)?.length ?? 0);
const characters = (text: string) => [...text].length;

type Written = Pick<
  Extract<MapNodeInput, { source?: undefined }>,
  "owns" | "usage" | "principle" | "guides" | "documents"
>;

/** Where the reference of each component for the coding agents that change it is. */
const DEV_REFERENCES = ".agents/skills/penguin-harness-dev/reference/components";
/** The references of the Skill that covers the components without a Skill of their own. */
const USE_REFERENCES = "plugins/agent-development/skills/penguin-orchestration/reference";
/** A document that is read whole each time costs attention or context: so long it may be. */
const GUIDE_LIMIT = {
  person: { zh: 350, en: 180 },
  developer: 6000,
  agent: 4000,
} as const;

/** What a person reads of a place, in characters for Chinese and in words for English. */
export function readingSize({ line, more, caution, begin }: MapNode): Record<keyof Text, number> {
  const all = (language: keyof Text) =>
    [line, more, caution, ...(begin ?? [])].map((text) => text?.[language] ?? "").join(" ");
  return {
    zh: characters(all("zh").replace(/\s/g, "")),
    en: all("en").split(/\s+/).filter(Boolean).length,
  };
}

/** The capabilities at the nearest wire at or above each entry, and the names that lead to it. */
export function* held(
  entries: readonly TreeEntry[],
  wires: ReadonlyMap<string, string[]>,
  above: readonly string[] = [],
  trail: readonly string[] = [],
): Generator<{ entry: TreeEntry; names: string[]; features: readonly string[] }> {
  for (const entry of entries) {
    const features = entry.base ? [] : (wires.get(entry.id) ?? above);
    const names = [...trail, entry.name];
    yield { entry, names, features };
    yield* held(entry.children ?? [], wires, features, names);
  }
}

/** Where a Skill is: a plugin from another repository is read where it is installed. */
const skillFolder = (repo: string, owner: string, name: string): string | undefined =>
  (owner === ".agents"
    ? [owner]
    : [`plugins/${owner}`, `packages/server/node_modules/@penguinharness/${owner}`]
  )
    .map((root) => path.join(repo, root, "skills", name))
    .find((at) => fs.existsSync(path.join(at, "SKILL.md")));

/**
 * Measured as the product shows a Skill to the model: its line in the list as
 * `skillMetadataSection` (packages/core/src/state/agent-state.ts) writes it, then what is read when
 * needed. A script beside it is run, not read.
 */
function measureSkill(repo: string, node: MapNode, errors: string[]): SkillSize | undefined {
  const [owner, name] = (node.source ?? node.id).split(/[/:]/).slice(-2) as [string, string];
  const dir = skillFolder(repo, owner, name);
  if (dir === undefined) {
    errors.push(`${node.id}: its SKILL.md is not in plugins/ nor installed. Run \`pnpm install\`.`);
    return undefined;
  }
  const read = (file: string) => fs.readFileSync(file, "utf8");
  const text = read(path.join(dir, "SKILL.md"));
  const { data, content } = parseSkill(text);
  return {
    id: node.id,
    name,
    always: countTokens(`- \`${name}\` — ${data.description}\n`),
    used: countTokens(content),
    further: fs
      .globSync("**/*.md", { cwd: dir })
      .filter((file) => file !== "SKILL.md")
      .reduce((all, file) => all + countTokens(read(path.join(dir, file))), 0),
  };
}

/** Every Skill on the map, by its place. */
export const measureSkills = (
  repo: string,
  nodes: readonly MapNode[],
  errors: string[],
): Map<string, SkillSize> =>
  new Map(
    nodes
      .filter(({ kind }) => kind === "skill")
      .flatMap((node) => {
        const size = measureSkill(repo, node, errors);
        return size ? [[node.id, size] as const] : [];
      }),
  );

interface Heading {
  depth: number;
  text: string;
  /** Characters from the heading to the next one that is not below it. */
  size: number;
}

/** The headings of a Markdown text, outside its code blocks. */
export function headingsOf(body: string): Heading[] {
  const found: (Omit<Heading, "size"> & { at: number })[] = [];
  let fenced = false;
  let at = 0;
  for (const line of body.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    const [, marks, text] = (!fenced && /^(#{1,6})\s+(.+?)\s*$/.exec(line)) || [];
    if (marks && text) found.push({ depth: marks.length, text: text.replaceAll("`", ""), at });
    at += line.length + 1;
  }
  return found.map(({ depth, text, at: start }, index) => {
    const end = found.slice(index + 1).find((next) => next.depth <= depth)?.at;
    return { depth, text, size: characters(body.slice(start, end).trim()) };
  });
}

/** `skill:<plugin>/<name>`, a Skill of a plugin from another repository, linked as its place is. */
export function readShippedSkill(
  repo: string,
  nodes: readonly MapNode[],
  ref: string,
): MapDocument | string {
  const [plugin = "", name = ""] = ref.slice("skill:".length).split("/");
  const dir = skillFolder(repo, plugin, name);
  if (dir === undefined) return `${ref} is not in plugins/ nor installed. Run \`pnpm install\`.`;
  const href = nodes.find((node) => node.id === `extensions/skills/${plugin}/${name}`)?.links?.[0]
    ?.href;
  if (href === undefined) return `${ref} has no place with a link to its SKILL.md`;
  const { content } = parseSkill(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8"));
  return { title: { zh: name, en: name }, href: { zh: href, en: href }, size: characters(content) };
}

const REPOSITORY = "https://github.com/Prism-Shadow/penguin-harness/blob/main";
/** How GitHub makes an anchor, which is not how this site does. */
const githubAnchor = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/** Reads what a `DocumentRef` names, or says what is wrong with it. */
export function readDocument(repo: string, ref: string): MapDocument | string {
  const [name = "", section] = ref.split("#");
  const page = /^[a-z0-9-]+$/.test(name);
  const read = (language: "zh" | "en") => {
    const file = page ? `packages/docs/content/${name}.${language}.md` : name;
    if (!fs.statSync(path.join(repo, file), { throwIfNoEntry: false })?.isFile()) return undefined;
    const { meta, body } = parseFrontmatter(fs.readFileSync(path.join(repo, file), "utf8"));
    const headings = headingsOf(body);
    const title = meta.title ?? meta.name ?? headings.find(({ depth }) => depth === 1)?.text;
    return { body, headings, title: title ?? path.basename(name) };
  };
  const [zh, en] = [read("zh"), read("en")];
  if (zh === undefined || en === undefined)
    return `there is no ${page ? "page" : "file"} ${name}${page ? " in both languages" : ""}`;
  const base = page ? `/docs/${name}/` : `${REPOSITORY}/${name}`;
  if (section === undefined)
    return {
      title: { zh: zh.title, en: en.title },
      href: { zh: base, en: base },
      size: characters(en.body),
    };
  // The two languages have the same headings in the same order.
  const index = en.headings.findIndex(
    ({ text }) => slugifyHeading(text) === slugifyHeading(section),
  );
  const [inZh, inEn] = [zh.headings[index], en.headings[index]];
  if (inEn === undefined) return `${name} has no section "${section}"`;
  if (inZh?.depth !== inEn.depth) return `the zh page ${name} has other sections than the en one`;
  const anchor = page ? slugifyHeading : githubAnchor;
  return {
    title: { zh: `${zh.title}：${inZh.text}`, en: `${en.title}: ${inEn.text}` },
    section: { zh: inZh.text, en: inEn.text },
    href: { zh: `${base}#${anchor(inZh.text)}`, en: `${base}#${anchor(inEn.text)}` },
    size: inEn.size,
  };
}

/** The longest of these paths that covers a file. */
export function owningPath(
  file: string,
  owned: { has(path: string): boolean },
): string | undefined {
  let owner = file;
  while (owner !== "." && !owned.has(owner)) owner = path.posix.dirname(owner);
  return owner === "." ? undefined : owner;
}

/** Lines by the longest path that covers a file; what no path covers is shared. */
export function countLines(
  sources: Iterable<readonly [file: string, lines: number]>,
  owned: ReadonlySet<string>,
): { byPath: Map<string, number>; shared: number; all: number } {
  const byPath = new Map([...owned].map((file) => [file, 0]));
  let shared = 0;
  let all = 0;
  for (const [file, lines] of sources) {
    all += lines;
    const owner = owningPath(file, owned);
    if (owner === undefined) shared += lines;
    else byPath.set(owner, byPath.get(owner)! + lines);
  }
  return { byPath, shared, all };
}

export function buildFootprints(
  repo: string,
  written: ReadonlyMap<string, Written>,
  nodes: readonly MapNode[],
  workspaces: readonly Workspace[],
  {
    trees,
    wires,
    skills,
  }: {
    trees: readonly Tree[];
    wires: readonly Wire[];
    /** By a Skill's place. */
    skills: ReadonlyMap<string, SkillSize>;
  },
  errors: string[],
): Pick<Atlas, "footprints" | "lines"> {
  const owners = new Map<string, string>();
  for (const [id, { owns = [] }] of written)
    for (const file of owns) {
      if (owners.has(file)) errors.push(`${id}: ${file} is owned by ${owners.get(file)} already`);
      else if (!fs.existsSync(path.join(repo, file)) || path.posix.normalize(file) !== file)
        errors.push(`${id}: it owns ${file}, which does not exist`);
      else owners.set(file, id);
    }
  const { byPath, shared, all } = countLines(
    workspaces.flatMap((item) => [...item.sources]),
    new Set(owners.keys()),
  );
  for (const [file, lines] of byPath)
    if (lines === 0)
      errors.push(`${owners.get(file)}: it owns ${file}, which adds no line of source`);

  const wired = new Map<string, string[]>();
  for (const { feature, entry } of wires) wired.set(entry, [...(wired.get(entry) ?? []), feature]);
  const inTree = (id: Tree["id"], feature: string) =>
    trees
      .filter((tree) => tree.id === id)
      .flatMap((tree) => [...held(tree.entries, wired)])
      .filter(({ features }) => features.includes(feature));

  const footprintOf = (id: string): Footprint => {
    const { usage, principle, guides, documents } = written.get(id) ?? {};
    if (usage === undefined) errors.push(`${id}: \`usage\` is missing`);
    if (guides === undefined) errors.push(`${id}: \`guides\` is missing`);
    if (documents === undefined) errors.push(`${id}: \`documents\` is missing`);
    for (const [who, phrase] of Object.entries(usage ?? {}))
      for (const language of ["zh", "en"] as const) {
        const width = phrase === null ? 1 : columns(phrase[language]);
        if (width === 0 || width > USAGE_LIMIT[language])
          errors.push(
            `${id}: how ${who === "person" ? "a person" : "an Agent"} uses it takes ${width} columns in ${language}, not 1 to ${USAGE_LIMIT[language]}`,
          );
      }
    const documentAt = (refs: readonly string[]) =>
      refs.flatMap((ref) => {
        const document = ref.startsWith("skill:")
          ? readShippedSkill(repo, nodes, ref)
          : readDocument(repo, ref);
        if (typeof document !== "string") return [document];
        errors.push(`${id}: ${document}`);
        return [];
      });
    const guideFor = (reader: "agent" | "developer"): Guide => {
      const ref = guides?.[reader] ?? "";
      const empty = { href: { zh: "", en: "" }, size: { zh: 0, en: 0 } };
      if (ref === "") return empty;
      const own = `${DEV_REFERENCES}/${id.slice(id.lastIndexOf("/") + 1)}.md`;
      if (reader === "developer" && ref !== own)
        errors.push(`${id}: what a coding agent reads about it is ${own}, not ${ref}`);
      const [document] = documentAt([ref]);
      if (document === undefined) return empty;
      const { href, size } = document;
      if (
        size > GUIDE_LIMIT[reader] &&
        [DEV_REFERENCES, USE_REFERENCES].includes(path.dirname(ref))
      )
        errors.push(`${id}: ${ref} has ${size} characters, the limit is ${GUIDE_LIMIT[reader]}`);
      return {
        href,
        size: { zh: size, en: size },
        ...(!ref.startsWith("skill:") && { path: ref.split("#")[0]! }),
      };
    };
    const guideForPerson = (): Guide => {
      const node = nodes.find((place) => place.id === id)!;
      const size = readingSize(node);
      for (const part of ["more", "begin"] as const)
        if (node[part] === undefined) errors.push(`${id}: \`${part}\` is missing`);
      for (const language of ["zh", "en"] as const)
        if (size[language] > GUIDE_LIMIT.person[language])
          errors.push(
            `${id}: a person reads ${size[language]} ${language === "zh" ? "characters" : "words"} in ${language}, the limit is ${GUIDE_LIMIT.person[language]}`,
          );
      return { href: { zh: `/map/${id}/`, en: `/map/${id}/` }, size };
    };
    const code = [...byPath]
      .filter(([file]) => owners.get(file) === id)
      .map(([file, lines]) => ({ path: file, lines }))
      .sort((a, b) => b.lines - a.lines);
    const none: Text = { zh: "", en: "" };
    return {
      lines: code.reduce((sum, { lines }) => sum + lines, 0),
      code,
      commands: inTree("cli", id)
        .filter(({ entry }) => entry.children === undefined)
        .map(({ names }) => names.join(" ")),
      skills: inTree("skills", id)
        .filter(({ entry }) => entry.children === undefined)
        // A plugin with one Skill is that Skill.
        .flatMap(({ entry }) =>
          nodes.filter(
            (node) => node.kind === "skill" && [node.id, node.parent].includes(entry.id),
          ),
        )
        .flatMap((node) => skills.get(node.id) ?? []),
      data: inTree("data", id).map(({ entry }) => entry.id),
      usage: usage ?? { person: none, agent: null },
      ...(principle && { principle }),
      guides: {
        person: guideForPerson(),
        agent: guideFor("agent"),
        developer: guideFor("developer"),
      },
      documents: {
        person: documentAt(documents?.person ?? []),
        agent: documentAt(documents?.agent ?? []),
        developer: documentAt(documents?.developer ?? []),
      },
    };
  };
  const capabilities = nodes.filter((node) => node.kind === "capability").map((node) => node.id);
  for (const id of written.keys())
    if (!capabilities.includes(id))
      errors.push(`${id}: only a capability has \`owns\`, \`usage\`, \`guides\` and \`documents\``);
  return {
    footprints: Object.fromEntries(capabilities.map((id) => [id, footprintOf(id)])),
    lines: { shared, all },
  };
}
