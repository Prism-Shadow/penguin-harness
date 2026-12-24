/**
 * Checks what `content/repositories.ts` and `content/skills.ts` say about other repositories
 * against GitHub: each one is public, and its folders, Skills and pages are on its default branch. Run by hand, because the
 * site's build has no network: `pnpm --filter @prismshadow/penguin-docs map:check-repositories`.
 * `GITHUB_TOKEN` raises GitHub's limit of requests; it is not needed.
 */
import { nodes, repositoryGroups, repositoryGuides } from "../content/repositories";
import { guide, skillPlaces } from "../content/skills";
import { setupPrompt } from "../content/setup-prompt";

const problems: string[] = [];
const token = process.env.GITHUB_TOKEN;

async function github<T>(route: string): Promise<T | undefined> {
  const response = await fetch(`https://api.github.com/repos/${route}`, {
    headers: {
      accept: "application/vnd.github+json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${route}`);
  return (await response.json()) as T;
}

const trees = new Map<string, Promise<Set<string> | undefined>>();
function pathsOf(repository: string): Promise<Set<string> | undefined> {
  let paths = trees.get(repository);
  if (paths === undefined) {
    paths = github<{ tree: { path: string }[] }>(`${repository}/git/trees/HEAD?recursive=1`).then(
      (found) => found && new Set(found.tree.map((entry) => entry.path)),
    );
    trees.set(repository, paths);
  }
  return paths;
}

const repositories = nodes.filter((node) => node.kind === "repository");
for (const node of repositories) {
  const name = node.links![0]!.href.replace("https://github.com/", "");
  const found = await github<{ private: boolean; archived: boolean }>(name);
  if (found === undefined || found.private) problems.push(`${name} is not public`);
  else if (found.archived) problems.push(`${name} is archived`);
}

const grouped = repositoryGroups.flatMap((group) => group.repositories);
for (const { id } of repositories)
  if (grouped.filter((other) => other === id).length !== 1)
    problems.push(`${id} belongs in exactly one group`);

for (const guide of repositoryGuides) {
  const wanted = [
    ...guide.folders.map(({ path }) => ({ path: path.replace(/\/$/, ""), github: undefined })),
    ...guide.skills.map(({ path, github }) => ({ path: `${path}/SKILL.md`, github })),
    ...guide.docs,
  ];
  for (const { path, github: elsewhere } of wanted) {
    const repository = elsewhere ?? guide.github;
    if (!(await pathsOf(repository))?.has(path)) problems.push(`${repository} has no ${path}`);
  }
}

const links = [
  ...skillPlaces.flatMap((place) => (place.links ?? []).map((link) => link.href)),
  ...guide.flatMap((group) => group.skills.flatMap((skill) => skill.href ?? [])),
];
for (const href of links) {
  const [, repository, path] = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/main\/(.+)$/.exec(
    href,
  )!;
  if (!(await pathsOf(repository!))?.has(path!)) problems.push(`${repository} has no ${path}`);
}

const skills = new Set(repositoryGuides.flatMap((guide) => guide.skills.map(({ path }) => path)));
for (const text of [setupPrompt.zh, setupPrompt.en])
  for (const [path] of text.matchAll(/(?:\.agents\/)?skills\/[a-z-]+/g))
    if (!skills.has(path)) problems.push(`the setup prompt names ${path}, which no guide does`);

for (const problem of problems) console.error(problem);
console.log(`${repositories.length} repositories, ${problems.length} problems`);
process.exit(problems.length === 0 ? 0 : 1);
