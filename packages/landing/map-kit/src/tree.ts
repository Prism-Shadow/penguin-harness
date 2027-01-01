/** A tree of the map from files and their sizes: folders open where most of it is. */
import type { LegendId } from "../../../docs/map/src/types";
import type { Row } from "../../src/lib/map/folded";

/** A folder with at least this part of the tree shows what is in it. */
const LARGE = 0.12;
const DEEPEST = 4;
/** More files than this beside the folders of a level are one entry. */
const LOOSE = 4;

export interface SizedTree {
  entries: Row[];
  total: number;
  /** A file -> the id of the smallest entry that shows it. */
  shownBy: Map<string, string>;
}

const sum = (sizes: Iterable<number>) => [...sizes].reduce((all, size) => all + size, 0);

export function sizedTree(id: LegendId, sizes: ReadonlyMap<string, number>): SizedTree {
  const total = sum(sizes.values());
  const shownBy = new Map<string, string>();

  /** `at` with its slash behind; `files` below it. */
  function level(at: string, files: readonly string[], depth: number): Row[] {
    const folders = new Map<string, string[]>();
    const loose: string[] = [];
    for (const file of files) {
      const [first, ...rest] = file.slice(at.length).split("/");
      if (rest.length === 0) loose.push(file);
      else folders.set(first!, [...(folders.get(first!) ?? []), file]);
    }
    const file = (name: string): Row => {
      shownBy.set(name, `${id}/${name}`);
      return { id: `${id}/${name}`, name: name.slice(at.length), size: sizes.get(name)! };
    };
    const rows = [...folders].map(([name, inside]) => folder(at, `${at}${name}/`, inside, depth));
    if (loose.length <= LOOSE) rows.push(...loose.map(file));
    else if (rows.length === 0) rows.push(...loose.map(file));
    else {
      const size = sum(loose.map((name) => sizes.get(name)!));
      rows.push(entry(`${id}/${at}./`, "./", size, loose, () => loose.map(file)));
    }
    return rows.sort((a, b) => b.size - a.size);
  }

  /** Closed, it stands for all of its files. */
  function entry(
    own: string,
    name: string,
    size: number,
    files: readonly string[],
    open: () => Row[],
  ): Row {
    for (const one of files) shownBy.set(one, own);
    return {
      id: own,
      name,
      size,
      ...(size >= LARGE * total && files.length > 1 && { children: open() }),
    };
  }

  function folder(at: string, own: string, files: readonly string[], depth: number): Row {
    // A folder with nothing but a folder in it is one entry with it.
    const [first] = files;
    const next = first!.slice(own.length).split("/");
    const only = `${own}${next[0]}/`;
    if (next.length > 1 && files.every((file) => file.startsWith(only)))
      return folder(at, only, files, depth);
    const size = sum(files.map((file) => sizes.get(file)!));
    const name = own.slice(at.length);
    if (depth >= DEEPEST) {
      for (const file of files) shownBy.set(file, `${id}/${own}`);
      return { id: `${id}/${own}`, name, size };
    }
    return entry(`${id}/${own}`, name, size, files, () => level(own, files, depth + 1));
  }

  return { entries: level("", [...sizes.keys()], 1), total, shownBy };
}

/** The smallest entries of every level in one last row, where the page does not do it itself. */
export function withRest(entries: readonly Row[], total: number, above: string): Row[] {
  const rows = entries.map((row) =>
    row.children ? { ...row, children: withRest(row.children, total, row.id) } : row,
  );
  const tiny = rows.filter(({ size }) => size < 0.01 * total);
  if (tiny.length < 2 || tiny.length === rows.length) return rows;
  const size = sum(tiny.map((row) => row.size));
  return [
    ...rows.filter((row) => !tiny.includes(row)),
    { id: `${above}/…`, name: "", size, children: tiny, rest: true },
  ];
}
