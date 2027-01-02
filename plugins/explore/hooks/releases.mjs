// What the makers of a library or product publish about its versions: which there are, when they
// came out, and where the release notes are. Read at the registries and at GitHub, without a key.
import { get, json } from "./web.mjs";

const day = (at) => String(at ?? "").slice(0, 10);
const isVersion = (v) => /^\d+(\.\d+){1,3}$/.test(v);
const parts = (v) => v.split(".").map(Number);
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 4; i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};
/** The part of a version that a breaking change raises: below 1.0 that is the second number. */
const lineOf = (v) => (parts(v)[0] === 0 ? `0.${parts(v)[1]}` : String(parts(v)[0]));
const repositoryIn = (texts) =>
  texts
    .map(
      (text) => /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/#?].*)?$/.exec(text ?? "")?.[1],
    )
    .find((name) => name && !name.startsWith("sponsors/"));

/** Each registry: a package's `{ kind, dates: { version: day }, repository?, notes: [line] }`; one it does not have throws. */
const REGISTRIES = [
  async (name) => {
    const p = await json(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
    const last = p.versions?.[p["dist-tags"]?.latest] ?? {};
    return {
      kind: "npm package",
      dates: p.time ?? {},
      repository: repositoryIn([p.repository?.url, p.homepage]),
      notes: [
        last.deprecated ? `Deprecated by its maker: ${last.deprecated}` : "",
        last.engines?.node ? `The newest needs Node ${last.engines.node}` : "",
      ],
    };
  },
  async (name) => {
    const p = await json(`https://pypi.org/pypi/${name}/json`);
    const dates = Object.entries(p.releases ?? {}).map(([v, files]) => [v, files[0]?.upload_time]);
    return {
      kind: "Python package",
      dates: Object.fromEntries(dates.filter(([, at]) => at)),
      repository: repositoryIn(Object.values(p.info?.project_urls ?? {})),
      notes: [p.info?.requires_python ? `The newest needs Python ${p.info.requires_python}` : ""],
    };
  },
  async (name) => {
    const p = await json(`https://crates.io/api/v1/crates/${name}`);
    return {
      kind: "Rust crate",
      dates: Object.fromEntries(p.versions.map((v) => [v.num, v.created_at])),
      repository: repositoryIn([p.crate.repository]),
      notes: [],
    };
  },
];

/** The addresses under which GitHub may have the notes of one version. */
async function notesOf(repository, name, version) {
  const tags = [`v${version}`, version, `${name}@${version}`, `${name}-v${version}`];
  const pages = await Promise.allSettled(
    tags.map(async (tag) => {
      const url = `https://github.com/${repository}/releases/tag/${encodeURIComponent(tag)}`;
      const res = await get(url);
      await res.body?.cancel();
      if (!res.ok) throw new Error(String(res.status));
      return url;
    }),
  );
  return pages.find((page) => page.status === "fulfilled")?.value;
}

/**
 * Which of `versions`, newest first, to list for a project on `from`, each with what it is: the
 * newest, the newest of the line in use, which is the one that is safe to take, and the first of
 * each later line, whose notes say what it breaks.
 */
export function worthListing(versions, from) {
  const later = versions.filter((v) => !from || newer(v, from) < 0);
  const firsts = new Map();
  for (const v of later) firsts.set(lineOf(v), v);
  const own = from && later.find((v) => lineOf(v) === lineOf(from));
  const what = new Map([[versions[0], "newest"]]);
  if (own && own !== versions[0]) what.set(own, `newest of ${lineOf(from)}, the line in use`);
  if (from) firsts.delete(lineOf(from));
  for (const [line, v] of [...firsts].slice(0, 4))
    if (!what.has(v)) what.set(v, `first of ${line}`);
  return [...what];
}

async function asPackage(registry, name, from) {
  const found = await registry(name);
  const versions = Object.keys(found.dates).filter(isVersion).sort(newer);
  if (versions.length === 0) throw new Error("no version");
  const rows = await Promise.all(
    worthListing(versions, from).map(async ([v, what]) => {
      const url = found.repository ? await notesOf(found.repository, name, v) : undefined;
      return {
        url,
        text: `- ${v}, ${day(found.dates[v])} (${what})${url ? `, notes: ${url}` : ""}`,
      };
    }),
  );
  const home = found.repository ? `https://github.com/${found.repository}` : undefined;
  return {
    text: [
      `${found.kind} ${name}${home ? `, ${home}` : ""}`,
      ...rows.map((row) => row.text),
      `(${versions.length} versions in all; the others are left out here)`,
      ...found.notes.filter(Boolean),
    ].join("\n"),
    urls: [home, ...rows.map((row) => row.url)].filter(Boolean),
    last: day(found.dates[versions[0]]),
  };
}

/** A product with support dates: databases, languages, systems, frameworks. */
async function asProduct(name) {
  const slug = name.toLowerCase().replaceAll(/[^a-z\d.]+/g, "-");
  const { result } = await json(`https://endoflife.date/api/v1/products/${slug}/`);
  const rows = result.releases.slice(0, 5).map((r) => {
    const end = r.eolFrom ? `, support ends ${r.eolFrom}` : "";
    const last = r.latest?.name ? `, now at ${r.latest.name} (${r.latest.date})` : "";
    return `- ${r.label}, released ${r.releaseDate}${last}${end}${r.latest?.link ? `, notes: ${r.latest.link}` : ""}`;
  });
  const urls = [result.links.html, ...result.releases.slice(0, 5).map((r) => r.latest?.link)];
  return {
    text: [`Product ${result.label}, ${result.links.html}`, ...rows].join("\n"),
    urls: urls.filter(Boolean),
    last: result.releases[0]?.latest?.date ?? result.releases[0]?.releaseDate,
  };
}

/** `owner/name` on GitHub: its last releases. */
async function asRepository(name) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new Error("not a repository");
  const res = await get(`https://github.com/${name}/releases.atom`);
  if (!res.ok) throw new Error(`github.com answered ${res.status}`);
  const entries = [...(await res.text()).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    at: day(/<updated>([^<]+)/.exec(e)?.[1]),
    url: /<link[^>]+href="([^"]+)"/.exec(e)?.[1],
  }));
  const seen = entries.filter((e) => e.url?.startsWith("https://github.com/"));
  if (seen.length === 0) throw new Error("no releases");
  return {
    text: [`GitHub repository ${name}`, ...seen.map((e) => `- ${e.at}, notes: ${e.url}`)].join(
      "\n",
    ),
    urls: seen.map((e) => e.url),
    last: seen[0].at,
  };
}

const ABANDONED_MS = 2 * 365 * 24 * 3600 * 1000;

/** `{ text, urls }`: everything found under a name. `from` is the version in use, to list what came after it. */
export async function releases(name, from) {
  const answers = await Promise.allSettled([
    asProduct(name),
    ...REGISTRIES.map((registry) => asPackage(registry, name, from)),
    asRepository(name),
  ]);
  const all = answers.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
  // Registries hold abandoned packages under every common name: they are not what is meant.
  const alive = all.filter((f) => Date.now() - Date.parse(f.last) < ABANDONED_MS);
  const found = alive.length > 0 ? alive : all;
  return {
    text: found.map((f) => f.text).join("\n\n") || "No package or product of this name found.",
    urls: found.flatMap((f) => f.urls),
  };
}
