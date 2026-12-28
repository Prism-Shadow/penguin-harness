// What a page shows before anybody scrolls: where the work begins (rows, a chart, fields), and what
// stands above it. Runs in the page after look-in-page.mjs, whose helpers it takes, with the page at
// the size somebody opens it in. It answers { found, says }: `says` is one line of figures, printed
// also when nothing is wrong.
export function firstView() {
  const { style, shown, rgba, name, words } = window.__look.tools;
  const [W, H] = [innerWidth, innerHeight];
  const phone = W < 640;
  // As it opens: a script that filled the page may have left it scrolled.
  const moved = [...document.querySelectorAll("*")].filter((el) => el.scrollTop > 0);
  const were = moved.map((el) => el.scrollTop);
  for (const el of moved) el.scrollTop = 0;

  const all = [...document.body.querySelectorAll("*")]
    .slice(0, 6000)
    .filter((el) => !el.closest("svg svg, [popover], [role=dialog], [role=menu]") && shown(el));
  const box = (el) => el.getBoundingClientRect();
  const floats = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement)
      if (style(e).position === "fixed") return true;
    return false;
  };

  /** Rows of one kind: what an app is mostly opened for. */
  const lists = [];
  const ROW = "li, tr, [role=listitem], [data-slot=item]";
  for (const list of new Set(all.map((el) => el.parentElement))) {
    if (!list || list.closest("svg, form, [role=toolbar], [role=group], [role=tablist]")) continue;
    const rows = [...list.children].filter((e) => {
      const b = box(e);
      // The way through an app is a list too, but its rows are one line high.
      const least = e.matches("tr") ? 20 : list.closest("nav") ? 44 : 32;
      return shown(e) && b.height >= least && b.width >= 160 && words(e);
    });
    const kinds = Map.groupBy(rows, (e) => `${e.tagName}|${Math.round(box(e).width)}`);
    const [same = []] = [...kinds.values()].toSorted((a, b) => b.length - a.length);
    if (same.length < 3) continue;
    // Three sections of a page are as wide as each other too, but they are no rows.
    if (!same.some((e) => e.matches(ROW) || e.querySelector("[data-slot=item]"))) continue;
    if (same.filter((e) => e.querySelector("h1, h2")).length > 1) continue;
    lists.push({ el: list, rows: same.map(box), first: same[0] });
  }
  const charts = all.filter((el) => {
    const b = box(el);
    return (
      el.matches("svg.recharts-surface, canvas, [data-slot=chart]") &&
      b.width >= 200 &&
      b.height >= 120
    );
  });
  const fields = all.filter(
    (el) =>
      el.matches(
        "input:not([type=hidden], [type=search], [type=checkbox], [type=radio]), textarea, [contenteditable=true]",
      ) && !el.closest("[role=search], [data-slot*=search]"),
  );
  /** Something to read: an answer, a letter. Its heading isn't it. */
  const texts = all.filter((el) => {
    const size = parseFloat(style(el).fontSize);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim());
    return own.join("").length >= 40 && size >= 14 && size <= 20 && !el.closest("h1, h2, h3");
  });
  const tops = [
    ...lists.map(({ rows }) => rows[0].top),
    ...[...charts, ...fields, ...texts].map((el) => box(el).top),
  ].filter((top) => top >= 0);
  const found = [];
  const add = (id, el, text) =>
    found.push({ key: `${id} ${name(el)}`, text: `${name(el)} ${text}` });

  // An area with a color of its own, over the work and with none of it inside.
  const colored = ([r, g, b, a]) =>
    a > 0.9 && (Math.max(r, g, b) - Math.min(r, g, b) >= 24 || Math.max(r, g, b) < 90);
  const areas = all.filter((el) => {
    const b = box(el);
    return (
      !el.closest("svg, button, a") &&
      !floats(el) &&
      b.top < H &&
      b.height >= 100 &&
      b.width >= W * (phone ? 0.7 : 0.35) &&
      b.width * b.height < W * H * 0.9 &&
      colored(rgba(style(el).backgroundColor))
    );
  });
  const most = phone ? 230 : 210;
  for (const el of areas) {
    if (areas.some((other) => other !== el && other.contains(el))) continue;
    const b = box(el);
    const holds = (e) => el.contains(e);
    const works = lists.some((l) => holds(l.el)) || charts.some(holds) || fields.some(holds);
    // A text to read is work too: a letter, an answer.
    if (b.height > most && !works && (el.innerText ?? "").length < 260)
      add(
        "area-over-work",
        el,
        `has a color of its own and is ${Math.round(b.height)} px high at ${W} × ${H}, with nothing in it to work with. It pushes down what people came for: ${most} px at most. Say its facts in one line, leave out what the rows say again, or put a part of the work into it: the chart, the steps, the entry.`,
      );
    const [loud] = [...el.querySelectorAll("*")]
      .filter((e) => e.children.length === 0 && shown(e) && words(e).length > 2)
      .toSorted((x, y) => parseFloat(style(y).fontSize) - parseFloat(style(x).fontSize));
    const said = loud?.innerText?.trim();
    const again =
      said &&
      lists.some(
        ({ rows: [row], first }) =>
          row.top >= b.bottom - 2 &&
          row.left < b.right &&
          row.right > b.left &&
          (first.innerText ?? "").includes(said),
      );
    if (again)
      add(
        "said-twice",
        el,
        `says “${said.slice(0, 24)}”, and the first row under it says it again. Once is enough: draw that row larger as the first of the list, and leave out the area above it.`,
      );
  }

  const start = tops.length ? Math.round(Math.min(...tops)) : null;
  const late = Math.round(H * (phone ? 0.5 : 0.42));
  if (start !== null && start > late)
    add(
      "work-starts-low",
      document.body,
      `shows its first row, chart, field or text at ${start} px of ${H} at a width of ${W}: ${late} at most. Put what stands above beside it, make it one line, or let it go.`,
    );
  const cut =
    !phone && charts.find((el) => box(el).top < H - 40 && box(el).bottom > H + 8 && !floats(el));
  if (cut)
    add(
      "chart-cut",
      cut,
      `is cut off by the lower edge at ${W} × ${H}: it ends at ${Math.round(box(cut).bottom)} px. A chart is read whole: make it lower, or put it beside what stands above it.`,
    );
  // The list people came for, and how many of its rows a window holds.
  const [main] = lists
    .filter(({ rows: [row] }) => row.width >= W * 0.4 && row.top < H)
    .toSorted((a, b) => b.rows.length - a.rows.length);
  if (main && charts.length === 0 && !fields.some((el) => box(el).top < H)) {
    const { rows } = main;
    const pitch = (rows.at(-1).bottom - rows[0].top) / rows.length;
    const room = (H - rows[0].top) / pitch;
    const least = phone ? 2.8 : 4.6;
    if (rows.at(-1).top > rows[0].top && room < least)
      add(
        "few-rows",
        main.first,
        `is ${Math.round(pitch)} px high and the list begins at ${Math.round(rows[0].top)} px, so a window of ${W} × ${H} holds ${room.toFixed(1)} rows: ${phone ? 3 : 5} at least. Put the facts of a row into one line, leave out what every row says, and move what stands over the list beside it.`,
      );
  }
  // Fields that stand open on the page, and the button that sends them.
  const groups = new Set(fields.map((el) => el.closest("form") ?? el.closest("section") ?? el));
  for (const group of groups) {
    const own = fields.filter((el) => el === group || group.contains(el));
    // One field alone may work as it is typed into: a filter, a search.
    if (own.length < 2 && !own[0].matches("textarea")) continue;
    const mine = own.map(box);
    const last = mine.toSorted((a, b) => a.bottom - b.bottom).at(-1);
    const near = all.some((el) => {
      if (!el.matches("button:not([aria-pressed]), input[type=submit]") || !words(el)) return false;
      const b = box(el);
      const apart = Math.max(b.left - last.right, last.left - b.right);
      return b.bottom > last.top - 60 && b.top < last.bottom + 160 && apart < 80;
    });
    if (!near)
      add(
        "send-far-away",
        group,
        `has fields and no button near them. The button that sends them stands right under the last field, not in the title row.`,
      );
  }
  // One column that ends early, beside one that runs on below the edge.
  const ends = (el) =>
    Math.max(
      ...[...el.querySelectorAll("*")]
        .filter((e) => (e.children.length === 0 || e.matches("svg, button")) && shown(e))
        .map((e) => box(e).bottom),
      0,
    );
  const short =
    !phone &&
    all
      .filter((el) => el.children.length === 2 && box(el).width >= W * 0.6)
      .flatMap((el) => {
        const [one, two] = [...el.children].map((e) => ({ e, b: box(e), end: ends(e) }));
        if (Math.abs(one.b.top - two.b.top) > 60 || Math.min(one.b.width, two.b.width) < W * 0.2)
          return [];
        const [early, late] = [one, two].toSorted((x, y) => x.end - y.end);
        return early.b.left !== late.b.left && early.end < H * 0.47 && late.end > H + 40
          ? [early]
          : [];
      })[0];
  if (short)
    add(
      "half-empty",
      short.e,
      `ends at ${Math.round(short.end)} px, and what stands beside it runs on below the edge at ${W} × ${H}: that side of the window is empty. Put the next useful thing under it, such as what was entered last, or give its room to the other.`,
    );
  for (const { el } of lists) {
    const drawings = [...el.children]
      .map((row) => [...row.querySelectorAll("svg")].find((e) => box(e).width >= 36))
      .filter(Boolean);
    if (drawings.length >= 3 && new Set(drawings.map((e) => e.innerHTML)).size === 1)
      add(
        "same-picture",
        drawings[0],
        `is the same picture on ${drawings.length} rows, so it tells nothing apart. Draw it from what differs, or leave it out and give its room to the words.`,
      );
  }
  // The block in front of each row, and whether it says anything of its own.
  for (const { el } of lists) {
    const marks = [...el.children].flatMap((row) => {
      const r = box(row);
      const mark = [...row.querySelectorAll("*")].find((e) => {
        const b = box(e);
        return (
          b.width >= 36 &&
          b.width <= 96 &&
          b.height >= 36 &&
          b.height <= 110 &&
          b.left - r.left < 60 &&
          !e.closest("button, svg") &&
          words(e)
        );
      });
      return mark ? [mark] : [];
    });
    if (marks.length >= 3 && new Set(marks.map((e) => words(e))).size === 1)
      add(
        "same-mark",
        marks[0],
        `says the same on ${marks.length} rows, so it tells nothing apart. Show there what differs: the thing itself as a small picture, another day or figure. Or leave it out and put the date into the line under the name.`,
      );
  }
  // Words that touch the edge of the ground they stand on.
  const own = (el) => {
    const [r, g, b, a] = rgba(style(el).backgroundColor);
    return a > 0.5 ? `${r},${g},${b}` : null;
  };
  const under = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) if (own(e)) return own(e);
    return "255,255,255";
  };
  const grounds = all.filter(
    (el) =>
      !el.matches("html, body, button, a, input, textarea, td, th, mark, code") &&
      !el.closest("svg, button, [data-slot=toggle-group]") &&
      box(el).width >= 120 &&
      box(el).height >= 32 &&
      own(el) &&
      own(el) !== under(el),
  );
  const flush = grounds.find((el) => {
    const b = box(el);
    if (b.width >= W * 0.95) return false;
    return [...el.querySelectorAll("*")].some((e) => {
      if (e.closest("svg, button, input, textarea") || !shown(e)) return false;
      if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim().length > 1))
        return false;
      const t = box(e);
      const pad = parseFloat(style(e).paddingLeft) || 0;
      return style(e).textAlign !== "center" && t.width >= 60 && t.left + pad - b.left < 4;
    });
  });
  if (flush)
    add(
      "words-on-the-edge",
      flush,
      `has a color of its own, and its words begin right at its edge. Give it room inside, \`px-3 py-2\` at least, and round it.`,
    );
  // Words that touch or cross the upper or lower edge of the small area they stand in, such as a day tile: by what is seen of the
  // letters, not by their line. What is laid over a corner on purpose is left alone.
  const cramped = all.find((el) => {
    if (el.matches("html, body") || el.closest("svg")) return false;
    const b = box(el);
    const css = style(el);
    // A larger one is seen by the check for words that leave their card.
    if (Math.min(b.width, b.height) < 24 || Math.max(b.width, b.height) > 120) return false;
    if (!own(el) && !(parseFloat(css.borderTopWidth) && parseFloat(css.borderBottomWidth)))
      return false;
    if (css.overflowX !== "visible" || css.overflowY !== "visible") return false;
    const words = document.createTreeWalker(el, 4);
    for (let n; (n = words.nextNode());) {
      const by = n.parentElement;
      if (!n.data.trim() || by.closest("svg, .sr-only") || !shown(by)) continue;
      let free = false;
      for (let e = by; e !== el; e = e.parentElement)
        free ||= ["absolute", "fixed"].includes(style(e).position);
      if (free) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const half = parseFloat(style(by).fontSize) * 0.45;
      for (const r of range.getClientRects()) {
        const middle = (r.top + r.bottom) / 2;
        const above = Math.max(b.top - (middle - half), middle + half - b.bottom);
        if (r.width > 4 && above > -1.5) return true;
      }
    }
    return false;
  });
  if (cramped)
    add(
      "words-past-the-edge",
      cramped,
      `is too small for its words: they touch its upper or lower edge or cross it. A class such as \`text-xs\` or \`text-2xl\` brings its own line height, so \`leading-none\` on the area does nothing for them: write it on each line of words, or make the area larger.`,
    );
  // A tick, a picture, a button or words right at the side of the card they lie in. What fills the
  // card from side to side, or is laid over it, belongs there.
  const things = all.filter(
    (el) =>
      el.matches("button, input, textarea, img, svg, [role=checkbox], [role=switch]") ||
      [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim().length > 1),
  );
  let stuck;
  const card = all.find((el) => {
    if (el.matches("html, body, button, a, table, input, textarea") || el.closest("svg, button"))
      return false;
    const [b, css] = [box(el), style(el)];
    if (b.width < 200 || b.height < 60 || parseFloat(css.borderTopLeftRadius) < 6) return false;
    const framed = parseFloat(css.borderLeftWidth) > 0 && rgba(css.borderLeftColor)[3] > 0.05;
    if (!framed && !own(el)) return false;
    stuck = things.find((e) => {
      if (e === el || !el.contains(e) || !shown(e)) return false;
      const t = box(e);
      if (t.width < 8 || t.height < 8 || t.width > b.width * 0.6) return false;
      const pad = e.matches("svg, img, button, input") ? 0 : parseFloat(style(e).paddingLeft) || 0;
      const room = t.left + pad - b.left;
      if (room < -1 || room >= 7) return false;
      for (let up = e; up !== el; up = up.parentElement) {
        const { position, overflowX } = style(up);
        // What scrolls sideways may stand anywhere, and a button's own words are the button's.
        if (["absolute", "fixed"].includes(position) || /auto|scroll/.test(overflowX)) return false;
        if (up !== e && up.matches("button, svg")) return false;
      }
      return true;
    });
    return stuck;
  });
  if (card)
    add(
      "stuck-to-the-side",
      stuck,
      `stands right at the side of the ${name(card)} it lies in. Give each row \`px-4\`, on a phone too; a list on a colored ground gets \`p-2\` round it.`,
    );
  // The page's first words, field or picture right under the app's top row, which is drawn in the page.
  const row = document.querySelector("[data-slot=app-title-row]");
  const top = row ? box(row).bottom : 0;
  const highest = things.find((e) => {
    if (floats(e) || row?.contains(e)) return false;
    const t = box(e);
    return t.width >= 8 && t.height >= 8 && t.top >= top - 1 && t.top < top + 7;
  });
  if (highest)
    add(
      "stuck-to-the-top",
      highest,
      `begins right under the app's top row. Give the page \`pt-4\` or \`pt-5\`, each of its columns too.`,
    );
  const seen = lists
    .filter(({ rows }) => rows[0].top < H)
    .map(({ rows }) => `${rows.filter((b) => b.bottom <= H + 1).length} of ${rows.length}`);
  moved.forEach((el, i) => (el.scrollTop = were[i]));
  const begins =
    start === null ? "no row, chart, field or text in it" : `the work begins at ${start} px`;
  return {
    found,
    says: `First view at ${W} × ${H}: ${begins}${seen.length ? `; whole rows seen: ${seen.join(", ")}` : ""}.`,
  };
}
