// What look.mjs measures inside the drawn page. Runs in the page, so it uses nothing from outside.
//
// Every check here was tried on sound screens first, because an Agent repairs what it is told: a
// false alarm costs more than a miss. Two checks were tried and taken out again, so don't add them:
// - A target smaller than 24 px. Half of the kit's sound screens have one: a switch 18 px high, a
//   link in a line of text, a small button whose hit area is larger than what is drawn.
// - A control without a name. It called charts and other drawings that only take the focus, while no
//   judged page had the fault.
export function inPage() {
  const CONTROL =
    'button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=radio], [role=combobox], [tabindex="0"]';
  const FIELD =
    "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range]):not([type=file]):not([type=button]):not([type=submit]), textarea";
  const TYPED = /^(text|search|textarea|number|email|tel|url|password)$/;
  const style = (el) => getComputedStyle(el);
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return (
      box.width > 1.5 &&
      box.height > 1.5 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };
  // Kept for screen readers and hidden from the eye: a clipped box of a pixel around the words. A
  // formula's copy lies a dozen elements inside it.
  const forReaders = (el) => {
    for (let e = el, n = 0; e && n < 16; e = e.parentElement, n++) {
      const s = style(e);
      const box = e.getBoundingClientRect();
      const small = box.width <= 1.5 || box.height <= 1.5;
      // A portal's wrapper has no height either, but shows what is in it.
      if (s.position === "absolute" && small && s.overflowX !== "visible") return true;
      if (s.clipPath === "inset(50%)" || /^rect\(0/.test(s.clip)) return true;
    }
    return false;
  };
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (color) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = "#000";
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const words = (el) =>
    (el.getAttribute("aria-label") || el.innerText || el.placeholder || el.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
  const name = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const cls = el.classList.length ? `.${[...el.classList].slice(0, 2).join(".")}` : "";
    const text = words(el).slice(0, 30);
    return `<${el.tagName.toLowerCase()}${id}${id ? "" : cls}>${text ? ` “${text}”` : ""}`;
  };
  // Only a dialog that covers the page: an open <dialog> may also stand in the page as a panel.
  // The kit's carry no aria-modal: they hide the page behind them instead.
  const dialog = () =>
    [
      ...document.querySelectorAll(
        "dialog:modal, [aria-modal=true], [role=alertdialog], [data-slot=dialog-content], [data-slot=sheet-content]",
      ),
    ]
      .filter(shown)
      .at(-1);
  const top = () => dialog() ?? document.body;
  const opacity = (el) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= parseFloat(style(e).opacity);
    return o;
  };
  const shortened = (el) => {
    for (let e = el, n = 0; e && n < 5; e = e.parentElement, n++) {
      const s = style(e);
      const clamped = s.webkitLineClamp && s.webkitLineClamp !== "none";
      if (s.overflowX !== "visible" && (s.textOverflow !== "clip" || clamped)) return true;
    }
    return false;
  };
  /**
   * What clipping ancestors leave of a box, and whether a scroll brings the rest. `kept` is what is
   * left by those that no scroll moves: the ones inside the nearest box that scrolls that way. The
   * walk starts at `from`: the element itself for its own words, its parent for its whole box.
   */
  const left = (el, box, from = el.parentElement) => {
    const all = { l: box.left, t: box.top, r: box.right, b: box.bottom };
    const r = { ...all, scrollX: false, scrollY: false, kept: { ...all }, cutter: null };
    for (let e = from; e && e !== document.documentElement; e = e.parentElement) {
      const s = style(e);
      if (e === document.body && s.overflowX === "visible") break;
      const q = e.getBoundingClientRect();
      if (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) r.scrollX = true;
      if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1) r.scrollY = true;
      if (s.overflowX !== "visible") {
        r.l = Math.max(r.l, q.left);
        r.r = Math.min(r.r, q.right);
        if (!r.scrollX) [r.kept.l, r.kept.r] = [r.l, r.r];
      }
      if (s.overflowY !== "visible") {
        if (!r.scrollY && (q.bottom < r.b || q.top > r.t)) r.cutter = e;
        r.t = Math.max(r.t, q.top);
        r.b = Math.min(r.b, q.bottom);
        if (!r.scrollY) [r.kept.t, r.kept.b] = [r.t, r.b];
      }
      if (s.position === "fixed") break;
    }
    return r;
  };
  const inView = (l) => [
    Math.max(0, l.l),
    Math.max(0, l.t),
    Math.min(innerWidth, l.r),
    Math.min(innerHeight, l.b),
  ];
  /** Words drawn inside a small icon that is hidden from readers, such as a calendar's day. */
  const inIcon = (el) => {
    const svg = el.closest('svg[aria-hidden="true"]');
    return svg && Math.max(svg.clientWidth, svg.clientHeight) <= 32;
  };
  const lines = function* () {
    const walk = document.createTreeWalker(top(), NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement;
      if (
        !/\S/.test(walk.currentNode.data) ||
        !el ||
        /^(script|style|noscript|option)$/i.test(el.tagName)
      )
        continue;
      if (!shown(el) || forReaders(el) || inIcon(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const box of range.getClientRects())
        if (box.width >= 2 && box.height >= 2)
          yield { el, box, text: walk.currentNode.data.trim() };
    }
  };
  /** The colour an element stands on, the app's own page behind the frame included. */
  const behind = (el) => {
    for (let e = el.parentElement; ; e = e.parentElement) {
      if (!e) {
        const frame = document.defaultView.frameElement;
        for (let f = frame; f; f = f.parentElement) {
          const c = rgba(f.ownerDocument.defaultView.getComputedStyle(f).backgroundColor);
          if (c[3] > 0.5) return c;
        }
        return [255, 255, 255, 1];
      }
      const c = rgba(style(e).backgroundColor);
      if (c[3] > 0.5) return c;
    }
  };
  /** Has a side one can see: a line, a picture, or a fill that differs from the ground. */
  const wall = (el) => {
    const s = style(el);
    if (/^(img|svg|canvas|video)$/i.test(el.tagName)) return true;
    if (
      parseFloat(s.borderLeftWidth) > 0 &&
      s.borderLeftStyle !== "none" &&
      rgba(s.borderLeftColor)[3] > 0.05
    )
      return true;
    const fill = rgba(s.backgroundColor);
    if (fill[3] < 0.02) return false;
    const ground = behind(el);
    return [0, 1, 2].some((i) => Math.abs(fill[i] - ground[i]) * fill[3] > 3);
  };
  /** Shows nothing itself: the invisible edge between two panes one drags, an area that takes clicks. */
  const blank = (el) =>
    !/^(input|textarea|select)$/i.test(el.tagName) &&
    !el.innerText?.trim() &&
    ![el, ...el.querySelectorAll("*")].some(
      (e) => wall(e) || rgba(style(e).backgroundColor)[3] > 0.05,
    );
  /** Stands in a bar of its own, with a line under it or a fill, that runs on beyond the content. */
  const inBar = (head, from) => {
    for (let e = head; e && e !== document.body; e = e.parentElement) {
      const s = style(e);
      const line = parseFloat(s.borderBottomWidth) > 0 && rgba(s.borderBottomColor)[3] > 0.05;
      if ((line || wall(e)) && e.getBoundingClientRect().left < from - 8) return true;
    }
    return false;
  };
  /** The left edges a reader sees in an element: the sides of drawn boxes and the starts of its lines. */
  const edges = (el, found = []) => {
    if (!shown(el) || forReaders(el) || el.getBoundingClientRect().top > innerHeight) return found;
    if (wall(el) && el.getBoundingClientRect().width < innerWidth - 2)
      found.push(el.getBoundingClientRect().left);
    for (const n of el.childNodes)
      if (n.nodeType === 3 && /\S/.test(n.data)) {
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) found.push(r.left);
      } else if (n.nodeType === 1) edges(n, found);
    return found;
  };
  /** What stands under a page's head: the first thing after it, or after what holds it, further down. */
  const under = (head) => {
    const bottom = head.getBoundingClientRect().bottom;
    for (let e = head; e && e !== document.body; e = e.parentElement) {
      if (e !== head && wall(e) && e.getBoundingClientRect().width < innerWidth - 2) return [];
      const next = [];
      for (let n = e.nextElementSibling; n; n = n.nextElementSibling)
        if (
          shown(n) &&
          style(n).position !== "fixed" &&
          n.getBoundingClientRect().top >= bottom - 1
        )
          next.push(...edges(n));
      if (next.length) return next;
    }
    return [];
  };

  const DATE = /\d{4}[-./]\d{1,2}[-./]\d{1,2}/g;
  // Not the end of a time or a date, whose next word may begin like a unit: "14:30 本机", "12/24 周四".
  const AMOUNT =
    /(?<![\d:/.-])\d[\d,.]*\s?(?:%|公斤|千克|毫升|分钟|小时|[个件包盒瓶袋斤克元次笔天周月年日号页条人张本台份]|(?:kg|ml|km|GB|MB)\b)/g;
  const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
  /** The first number on screen that a line's end parts from its unit, or a date from its day. */
  const torn = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !/\d/.test(n.data)) continue;
      const ends = new Set([...segmenter.segment(n.data)].map((w) => w.index + w.segment.length));
      // 7 日志 is no date: the unit has to end a word.
      const amounts = [...n.data.matchAll(AMOUNT)].filter((m) => ends.has(m.index + m[0].length));
      for (const m of [...n.data.matchAll(DATE), ...amounts]) {
        const range = document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const boxes = [...range.getClientRects()].filter((r) => r.width > 1);
        if (boxes.some((r) => r.top - boxes[0].top > boxes[0].height / 2)) return m[0];
      }
    }
    return "";
  };
  /**
   * Lists of bars whose full lengths differ though the rows that hold them are equally wide: the
   * first bar of each, with the shortest and longest. Bars in cards of their own aren't one list.
   */
  const uneven = () => {
    const tracks = [...top().querySelectorAll("*")].filter((el) => {
      const [a, b] = [el, el.firstElementChild].map((e) => e?.getBoundingClientRect());
      return (
        b &&
        a.width >= 40 &&
        a.height >= 3 &&
        a.height <= 20 &&
        !el.innerText?.trim() &&
        Math.abs(a.left - b.left) < 2 &&
        Math.abs(a.height - b.height) < 3 &&
        b.width <= a.width + 1 &&
        shown(el) &&
        [el, el.firstElementChild].every((e) => rgba(style(e).backgroundColor)[3] > 0.05)
      );
    });
    const lists = new Map();
    for (const el of tracks) {
      let list = el.parentElement;
      while (list && tracks.filter((t) => list.contains(t)).length < 3) list = list.parentElement;
      if (list) lists.set(list, [...(lists.get(list) ?? []), el]);
    }
    const spread = (all) => Math.max(...all) - Math.min(...all);
    return [...lists].flatMap(([list, bars]) => {
      const rows = [...list.children].filter((row) => bars.some((el) => row.contains(el)));
      if (rows.length < 3 || spread(rows.map((row) => row.getBoundingClientRect().width)) > 2)
        return [];
      const boxes = bars.map((el) => el.getBoundingClientRect());
      const widths = boxes.map((b) => b.width);
      const [least, most] = [Math.min(...widths), Math.max(...widths)];
      const stacked = boxes.every((b) => Math.abs(b.left - boxes[0].left) < 2);
      return stacked && most - least > 6 ? [{ el: bars[0], least, most }] : [];
    });
  };

  /** A figure by itself, with its currency or unit: “$1,219.00”, “-3”, “12 %”. */
  const figure = (text) =>
    /^[^\p{L}\d]{0,3}\p{L}{0,3}[^\p{L}\d]{0,3}\d[\d\s,.]*[^\d]{0,3}$/u.test(text);
  const SUM = /^(合计|总计|总价|总额|小计|应付|(grand |sub)?totals?\b|sum\b)/i;
  /** The nearest box round an element that can be scrolled sideways now, itself included. */
  const slider = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement)
      if (/auto|scroll/.test(style(e).overflowX) && e.scrollWidth > e.clientWidth + 1) return e;
    return null;
  };
  /** How far a box reaches beyond what its slider shows without a scroll. */
  const beyond = (box, frame) => {
    const from = frame.getBoundingClientRect().left + frame.clientLeft;
    return Math.max(box.right - from - frame.clientWidth, from - box.left);
  };
  /**
   * Whether a figure is the sum of a row or line that begins with “Total”. A row with a sum under
   * every column, and a table of many columns, are meant to slide.
   */
  const isTotal = (el, frame) => {
    const cells = el.closest("table")?.rows[0]?.cells ?? [];
    if (cells.length > 8) return false;
    for (let e = el, n = 0; e && e !== frame && n < 6; e = e.parentElement, n++) {
      const said = words(e);
      if (said.length > 60) return false;
      if (SUM.test(said)) return (said.match(/\d[\d,.]*/g) ?? []).length <= 2;
    }
    return false;
  };
  /**
   * A table that slides sideways only because of one or two columns of words, which could wrap: the
   * widest of them. One with many columns, or whose figures alone need the room, is meant to slide.
   */
  const pushedBy = (table, frame) => {
    const rows = [...table.rows].filter((row) => shown(row) && row.cells.length > 1);
    const most = Math.max(0, ...rows.map((row) => row.cells.length));
    const full = rows.filter((row) => row.cells.length === most);
    if (full.length < 2) return null;
    const spare = full[0].cells;
    const columns = [...spare].map((head, i) => {
      const cells = full.slice(1).map((row) => row.cells[i]);
      const worded = cells.filter(
        (c) => /\p{L}{2}/u.test(words(c)) && !figure(words(c)) && !c.querySelector(CONTROL),
      );
      const wide = head.getBoundingClientRect().width;
      const need = parseFloat(style(head).fontSize) * 10;
      return { head, wide, spare: worded.length * 2 > cells.length ? Math.max(0, wide - need) : 0 };
    });
    const over = table.getBoundingClientRect().width - frame.clientWidth;
    const two = columns.toSorted((a, b) => b.spare - a.spare).slice(0, 2);
    return two[0].spare + (two[1]?.spare ?? 0) >= over ? two[0] : null;
  };
  /** As high as its data says, such as a meeting in a calendar: it can't grow with its text. */
  const measured = (e) => {
    const s = style(e);
    return /absolute|fixed/.test(s.position) || !!e.style.height || s.gridRowStart !== "auto";
  };
  /** A bar whose length is its data, in its track or in a grid: its label may be longer. */
  const bar = (e, q) => {
    const p = e.parentElement.getBoundingClientRect();
    const track = Math.abs(p.left - q.left) < 7 && p.height - q.height < 13 && p.height >= q.height;
    return (
      p.width > q.width + 2 && q.height <= 40 && (track || style(e).gridColumnStart !== "auto")
    );
  };
  /** The box with sides one can see that a line of text stands in, when nothing clips it before. */
  const cardOf = (el, walls) => {
    for (let e = el; e && e !== document.body && e !== top(); e = e.parentElement) {
      const s = style(e);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") return null;
      if (!walls.has(e))
        walls.set(e, s.display !== "inline" && s.display !== "contents" && wall(e));
      const q = e.getBoundingClientRect();
      const free = /absolute|fixed/.test(s.position);
      if (walls.get(e)) {
        if (bar(e, q)) continue;
        return q.width < 48 || q.height < 16 || (free && q.height < 40) ? null : { e, q };
      }
      if (free) return null;
    }
    return null;
  };
  /** Moves with the window or lies over the page on purpose. */
  const layered = (el, common) => {
    for (let e = el; e && e !== common; e = e.parentElement)
      if (
        /fixed|sticky/.test(style(e).position) ||
        e.matches("[role=menu],[role=listbox],[role=tooltip],[role=dialog],[popover],dialog")
      )
        return true;
    return false;
  };
  /** Of two lines whose boxes meet: whether both are painted there, so neither can be read. */
  const mingled = (a, b, meet) => {
    let common = a.el;
    while (!common.contains(b.el)) common = common.parentElement;
    if (layered(a.el, common) || layered(b.el, common)) return false;
    const places = [];
    for (let e = a.el; e; e = e.parentElement) places.push([e, e.scrollLeft, e.scrollTop]);
    const was = a.el.getBoundingClientRect();
    if (meet.y < 0 || meet.y >= innerHeight || meet.x < 0 || meet.x >= innerWidth)
      a.el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const now = a.el.getBoundingClientRect();
    const pile = document.elementsFromPoint(
      meet.x + now.left - was.left,
      meet.y + now.top - was.top,
    );
    for (const [e, x, y] of places) [e.scrollLeft, e.scrollTop] = [x, y];
    const [i, j] = [a, b].map(({ el }) => pile.indexOf(el)).sort((x, y) => x - y);
    if (i < 0) return false;
    return !pile
      .slice(i, j)
      .some(
        (e) =>
          (style(e).backgroundImage !== "none" ? 1 : rgba(style(e).backgroundColor)[3]) *
            opacity(e) >
            0.5 || /^img$/i.test(e.tagName),
      );
  };
  /** The lines that lie over another one, the first of each pair of elements. */
  const mingle = (all) => {
    const found = [];
    const met = new Set();
    const byTop = all.toSorted((a, b) => a.t - b.t);
    for (let i = 0; i < byTop.length; i++)
      for (let j = i + 1; j < byTop.length && byTop[j].t < byTop[i].b; j++) {
        const [a, b] = [byTop[i], byTop[j]];
        if (a.el === b.el || met.has(a.el) || met.has(b.el)) continue;
        const wide = Math.min(a.r, b.r) - Math.max(a.l, b.l);
        const high = Math.min(a.b, b.b) - Math.max(a.t, b.t);
        if (wide < 4 || high < 0.4 * Math.min(a.b - a.t, b.b - b.t)) continue;
        const meet = { x: Math.max(a.l, b.l) + wide / 2, y: Math.max(a.t, b.t) + high / 2 };
        if (!mingled(a, b, meet)) continue;
        met.add(a.el).add(b.el);
        found.push({ a, b, wide });
      }
    return found;
  };
  const scales = (e) => {
    const s = style(e);
    const { a, b } = new DOMMatrixReadOnly(s.transform);
    return Math.abs(Math.hypot(a, b) - 1) > 0.01 || !/^(none|1)$/.test(s.scale) || s.zoom !== "1";
  };
  /** A small picture of a page, such as a template's: cut on purpose. */
  const preview = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) if (scales(e)) return true;
    return false;
  };
  /** Shows a part on purpose: it fades out at its lower edge, or has a button for the rest. */
  const opens = (box) => {
    const edge = box.getBoundingClientRect().bottom;
    const fades = (e, part) => /gradient/.test(getComputedStyle(e, part).backgroundImage);
    const veil = (e) => {
      const q = e.getBoundingClientRect();
      return q.top < edge && q.bottom > edge - 3 && fades(e);
    };
    return (
      style(box).maskImage !== "none" ||
      fades(box, "::after") ||
      fades(box, "::before") ||
      [...box.querySelectorAll("*"), ...(box.parentElement?.children ?? [])].some(
        (e) => e !== box && veil(e),
      ) ||
      [...(box.parentElement?.querySelectorAll("[aria-expanded], summary") ?? [])].some(shown)
    );
  };

  /** What a script keeps moving, found out once. */
  const restless = new WeakSet();
  let focused = null;
  let met = new WeakSet();
  let field = null;
  /** The words on screen, but for what stands in the field itself. */
  const said = (el) =>
    (dialog() ?? document.body).innerText +
    (el.validationMessage && el.type !== "number" ? el.validationMessage : "");
  window.__look = {
    /**
     * Waits for the page to come to rest: nothing on its way, and every box in one place for half a
     * second, since a chart is often drawn anew only some time after the window changed. What moves
     * for ever isn't waited for: a spinner is left out at once, and what a script keeps moving costs
     * four seconds the first time and none after that.
     */
    async still() {
      const running = document
        .getAnimations()
        .filter((a) => a.playState === "running" && a.effect?.target);
      const endless = running
        .filter((a) => !Number.isFinite(a.effect.getComputedTiming().endTime))
        .map((a) => a.effect.target);
      const places = new Map();
      const moved = new Map();
      /** How many boxes stand elsewhere than at the last reading. */
      const changes = () => {
        let count = 0;
        for (const el of [...document.querySelectorAll("body *")].slice(0, 3000)) {
          if (restless.has(el)) continue;
          const b = el.getBoundingClientRect();
          const place = [b.left, b.top, b.right, b.bottom].map(Math.round).join();
          if (places.get(el) === place) continue;
          places.set(el, place);
          if (endless.some((e) => e.contains(el))) continue;
          moved.set(el, performance.now());
          count++;
        }
        return count;
      };
      const moving = () =>
        document
          .getAnimations()
          .some(
            (a) =>
              a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime),
          );
      const end = performance.now() + 4000;
      for (let same = 0; same < 3;) {
        same = changes() === 0 && !moving() ? same + 1 : 0;
        if (performance.now() > end) {
          for (const [el, when] of moved) if (when > end - 1000) restless.add(el);
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 170));
      }
      return 0;
    },
    /** Every colour at once where it is going: read on its way, an ink is paler than it ends up. */
    atOnce() {
      const sheet = document.createElement("style");
      sheet.textContent = "*,*::before,*::after{transition:none!important}";
      document.head.append(sheet);
      return 0;
    },
    hideLetters(on) {
      document.getElementById("look-no-letters")?.remove();
      if (!on) return;
      const sheet = document.createElement("style");
      sheet.id = "look-no-letters";
      sheet.textContent =
        "*,*::before,*::after,*::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}svg text{fill:transparent!important}";
      document.head.append(sheet);
    },
    texts(only) {
      const out = [];
      const put = (el, box, color, size, large) => {
        const seen = inView(left(el, box));
        if (
          only &&
          !(
            box.left >= only[0] - 1 &&
            box.right <= only[2] + 1 &&
            box.top >= only[1] - 1 &&
            box.bottom <= only[3] + 1
          )
        )
          return;
        out.push({
          who: name(el),
          // The kit's own quiet ink on its own chosen row is the kit's matter.
          kit: el.matches("[data-slot=item-description]"),
          seen,
          color,
          opacity: opacity(el),
          size,
          large,
          off: !!el.closest(":disabled, [aria-disabled=true]"),
        });
      };
      for (const { el, box, text } of lines()) {
        // A mark between two words carries nothing to read.
        if (!/[\p{L}\p{N}]/u.test(text)) continue;
        const s = style(el);
        const size = parseFloat(s.fontSize);
        const ink = el instanceof SVGElement ? s.fill : s.webkitTextFillColor || s.color;
        put(el, box, rgba(ink), size, size >= 24 || (+s.fontWeight >= 700 && size >= 18.66));
      }
      for (const el of top().querySelectorAll(`${FIELD}, select`)) {
        if (!shown(el) || !el.value) continue;
        const s = style(el);
        const size = parseFloat(s.fontSize);
        const box = el.getBoundingClientRect();
        const middle = box.top + box.height / 2;
        const start = box.left + parseFloat(s.paddingLeft);
        put(
          el,
          new DOMRect(start, middle - size / 2, Math.min(40, box.width / 2), size),
          rgba(s.color),
          size,
          false,
        );
      }
      return out;
    },
    /** For look-design.mjs, which measures the same page. */
    tools: { style, shown, rgba, name, words, behind, top, forReaders, lines, left, wall },
    dialogOpen: () => Boolean(dialog()),
    layout(state) {
      const out = [];
      const add = (kind, el, text) =>
        out.push({ key: `${kind} ${name(el)}`, text: `${name(el)} ${text}` });
      const root = document.scrollingElement;
      const sideways = Math.max(root.scrollWidth, document.body.scrollWidth) - innerWidth;
      const outside = new Set();
      for (const el of top().querySelectorAll(CONTROL)) {
        if (!shown(el) || forReaders(el) || blank(el)) continue;
        const box = el.getBoundingClientRect();
        const rest = left(el, box);
        const over = box.right - innerWidth;
        if (over > 2 && !rest.scrollX) {
          outside.add(el);
          add(
            "outside",
            el,
            `ends ${Math.round(over)} px outside the page at ${innerWidth} px${sideways > 1 ? ", and the whole page scrolls sideways" : ""}. Let it shrink (\`min-width: 0; max-width: 100%\`) or its row wrap.`,
          );
        } else if (box.right - rest.kept.r > 4 && rest.kept.r > rest.kept.l)
          add(
            "cut",
            el,
            `is cut ${Math.round(box.right - rest.kept.r)} px short by the box around it at ${innerWidth} px. Let the row wrap or scroll.`,
          );
      }
      const drawn = new Set();
      const walls = new Map();
      const placed = [];
      for (const { el, box, text } of lines()) {
        const rest = left(el, box, el);
        const hidden = el.closest('[aria-hidden="true"]');
        // A faint watermark behind a text doesn't hide it.
        const inked = !hidden && rgba(style(el).color)[3] * opacity(el) >= 0.3;
        if (inked && !(el instanceof SVGElement) && rest.r - rest.l > 2 && rest.b - rest.t > 2)
          placed.push({ el, text, l: rest.l, t: rest.t, r: rest.r, b: rest.b });
        if ([...outside].some((o) => o.contains(el)) || drawn.has(el) || shortened(el)) continue;
        const tell = (kind, said) => {
          drawn.add(el);
          add(kind, el, said);
        };
        const { kept } = rest;
        const gone = box.bottom - kept.b;
        const frame = rest.scrollX ? slider(el) : null;
        const away = frame ? beyond(box, frame) : 0;
        if (box.right > innerWidth + 1.5 && !rest.scrollX)
          tell(
            "outside",
            `runs ${Math.round(box.right - innerWidth)} px outside the page at ${innerWidth} px. Let it wrap: \`min-width: 0; overflow-wrap: anywhere\`.`,
          );
        else if (box.right - kept.r > 2 && text.length > 1)
          tell(
            "cut",
            `is cut ${Math.round(box.right - kept.r)} px short at ${innerWidth} px. ${el instanceof SVGElement ? "Give the drawing more room at that side, or fewer labels." : "Let it wrap, or shorten it with \`text-overflow: ellipsis\`."}`,
          );
        else if (kept.l - box.left > 2 && box.right > kept.l + 2 && text.length > 1)
          tell(
            "cut",
            `loses its first ${Math.round(kept.l - box.left)} px at ${innerWidth} px. Let it wrap, or give it the room.`,
          );
        else if (
          !hidden &&
          text.length > 1 &&
          gone > 0.35 * box.height &&
          (gone < 0.9 * box.height || el.getBoundingClientRect().top < kept.b - box.height) &&
          !measured(rest.cutter) &&
          !preview(el) &&
          !opens(rest.cutter)
        )
          tell(
            "cut",
            `loses ${gone < 0.9 * box.height ? "part of a line" : "its last lines"} at ${innerWidth} px: the box round it is too low, and it doesn't scroll. Let the box grow with its text.`,
          );
        else if (
          away > 2 &&
          figure(text) &&
          style(frame).scrollSnapType === "none" &&
          isTotal(el, frame)
        )
          tell(
            "unseen",
            `is a total, and ${away >= box.width ? "all" : `${Math.round(away)} px`} of it is out of sight at ${innerWidth} px until one scrolls its box sideways (${frame.scrollWidth} px in ${frame.clientWidth}). Let long words wrap (\`overflow-wrap: anywhere\`), or stack the row on a small screen.`,
          );
        else if (
          frame &&
          box.width > frame.clientWidth + 2 &&
          !el.closest("pre, code, table, [contenteditable]") &&
          // A log's lines stay whole, as code does.
          !/^pre/.test(style(el).whiteSpace) &&
          !/mono|menlo|consol|courier/i.test(style(el).fontFamily.split(",")[0])
        )
          tell(
            "unseen",
            `is one line of ${Math.round(box.width)} px in a box of ${frame.clientWidth} px at ${innerWidth} px, so its end is out of sight until one scrolls sideways. Let it wrap: \`overflow-wrap: anywhere\`.`,
          );
        else if (!(el instanceof SVGElement)) {
          const card = cardOf(el, walls);
          if (!card) continue;
          const side = Math.max(box.right - card.q.right, card.q.left - box.left);
          const below = measured(card.e) ? 0 : (box.top + box.bottom) / 2 - card.q.bottom;
          if (side > 2 || below > 0)
            tell(
              "card",
              `reaches ${side > 2 ? `${Math.round(side)} px` : `${Math.round(box.bottom - card.q.bottom)} px at the bottom`} out of the box it stands in, ${name(card.e).replace(/ “[^]*$/, "")}, at ${innerWidth} px. ${side > 2 ? "Let it wrap: \`min-width: 0; overflow-wrap: anywhere\`." : "Let the box grow with its text: no fixed height."}`,
            );
        }
      }
      // Beside parts of the kit, a table that none of them drew.
      if (document.querySelector("[data-slot]"))
        for (const table of top().querySelectorAll("table:not([data-slot])"))
          if (shown(table) && !table.closest("[data-slot=markdown], [data-slot=calendar]"))
            add(
              "own",
              table,
              "is a table of the page's own. Write the kit's `Table` (kit/table.md): it slides in a box of its own on a phone, and its rows and heads look like every other table's.",
            );
      // On a phone a table may slide; in a wide window there is room for a few columns.
      for (const table of innerWidth < 1000 ? [] : top().querySelectorAll("table")) {
        const frame = shown(table) && slider(table);
        if (!frame || [...drawn].some((el) => table.contains(el))) continue;
        const column = pushedBy(table, frame);
        if (column)
          add(
            "unseen",
            table,
            `is ${Math.round(table.getBoundingClientRect().width)} px wide in a box of ${frame.clientWidth} px at ${innerWidth} px, so its last columns are out of sight, though it would fit: the column “${words(column.head).slice(0, 20)}” takes ${Math.round(column.wide)} px. Let its words wrap: \`white-space: normal; overflow-wrap: anywhere\`.`,
          );
      }
      for (const { a, b, wide } of mingle(placed.slice(0, 3000)))
        add(
          "over",
          a.el,
          `and ${name(b.el)} lie over each other for ${Math.round(wide)} px at ${innerWidth} px, so neither can be read. Give each its own room: let the row wrap, and place neither by hand.`,
        );
      for (const el of new Set([...lines()].map((l) => l.el))) {
        const value = torn(el);
        if (value)
          add(
            "torn",
            el,
            `breaks “${value}” in two at the end of a line at ${innerWidth} px. Keep a number with its unit, and a date in one piece: \`white-space: nowrap\` round the value.`,
          );
      }
      for (const { el, least, most } of uneven())
        add(
          "bars",
          el,
          `and the bars under it are ${Math.round(least)} to ${Math.round(most)} px long when full, so their lengths can't be compared. Give the text beside them a column of one width.`,
        );
      if (sideways > 1 && !out.length)
        out.push({
          key: "sideways",
          text: `The page scrolls sideways by ${Math.round(sideways)} px at ${innerWidth} px. Find what is wider than the window.`,
        });
      // A field that can't show its own example, or three characters of an answer.
      const measure = document.createElement("canvas").getContext("2d");
      for (const el of top().querySelectorAll(FIELD)) {
        if (!shown(el) || el.tagName === "TEXTAREA" || /date|time|month|week/.test(el.type))
          continue;
        const s = style(el);
        const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        measure.font = s.font;
        const need = measure.measureText(el.placeholder).width;
        if (
          state !== "narrow, largest text" &&
          !el.value &&
          el.placeholder &&
          need > room + parseFloat(s.fontSize) / 2 &&
          s.textOverflow === "clip"
        )
          add(
            "example",
            el,
            `shows only ${Math.round((100 * room) / need)} % of its example text at ${innerWidth} px. Widen the field or shorten the example.`,
          );
        else if (room < 3 * parseFloat(s.fontSize))
          add(
            "narrow",
            el,
            `leaves ${Math.round(room)} px for what is typed at ${innerWidth} px, less than three characters. Give it a line of its own.`,
          );
      }
      // Buttons of a dialog below its edge.
      const box = dialog();
      if (box)
        for (const el of box.querySelectorAll("button, [type=submit]")) {
          if (!shown(el)) continue;
          const q = el.getBoundingClientRect();
          const rest = left(el, q);
          if (q.top >= Math.min(rest.b, innerHeight) - 4)
            add(
              "below",
              el,
              `lies below the edge of its dialog at ${innerWidth} × ${innerHeight}, and nothing shows that there is more. Keep the dialog's buttons outside the part that scrolls.`,
            );
        }
      if (state === "wide" || state === "narrow") {
        // The page's title and what stands under it share a left edge.
        // The app's own title row belongs to its window, not to the page's container.
        const title = [...document.querySelectorAll("h1, header h2, header strong")].find(
          (el) => shown(el) && !el.closest("[data-slot=app-title-row]"),
        );
        const head = title?.closest("header") ?? title?.parentElement;
        if (title && head && !box && !/center|right|end/.test(style(title).textAlign)) {
          const own = Math.min(...edges(head));
          // What begins outside the window is a drawing that runs over its edge.
          const below = under(head).filter((e) => e >= 0);
          const content = Math.min(...below);
          const gap = Math.abs(own - content);
          // In line with a card's side or with the text inside it: both are an edge. A few pixels
          // nobody sees, and a bar across the window has an edge of its own.
          const shared = below.some((e) => Math.abs(e - own) <= 4);
          if (!shared && gap > 10 && gap < 60 && !inBar(head, content))
            add(
              "edge",
              title,
              `starts at ${Math.round(own)} px and the content under it at ${Math.round(content)} px (${innerWidth} px wide). Give both the same container, so that they share one left edge.`,
            );
        }
        // Labels of one form keep one distance to their fields.
        for (const form of document.querySelectorAll("form")) {
          const gaps = [];
          for (const label of form.querySelectorAll("label, legend, [class*=label]")) {
            if (!shown(label) || label.querySelector(CONTROL) || label.children.length > 2)
              continue;
            const a = label.getBoundingClientRect();
            const next = [...form.querySelectorAll(CONTROL)].find((c) => {
              const b = c.getBoundingClientRect();
              return (
                shown(c) &&
                b.top >= a.bottom - 2 &&
                b.top - a.bottom < 24 &&
                b.left < a.right &&
                b.right > a.left
              );
            });
            if (next) gaps.push({ label, gap: next.getBoundingClientRect().top - a.bottom });
          }
          const usual = gaps.map((g) => g.gap).sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
          for (const { label, gap } of gaps)
            if (gaps.length > 2 && gap < 2 && usual - gap >= 4)
              add(
                "label",
                label,
                `stands ${Math.max(0, Math.round(gap))} px over its field, the form's other labels ${Math.round(usual)} px. Give all the same distance.`,
              );
        }
      }
      return out;
    },
    buttons() {
      const kinds = new Map();
      for (const el of top().querySelectorAll(
        "button:not(:disabled), a[href], [role=button], [role=tab], summary",
      )) {
        if (!shown(el)) continue;
        const r = el.getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        if (
          r.top < 0 ||
          r.bottom > innerHeight ||
          !words(el) ||
          !el.contains(document.elementFromPoint(x, y))
        )
          continue;
        const s = style(el);
        const kind = `${el.className}|${s.backgroundColor}|${s.color}`;
        if (!kinds.has(kind) && kinds.size < 12)
          kinds.set(kind, { x, y, box: [r.left, r.top, r.right, r.bottom] });
      }
      return [...kinds.values()];
    },
    focusStart() {
      // A caret alone isn't a ring.
      const sheet = document.createElement("style");
      sheet.textContent = "*{caret-color:transparent!important}";
      document.head.append(sheet);
      document.activeElement?.blur();
      window.focus();
      met = new WeakSet();
      return 0;
    },
    /** What Tab has come to: "round" once it has left the page or begins again. */
    focused() {
      const el = document.activeElement;
      // Inside a frame Tab goes on, and from here it is the frame each time.
      if (!el || el === document.body || (met.has(el) && el.tagName !== "IFRAME")) return "round";
      met.add(el);
      if (!shown(el)) return null;
      focused = el;
      return { who: name(el), kind: `${el.tagName}|${el.type ?? ""}|${el.className}` };
    },
    blur: () => (focused?.blur(), 0),
    refocus: () => (focused?.focus({ focusVisible: true }), 0),
    /** The fields a person types into, by their place: first one of each kind, then the others. */
    fields() {
      const kinds = new Set();
      const all = [...top().querySelectorAll(FIELD)].filter(shown).flatMap((el, n) => {
        if (el.disabled || el.readOnly || !TYPED.test(el.type)) return [];
        const kind = [el.tagName, el.type, el.inputMode, el.maxLength, el.className].join("|");
        const first = !kinds.has(kind);
        kinds.add(kind);
        return [{ n, first, who: name(el) }];
      });
      return all.toSorted((a, b) => b.first - a.first);
    },
    /** Focuses the n-th field and gives what to type into it, or "" when it takes nothing now. */
    typeInto(n) {
      const el = [...top().querySelectorAll(FIELD)].filter(shown)[n];
      if (!el || el.disabled || el.readOnly || !TYPED.test(el.type)) return "";
      const max = el.maxLength;
      const number = el.type === "number" || /decimal|numeric/.test(el.inputMode);
      el.focus();
      if (document.activeElement !== el) return "";
      const typing = { el, before: said(el), value: el.value, landed: false };
      document.addEventListener("beforeinput", () => (typing.landed = true), {
        capture: true,
        once: true,
      });
      field = typing;
      // Into a field that holds something, or without a limit, one character: the page must stand it.
      if (el.value || (!number && !(max > 0 && max <= 500))) return number ? "1" : "a";
      return number ? "-5" : "a".repeat(max + 10);
    },
    /** Whether the key reached a field at all. */
    landed: () => field.landed,
    /**
     * Whether typing has taken all of the page away. A list that its search has emptied is none of
     * that: the field still stands, and nothing was thrown.
     */
    emptied: (threw) =>
      !document.body.innerText.trim() && (threw || !document.querySelector(FIELD)),
    /** What the page made of it. A page that says so on screen, or named its limit, is in the right. */
    typed(typed) {
      const { el, before, value } = field;
      if (!el.isConnected) return null;
      const now = el.value;
      const told = said(el) !== before || el.matches(":invalid, [aria-invalid=true]");
      const hint = (el.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText ?? "")
        .join(" ");
      const named = new RegExp(`(^|\\D)${el.maxLength}(\\D|$)`).test(
        `${hint} ${el.placeholder} ${el.closest("label")?.innerText ?? ""}`,
      );
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, value);
      el.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }),
      );
      el.blur();
      if (told || value || typed.length < 2) return null;
      if (typed === "-5")
        return now === "" || Number(now.replace(/[−–]/g, "-").replace(/[^\d.-]/g, "")) === -5
          ? null
          : {
              key: `typed ${name(el)}`,
              text: `${name(el)} turns a typed “-5” into “${now}” without a word, so a wrong figure can be saved. Keep what is typed; if it isn't allowed, refuse it beside the field, with the reason.`,
            };
      return now.length !== el.maxLength || named
        ? null
        : {
            key: `typed ${name(el)}`,
            text: `${name(el)} drops everything after ${now.length} characters without a word (\`maxlength\`). Name the limit beside the field, or take the text and refuse it there on saving.`,
          };
    },
  };
}
