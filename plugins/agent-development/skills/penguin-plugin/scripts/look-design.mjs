// The rules about how a page is designed, measured in the drawn page: library/ui-rules/rules has one
// file for each id, with its reason, its exceptions and an example of both kinds. Runs in the page,
// after look-in-page.mjs, whose helpers it takes; it reads the page and changes nothing.
// It answers { found, looked, waiting }: `looked` says what stood on the page in this state, since
// a rule that is silent about one state says nothing of the next, and `waiting` says why a page
// can't be judged yet. With the id of an open menu or popup it judges that alone.
export function design(opened) {
  const { style, shown, rgba, name, words, behind, forReaders, lines, left, wall } =
    window.__look.tools;
  const top = opened ? () => document.getElementById(opened) : window.__look.tools.top;
  const found = [];
  const add = (id, el, text, more = 0) =>
    found.push({ key: `${id} ${name(el)}`, text: `${name(el)} ${text}`, more });
  const all = [...top().querySelectorAll("*")]
    .slice(0, 6000)
    .filter((el) => !el.closest("svg") && shown(el) && !forReaders(el));
  const box = (el) => el.getBoundingClientRect();
  const inWindow = (el) => {
    const b = box(el);
    return b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth;
  };
  const light = ([r, g, b]) =>
    [r, g, b]
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const BUTTON = "button, a[href], [role=button], input[type=submit], input[type=button]";
  const CONTROL = `${BUTTON}, input, textarea, select, summary, [role=tab], [role=switch], [role=checkbox], [role=radio], [role=combobox], [role=slider]`;
  /** Has words of its own, not only through what is in it. */
  const own = (el) =>
    [...el.childNodes].some((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.data));
  /** Lies over the page rather than on it. */
  const floats = (el, how = /fixed|sticky/) => {
    for (let e = el; e && e !== document.body && e !== top(); e = e.parentElement) {
      if (e.matches("[popover], [role=tooltip], [role=menu], [role=listbox], [role=dialog]"))
        return true;
      if (how.test(style(e).position)) return true;
      if (style(e).position === "absolute" && +style(e).zIndex > 0) return true;
    }
    return false;
  };

  // MARK: whether there is a page to judge
  const area = (el) => {
    const b = box(el);
    const across = Math.min(b.right, innerWidth) - Math.max(b.left, 0);
    const down = Math.min(b.bottom, innerHeight) - Math.max(b.top, 0);
    return Math.max(0, across) * Math.max(0, down);
  };
  const waiting = all.some((el) => el.matches("[data-slot=skeleton], [class*=skeleton]"))
    ? "it still shows the place of content that is loading"
    : all.some((el) => el.matches("[aria-busy=true]") && area(el) > (innerWidth * innerHeight) / 3)
      ? "most of it says it is busy"
      : (top().innerText ?? "").trim().length < (opened ? 1 : 20)
        ? "it has hardly a word on it"
        : null;

  // MARK: one main action
  /** Filled in a colour that stands out from its ground: the look of a page's main button. */
  const strong = (el) => {
    const fill = rgba(style(el).backgroundColor);
    const b = box(el);
    return (
      fill[3] > 0.9 &&
      b.height >= 20 &&
      b.height <= 72 &&
      b.width <= 480 &&
      contrast(fill, behind(el)) >= 3
    );
  };
  /** Says what is chosen, not what to do: a tab, a filter, the page one is on. */
  const chosen = (el) =>
    el.matches(
      "[aria-pressed], [aria-selected], [aria-checked], [aria-current], [role=tab], [role=option]",
    ) || !!el.closest("[role=tablist], [role=radiogroup], [role=listbox], [role=grid]");
  // What sticks to an edge, a rail or a bar, is part of the page: its main button often stands there.
  const buttons = all.filter(
    (el) => el.matches(BUTTON) && !chosen(el) && !floats(el, /fixed/) && words(el) && strong(el),
  );
  /** The words one sees: for a reader each of “Add” may name its product, for the eye all are one. */
  const drawn = (el) => (el.innerText || el.value || "").replace(/\s+/g, " ").trim();
  /** Has words on it; the round Send button of a message box, say, has an icon alone. */
  const worded = (el) => drawn(el) !== "";
  const off = (el) => el.matches(":disabled, [aria-disabled=true], [data-disabled]");
  const colours = Map.groupBy(
    buttons.filter((el) => !off(el)),
    (el) => style(el).backgroundColor,
  );
  for (const same of colours.values()) {
    const [often] = [...Map.groupBy(same, (el) => drawn(el) || words(el)).values()].toSorted(
      (a, b) => b.length - a.length,
    );
    const seen = same.filter((el) => inWindow(el) && worded(el));
    if (often.length > 1) {
      const other = same.find((el) => !often.includes(el));
      add(
        "main-action-repeated",
        often[0],
        `is filled like the page's main button, ${often.length} times over${other ? `, beside ${name(other)}` : ""}. An action repeated in rows or cards is quiet: give it an outline or no fill${other ? `, and keep the fill for ${name(other)}` : ""}.`,
      );
    } else if (seen.length > 1)
      add(
        "main-action-repeated",
        seen[1],
        `is filled as strongly as ${name(seen[0])}, in the same view. Keep the fill for the one people came for and give the other an outline.`,
      );
  }

  // MARK: a dead main button
  for (const el of buttons.filter((one) => off(one) && worded(one))) {
    // At work it says so itself.
    if (el.matches("[aria-busy=true]") || /(…|\.\.\.)$/.test(words(el))) continue;
    if (el.getAnimations({ subtree: true }).some((a) => a.playState === "running")) continue;
    // An edit form's Save waits for a change, and the kit's Button marks it so: `unchanged`.
    if (el.hasAttribute("data-unchanged")) continue;
    const linked = (el.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .some((id) => document.getElementById(id)?.innerText?.trim());
    const b = box(el);
    const beside = all.some((e) => {
      if (e.children.length > 0 || e.closest(CONTROL) || e.closest("label")) return false;
      if (words(e).length < 5) return false;
      const q = box(e);
      const apart = Math.max(
        q.left - b.right,
        b.left - q.right,
        q.top - b.bottom,
        b.top - q.bottom,
      );
      return apart >= 0 && apart <= 24;
    });
    if (!linked && !beside && !el.title)
      add(
        "dead-main-button",
        el,
        "is off and doesn't say why. Keep it on and let it name what is missing when pressed; if it has to be off, put the reason beside it and link it with `aria-describedby`.",
      );
  }

  // MARK: edges, shadows and boxes
  /** The shadows of an element: offset, blur, spread in px and their strength. */
  const shadows = (el) =>
    (style(el).boxShadow.match(/(?:[a-z-]+\([^)]*\)|#\w+)[^,]*/g) ?? [])
      .filter((one) => !/\binset\b/.test(one))
      .map((one) => {
        const colour = /^(?:[a-z-]+\([^)]*\)|#\w+)/.exec(one)[0];
        const [x, y, blur, spread] = [...one.slice(colour.length).matchAll(/-?[\d.]+(?=px)/g)].map(
          Number,
        );
        return { x, y, blur, spread, alpha: rgba(colour)[3] };
      })
      .filter((s) => s.alpha > 0.02);
  const SIDES = ["Top", "Right", "Bottom", "Left"];
  /** A line round it, drawn as a border or as a ring; a dashed one marks a place to drop into. */
  const edge = (el) => {
    const s = style(el);
    const sides = SIDES.filter(
      (side) =>
        parseFloat(s[`border${side}Width`]) > 0 &&
        s[`border${side}Style`] === "solid" &&
        rgba(s[`border${side}Color`])[3] > 0.04,
    );
    return (
      sides.length === 4 ||
      shadows(el).some((one) => one.blur === 0 && one.spread > 0 && one.spread <= 3)
    );
  };
  /** A box that holds content: no control, no picture, no table, and not the window's own frame. */
  const holds = (el) => {
    const b = box(el);
    // A code block: what it says is mostly code, whatever its padding or its Copy button.
    // Its text, not its name: a block that scrolls is named for a screen reader.
    const length = (e) => (e.innerText ?? "").trim().length;
    const code = [...el.querySelectorAll("pre, code:not(pre code)")];
    if (code.length && code.reduce((sum, e) => sum + length(e), 0) > length(el) / 2) return false;
    // A field with its icon or its Send button in one frame is a control.
    const typed = el.querySelector("input:not([type=hidden]), textarea, [contenteditable=true]");
    if (typed && ![el, ...el.querySelectorAll("*")].some((e) => own(e) && !e.closest(CONTROL)))
      return false;
    return (
      b.width >= 120 &&
      b.height >= 44 &&
      // A sheet taller than the window scrolls with the page: it is a box, not the window's frame.
      (b.height > innerHeight || b.width * b.height < innerWidth * innerHeight * 0.6) &&
      !el.matches(
        `${CONTROL}, label, table, pre, code, kbd, img, video, canvas, iframe, fieldset`,
      ) &&
      !el.querySelector(":scope > input, :scope > textarea") &&
      // Hidden from a screen reader is a drawing of a box, not one that holds anything.
      !el.closest("table, pre, label, [aria-hidden=true]")
    );
  };
  const cards = all.filter(
    (el) =>
      (holds(el) ||
        (el.matches("button, a[href]") && box(el).height >= 60 && box(el).width >= 120)) &&
      !floats(el) &&
      edge(el),
  );
  const raised = cards.filter((el) =>
    shadows(el).some((one) => one.blur > 0 && one.blur <= 12 && one.y > 0),
  );
  if (raised.length)
    add(
      "edge-and-shadow",
      raised[0],
      "has a line round it and a small shadow under it. A card is a quiet fill or a line, never a line with a small shadow: take the shadow away. Under the pointer its ground may change.",
      raised.length - 1,
    );
  const inner = cards.filter((el) => cards.some((other) => other !== el && other.contains(el)));
  if (inner.length)
    add(
      "box-in-box",
      inner[0],
      `is a box with a line round it inside another, ${name(cards.findLast((other) => other !== inner[0] && other.contains(inner[0])))}. One level is enough: part what is inside with space or one line between.`,
      inner.length - 1,
    );

  // MARK: against the page's edge
  /** The smallest margins on our own pages, in px: of words, as in the title row, and of a control's
   * side, as in a sidebar. A PageFrame gives 16 or 24. */
  const MARGIN = { words: 12, side: 8 };
  /** Has a gutter of its own, or draws: code, an editor, a picture. */
  const OWN = "pre, code, svg, [contenteditable=true], [role=grid], [aria-hidden=true]";
  /** How near a box comes to a side of the page. What slides sideways has no fixed place there. */
  const near = (el, b, from) => {
    const seen = left(el, b, from);
    const gone = seen.r - seen.l < 2 || seen.b - seen.t < 2;
    if (gone || seen.scrollX || seen.l < -1 || seen.r > innerWidth + 1) return Infinity;
    return Math.min(seen.l, innerWidth - seen.r);
  };
  /** Its side can be seen: its own, or for a field the frame it shares with an icon or a unit. */
  const sided = (el) =>
    [el, el.matches("input, textarea") && el.parentElement].find((e) => e && wall(e));
  if (!opened && top() === document.body) {
    const close = new Map();
    const put = (el, gap, least) =>
      gap < least - 0.5 && close.set(el, Math.min(gap, close.get(el) ?? gap));
    const stays = (el) => !el.closest(OWN) && !floats(el, /fixed/);
    for (const { el, box: line } of lines())
      if (stays(el)) put(el, near(el, line, el), MARGIN.words);
    for (const el of all) {
      // A chosen row's fill, and what is as wide as the page, run to the edge on purpose.
      if (!el.matches(CONTROL) || !stays(el) || chosen(el)) continue;
      const side = sided(el);
      if (side && box(side).width < innerWidth - 2) put(el, near(side, box(side)), MARGIN.side);
    }
    const [first] = [...close].toSorted(([, one], [, other]) => one - other);
    if (first)
      add(
        "against-the-edge",
        first[0],
        `stands ${Math.max(0, Math.round(first[1]))} px from the page's edge at ${innerWidth} px. Put what is under the title into a \`PageFrame\`, which gives it its margin; without the kit, give the page a padding of 16 px. A row's fill or a line may run to the edge, words and controls may not.`,
        close.size - 1,
      );
  }

  // MARK: the same on every card
  const path = (el, card) => {
    const steps = [];
    for (let e = el; e !== card; e = e.parentElement) steps.push(`${e.tagName}.${e.className}`);
    return steps.join(" ");
  };
  const lists = new Set();
  let long = 0;
  for (const el of all) {
    const list = el.parentElement;
    if (!list || lists.has(list) || el.closest("table, [role=grid], nav, select")) continue;
    lists.add(list);
    const items = [...list.children].filter((e) => shown(e) && box(e).height >= 40 && words(e));
    if (items.length < 4) continue;
    const kind = Map.groupBy(items, (e) => `${e.tagName}|${Math.round(box(e).width)}`);
    const [rows] = [...kind.values()].toSorted((a, b) => b.length - a.length);
    if (rows.length < 4) continue;
    long++;
    const texts = new Map();
    for (const row of rows)
      for (const e of [row, ...row.querySelectorAll("*")]) {
        // The words inside a drawing, a chart's axis say, are the drawing's.
        if (
          e.closest("svg") ||
          !own(e) ||
          !shown(e) ||
          forReaders(e) ||
          e.closest(CONTROL) !== row.closest(CONTROL)
        )
          continue;
        const key = `${path(e, row)}|${e.innerText.replace(/\s+/g, " ").trim()}`;
        texts.set(key, [...(texts.get(key) ?? []), { e, row }]);
      }
    for (const same of texts.values()) {
      const on = new Set(same.map((one) => one.row)).size;
      const { e, row } = same[0];
      if (on < 4 || on < rows.length * 0.8 || words(e).length < 2) continue;
      // A name in front of a value, or a unit behind it, is no fact of its own.
      const b = box(e);
      const chip = rgba(style(e).backgroundColor)[3] > 0.03 || edge(e);
      const partner = [...row.querySelectorAll("*")].some((o) => {
        if (o === e || o.contains(e) || e.contains(o) || !own(o) || !shown(o)) return false;
        const q = box(o);
        const level = q.top < b.bottom && q.bottom > b.top;
        const under =
          q.top >= b.bottom - 1 && q.top - b.bottom < 10 && Math.abs(q.left - b.left) < 4;
        return level || under;
      });
      if (partner && !chip) continue;
      add(
        "same-on-every-card",
        e,
        `stands on ${on} of ${rows.length} cards. What is the same everywhere hides what differs: say it once above the list, or only where it differs.`,
      );
    }
  }
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  // The buttons that repeat name the state best: “Add” eight times, or “Quantity +1”.
  const repeated = [
    ...Map.groupBy(
      all.filter((el) => el.matches(BUTTON) && drawn(el)),
      drawn,
    ),
  ]
    .filter(([, same]) => same.length > 1)
    .toSorted(([, a], [, b]) => b.length - a.length)
    .slice(0, 3)
    .map(([said, same]) => `${same.length} times “${said.slice(0, 24)}”`);
  const looked = [
    plural(buttons.length, "filled button"),
    ...repeated,
    plural(cards.length, "box with a line", "boxes with a line"),
    plural(long, "long list"),
  ].join(", ");
  return { found, looked, waiting };
}
