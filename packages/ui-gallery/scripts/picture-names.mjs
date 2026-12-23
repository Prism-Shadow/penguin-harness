/**
 * Which pages were meant to change, and what the picture check says about it (check-pictures.mjs).
 *
 * A branch that changes how a page looks names it on a line of a commit message, `Pages: chat,
 * settings`, or `Pages: all`. That line is in no file, so two branches never conflict on it.
 */

/**
 * The pages the commits name, from `git log --format=%h%x00%s%x00%B%x01`: the first commit found for
 * each, those named by themselves (`one`, not by `all`), and the lines left out because a word on
 * them is no page. `ids` are all pages.
 */
export function namedPages(log, ids) {
  const named = new Map();
  const one = new Set();
  const unread = [];
  for (const entry of log.split("\x01")) {
    const [sha, subject, message] = entry.trim().split("\0");
    for (const [line, list] of (message ?? "").matchAll(/^Pages:(.*)$/gim)) {
      const names = list.split(/[\s,]+/).filter(Boolean);
      // A sentence that begins with the word, or a name misspelt.
      if (!names.every((name) => name === "all" || ids.includes(name))) {
        unread.push(`${sha} ${line.trim()}`);
        continue;
      }
      for (const name of names) {
        if (name !== "all") one.add(name);
        for (const id of name === "all" ? ids : [name])
          if (!named.has(id)) named.set(id, `${sha} ${subject}`);
      }
    }
  }
  return { named, one: [...one], unread };
}

/** One line for each window of a page: in how many looks it changed, and most in which place. */
function places(pictures) {
  const lines = [];
  for (const view of new Set(pictures.map((picture) => picture.view))) {
    const inView = pictures.filter((picture) => picture.view === view);
    const looks = inView.map(({ look }) => look.replace("-", " ")).join(", ");
    const [worst] = inView.toSorted((a, b) => (b.times ?? Infinity) - (a.times ?? Infinity));
    lines.push(`${view} (${looks}): ${worst.place}`);
  }
  return lines;
}

/**
 * What the job prints, and whether it is red. A picture has `id`, `view`, `look`, `state` (`same`,
 * `slight` for a change within the limits, `changed`, `new`), and for a change its `place` in words
 * and how many `times` its limit it is. `since` names the commit compared with.
 */
export function report({ pictures, since, named, one, unread, gone = [] }) {
  const byPage = (list) => {
    const pages = Map.groupBy(list, (picture) => picture.id);
    const width = Math.max(0, ...[...pages.keys()].map((id) => id.length));
    return [...pages].flatMap(([id, ofPage]) =>
      places(ofPage).map((place, i) => `  ${(i ? "" : id).padEnd(width)}  ${place}`),
    );
  };
  const list = (ids) => (ids.length > 0 ? [`  ${ids.join(", ")}`] : []);
  const unreadLines = () =>
    tell(
      "Not read, as a word on the line is no page:",
      unread.map((line) => `  ${line}`),
    );
  const lines = [];
  const tell = (title, list) => list.length > 0 && lines.push("", title, ...list);
  const changed = pictures.filter(({ state }) => state === "changed");
  const unnamed = changed.filter(({ id }) => !named.has(id));
  if (unnamed.length > 0) {
    const ids = [...new Set(unnamed.map(({ id }) => id))];
    unreadLines();
    return {
      red: true,
      lines: [
        `These pages look different from ${since}, and no commit since names them:`,
        "",
        ...byPage(unnamed),
        "",
        ...(lines.length > 0 ? [...lines.slice(1), ""] : []),
        "One you did not mean to change is a fault. For the others, put this line into a commit",
        "message of the branch (`git commit --allow-empty` will do):",
        "",
        `Pages: ${ids.join(", ")}`,
      ],
    };
  }
  lines.push(`Compared with ${since}: ${pictures.length} pictures.`);
  tell("Changed, and named:", [
    ...byPage(changed),
    ...new Set(changed.map(({ id }) => `  ${id}: ${named.get(id)}`)),
  ]);
  tell("Changed, but within the limits:", byPage(pictures.filter((p) => p.state === "slight")));
  const pagesIn = (...states) =>
    new Set(pictures.filter(({ state }) => states.includes(state)).map(({ id }) => id));
  tell("New:", list([...pagesIn("new")]));
  tell("Gone:", list(gone));
  const moved = pagesIn("changed", "slight", "new");
  tell("Named, but not changed:", list(one.filter((id) => !moved.has(id))));
  unreadLines();
  if (lines.length === 1) lines[0] = `${lines[0].slice(0, -1)}, all the same.`;
  return { red: false, lines };
}
