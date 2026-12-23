/** Icons: one drawn set, so a page's marks share a weight and follow the text colour. */
import { attribute, type Child, type Element } from "../read/markup.js";
import { componentAt, type Source } from "../read/source.js";
import type { Hit, Rule, Surface } from "../types.js";

/** With its size: an svg without one is as wide as a heading and has no width at all in a badge. */
const DRAWING =
  '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">';

const DRAWN = /^(path|line|polyline|circle|rect|polygon|ellipse)$/;

export const drawnIcon: Rule = {
  id: "drawn-icon",
  level: "advice",
  weight: 15,
  surfaces: ["product", "app-tsx"],
  says: "icon drawn by hand",
  why: "Its weight and corners differ from the icons beside it.",
  how: "An svg of icon size with fixed shapes in JSX; charts, computed paths and pictures in several colours are left alone.",
  instead: {
    product: '`import { SearchIcon } from "lucide-react"`; a brand mark from `simple-icons`',
    "app-tsx": '`<GlyphIcon d={ICONS.search} />`, both from "@prismshadow/penguin-ui"',
  },
  bad: {
    surface: "app-tsx",
    path: "ui/app.tsx",
    text: 'export const Find = () => (\n  <svg viewBox="0 0 24 24">\n    <path d="M21 21l-4-4M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14" />\n  </svg>\n);\n',
  },
  good: {
    surface: "app-tsx",
    path: "ui/app.tsx",
    text: 'import { GlyphIcon, ICONS } from "@prismshadow/penguin-ui";\nexport const Find = () => <GlyphIcon d={ICONS.search} />;\n',
  },
  *find(source) {
    // A company's mark is its own drawing; no icon set redraws it.
    if (/(^|\/)(logos?|brands?)\/|logo[\w-]*\.\w+$/i.test(source.path)) return;
    for (const element of source.elements) {
      if (element.tag !== "svg" || element.language !== "jsx") continue;
      const named = componentAt(source, element.at);
      if (/Logo|Brand|Wordmark|GitHub|Google|Apple|Discord|Slack|Penguin/.test(named)) continue;
      const box = attribute(element, "viewbox")?.value;
      const size = typeof box === "string" ? Number(box.trim().split(/[\s,]+/)[2]) : NaN;
      if (!(size <= 32)) continue;
      const shapes = element.children.filter(
        (c): c is Extract<Child, { kind: "element" }> => c.kind === "element",
      );
      if (shapes.length === 0 || shapes.length !== element.children.length) continue;
      const fixed = shapes.every(
        ({ element: e }) =>
          DRAWN.test(e.tag) &&
          e.attributes.every((a) => !/^(d|points)$/.test(a.name) || a.value !== null),
      );
      if (fixed) yield { at: element.at, found: "<svg> drawn in place" };
    }
  },
};

// Arrows and key symbols (↩, ⌘) are text; emoji, dingbats and drawn shapes are pictures.
const PICTOGRAPH =
  /^\s*(?:(?![\u2190-\u23FF])\p{Extended_Pictographic}|[\u25A0-\u25FF\u2600-\u27BF])[\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Modifier}]*(?=\s|$)/u;
/** Marks that are text wherever they stand: signs, list dots, footnote marks. */
const TEXT = /^\s*[©®™✓✗•‣]/u;

/** A drawn shape such as ● or ▾, which on a plain page, where there is no icon set, is a fair mark. */
const SHAPE = /^\s*(?!\p{Extended_Pictographic})./u;

const marked = (text: string, surface: Surface) =>
  PICTOGRAPH.test(text) && !TEXT.test(text) && !(surface === "app-plain" && SHAPE.test(text));

/** Where people react with an emoji, the emoji is what they said. */
const reaction = (element: Element): boolean =>
  /reaction/i.test(`${element.tag} ${String(attribute(element, "class")?.value ?? "")}`) ||
  (element.parent !== null && reaction(element.parent));

/** Text handed to a person by an element or an assignment, with where it starts. */
function* shown(source: Source): Iterable<{ text: string; at: number }> {
  for (const element of source.elements) {
    if (reaction(element)) continue;
    for (const child of element.children)
      if (child.kind === "text") yield { text: child.text, at: child.at };
  }
  for (const part of source.code)
    for (const string of part.strings) {
      const before = part.code.slice(
        Math.max(0, string.at - part.base - 60),
        string.at - part.base - 1,
      );
      if (
        /(\.(textContent|innerText)\s*=|\b(icon|label|title|emoji|glyph)\s*[:=]\s*\{?|[?:]|\{)\s*$/.test(
          before,
        )
      )
        yield { text: string.text, at: string.at };
    }
}

export const emojiIcon: Rule = {
  id: "emoji-icon",
  level: "advice",
  weight: 18,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "emoji or symbol used as an icon",
  why: "Every system draws it differently, in colours of its own, and it ignores the theme.",
  how: "Shown text that is a pictograph, or starts with one; emoji people type are not looked at.",
  instead: {
    product: "an icon component from `lucide-react`, or a `Badge` for a state",
    "app-tsx":
      '`<GlyphIcon d={ICONS.check} />` or `<Badge tone="done">`, from "@prismshadow/penguin-ui"',
    "app-plain": `\`${DRAWING}\` with one path`,
  },
  bad: { surface: "app-plain", path: "ui/index.html", text: "<h2>🚀 Launches</h2>\n" },
  good: {
    surface: "app-plain",
    path: "ui/index.html",
    text: `<h2>${DRAWING}<path d="M4 12h16" /></svg> Launches</h2>\n`,
  },
  *find(source, { surface }) {
    for (const { text, at } of shown(source))
      if (marked(text, surface))
        yield {
          at: at + (text.length - text.trimStart().length),
          found: PICTOGRAPH.exec(text)![0].trim(),
        };
  },
};

const NAME =
  "(?:[\\w$?!.]*\\.)?[\\w$]*(?:name|title|label|user|agent|model|provider|site)[\\w$]*[?!]*";
/** The same with something to fall back on: `(title ?? "?")`. */
const OR_ELSE = `\\(\\s*${NAME}\\s*(?:\\?\\?|\\|\\|)\\s*(?:(["'\`])[^"'\`]*\\2|[\\w$.]+)\\s*\\)`;
/** `user.name.charAt(0).toUpperCase()`, alone or as one outcome of a choice, and what is called initials. */
const INITIAL = new RegExp(
  `(?:^|[?:]|(?<![\\w$])\\(|\\?\\?|\\|\\|)\\s*((?:${NAME}|${OR_ELSE})(?:\\.trim\\(\\))?\\??(?:\\.charAt\\(0\\)|\\.?\\[0\\]|\\.(?:slice|substring)\\(0,\\s*[12]\\))!?(?:\\??\\.to(?:Locale)?UpperCase\\(\\))?|[\\w$.?!]*\\b(?:monogram|initials?|firstLetter)(?:\\([\\w$.?!]*\\))?)\\s*(?=$|[:)]|\\?\\?|\\|\\|)`,
  "i",
);

export const letterIcon: Rule = {
  id: "letter-icon",
  level: "advice",
  weight: 16,
  surfaces: ["product", "app-tsx"],
  says: "first letter of a name used as an icon",
  why: "Names that share a letter look the same, and it looks like a picture that failed to load.",
  how: "An element whose content is the first character of a name.",
  instead: {
    product:
      "`<AvatarFallback>` for a person, `<AgentAvatar>` for an Agent, `<AppIcon>` for an app",
    "app-tsx": '`<UserAvatar>` or `<AgentAvatar>`, from "@prismshadow/penguin-ui"',
  },
  bad: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Mark = ({ user }: Props) => <span className="size-6">{user.name.charAt(0).toUpperCase()}</span>;\n',
  },
  good: {
    surface: "product",
    path: "row.tsx",
    text: "export const Mark = ({ user }: Props) => <Avatar><AvatarFallback />{user.name}</Avatar>;\n",
  },
  *find(source): Iterable<Hit> {
    for (const element of source.elements) yield* initials(source, element);
    for (const part of source.code)
      for (const m of part.code.matchAll(/\.(?:textContent|innerText)\s*=\s*([^;\n]+)/g)) {
        const initial = INITIAL.exec(m[1]!);
        if (initial !== null)
          yield { at: part.base + m.index + 1, found: initial[1]!.slice(0, 40) };
      }
  },
};

function* initials(source: Source, element: Element): Iterable<Hit> {
  for (const child of element.children) {
    if (child.kind !== "code") continue;
    const code = source.text.slice(child.range.at, child.range.end);
    const initial = INITIAL.exec(code);
    if (initial !== null)
      yield {
        at: child.range.at + initial.index + initial[0].indexOf(initial[1]!),
        found: initial[1]!.slice(0, 40),
      };
  }
}
