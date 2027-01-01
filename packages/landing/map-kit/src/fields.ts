/** The fields `map.json` has. One of another name would be left out of the page without a word. */

/** A field -> the shape of what is in it, or of each entry of a list; `null`: it is not looked at. */
interface Shape {
  [field: string]: Shape | null;
}

const OWNED = { code: null, data: null, commands: null, skills: null };
const METRIC = { name: null, unit: null, better: null };

const MAP: Shape = {
  languages: null,
  project: { name: null, lead: null, url: null },
  core: { title: null, loop: null, ...OWNED },
  layers: {
    place: null,
    title: null,
    link: null,
    modules: {
      id: null,
      title: null,
      line: null,
      icon: null,
      ...OWNED,
      documents: { person: null, developer: null, agent: null },
    },
  },
  leaveOut: null,
  count: null,
  data: { folder: null, when: null },
  cli: { name: null, run: null, commands: null, help: null },
  skills: null,
  always: null,
  plugins: { title: null, from: null, groups: { title: null, plugins: { title: null, ...OWNED } } },
  repositories: {
    name: null,
    url: null,
    icon: null,
    relation: { from: null, to: null, label: null },
  },
  scenarios: {
    id: null,
    title: null,
    line: null,
    needs: null,
    steps: { do: null, see: null },
    cleanUp: null,
    metrics: { quality: METRIC, cost: METRIC, speed: METRIC },
    measured: { version: null, date: null, runs: null },
    how: null,
  },
  downloads: { title: null, origin: null, mirror: null, fallback: null },
};

/** What is written under a name that no field has. */
export function unknownFields(value: unknown, shape: Shape = MAP, where = ""): string[] {
  if (Array.isArray(value))
    return value.flatMap((one, at) => unknownFields(one, shape, `${where}[${at}]`));
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([field, inside]) => {
    const own = where === "" ? field : `${where}.${field}`;
    const known = Object.hasOwn(shape, field);
    if (!known)
      return [
        `${own}: there is no such field${where === "" ? "" : ` in ${where}`}. The fields are ${Object.keys(shape).join(", ")}.`,
      ];
    return shape[field] ? unknownFields(inside, shape[field], own) : [];
  });
}
