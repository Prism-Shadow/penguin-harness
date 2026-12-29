// @vitest-environment jsdom
/**
 * The kit beside penguin-ui (src/kit-beside), until the last screen has moved.
 * - Given the kit's compiled sheet, no rule of it matches outside a kit root, and none of its
 *   keyframes replaces one of the app's.
 * - Given a selector as a build writes it (`:before`), it is still one a browser knows; given a recipe,
 *   it holds for a page whose outermost element is the kit's part itself.
 * - Given the sheet's `@source` lines, Tailwind reads every file they name: it passes in silence over a
 *   path without files, and over a folder's files when another line names a file beside that folder. The
 *   screen is then drawn without its own classes.
 * - Given a variable that the kit's sheet reads and gives no fallback, a sheet sets it under every theme,
 *   or the kit's code does: the browser drops a whole shadow for one colour that nobody set.
 * - Given a dialog or a menu that a page opens, it stands on penguin-ui's layer for it: opened from an
 *   older dialog it is over that one, not behind.
 * - Given a dialog of one library over the other's, Escape closes the one on top alone, and first
 *   clears the search it is pressed in.
 */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement as h, useState } from "react";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import postcss from "postcss";
import { afterEach, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "@prismshadow/penguin-kit";
import { Modal, SearchInput } from "@prismshadow/penguin-ui";
import { joinEscapeLayers } from "../src/kit-beside/escape";
import { KIT_ROOTS, scopeKitSheet, scopeSelector } from "../src/kit-beside/scope";
import { mount, unmountAll } from "./helpers/dom";

// vitest runs from the package.
const src = path.resolve("src") + "/";
const build = async (file: string, classes?: string[]) => {
  const entry = { base: file.slice(0, file.lastIndexOf("/")), onDependency() {} };
  const sheet = await compile(readFileSync(file, "utf8"), entry);
  return sheet.build(classes ?? new Scanner({ sources: sheet.sources }).scan());
};
const some = ["text-sm", "hover:bg-accent"];

it("matches nothing outside a kit root, and replaces no keyframes of the app", async () => {
  const from = `${src}kit-beside/sheet.css`;
  const kit = (await postcss([scopeKitSheet]).process(await build(from, some), { from })).root;
  const app = postcss.parse(await build(`${src}styles.css`, some));
  const names = (root: postcss.Root) => {
    const found = new Map<string, string>();
    root.walkAtRules("keyframes", (rule) => void found.set(rule.params, rule.toString()));
    return found;
  };
  const appKeyframes = names(app);
  for (const [name, text] of names(kit)) expect(appKeyframes.get(name) ?? text).toBe(text);

  const loose: string[] = [];
  let scoped = 0;
  kit.walkRules((rule) => {
    // What stands inside a rule or a keyframe matches only where that does.
    for (let up: postcss.AnyNode | undefined = rule.parent as postcss.AnyNode; up;) {
      if (up.type === "rule" || (up.type === "atrule" && /keyframes$/.test(up.name))) return;
      up = up.parent as postcss.AnyNode | undefined;
    }
    // Either would restyle the whole page with every dialog.
    expect(rule.selector).not.toMatch(/::(selection|highlight)|^:root\S*:has\(/);
    let springs = true;
    rule.walkDecls((line) => void (springs &&= /^--(duration|ease)-spring-/.test(line.prop)));
    const inKit = (one: string) => KIT_ROOTS.some((root) => one.includes(root));
    if (postcss.list.comma(rule.selector).every(inKit)) scoped++;
    else if (!springs) loose.push(rule.selector);
  });
  expect(loose).toEqual([]);
  expect(scoped).toBeGreaterThan(100);
});

it("keeps a pseudo-element at the end, however it is written", () => {
  const scoped = scopeSelector(".after\\:inset-0:after, *, :before, .pk-line::before");
  const parts = postcss.list.comma(scoped);
  // `*` is one for each root, and one for all that is in it.
  expect(parts).toHaveLength(9);
  for (const at of [0, 7, 8]) expect(parts[at]).toMatch(/\)::(before|after)$/);
});

it("draws a kit part that is the outermost element itself", () => {
  document.body.innerHTML = `<main class="style-penguin pk-page-frame"><p class="pk-text"></p></main><p class="pk-text"></p>`;
  const [page, inside] = document.querySelectorAll("main, main p");
  expect(page!.matches(scopeSelector(".style-penguin .pk-page-frame"))).toBe(true);
  expect(inside!.matches(scopeSelector(".style-penguin .pk-page-frame .pk-text"))).toBe(true);
  expect([...document.querySelectorAll(scopeSelector(".style-penguin .pk-text"))]).toEqual([
    inside,
  ]);
  document.body.innerHTML = "";
});

it("reads every file its sources name", () => {
  const base = `${src}kit-beside`;
  const lines = [...readFileSync(`${base}/sheet.css`, "utf8").matchAll(/^@source "([^"]+)";$/gm)];
  const together = new Scanner({
    sources: lines.map(([, pattern]) => ({ base, pattern: pattern!, negated: false })),
  });
  together.scan();
  const read = new Set(together.files);
  const missing: string[] = [];
  for (const [, source] of lines) {
    const [before, names, after] = source!.split(/[{}]/);
    for (const one of names?.split(",").map((name) => before + name + after) ?? [source!]) {
      const files = globSync(/\.tsx?$/.test(one) ? one : `${one}/**/*.{ts,tsx}`, { cwd: base });
      if (files.length === 0) missing.push(one);
      missing.push(...files.filter((file) => !read.has(path.resolve(base, file))));
    }
  }
  expect(missing).toEqual([]);
  expect(read.size).toBeGreaterThan(0);
});

it("reads no variable that nobody sets, with every class of the screens", async () => {
  const from = `${src}kit-beside/sheet.css`;
  const kit = (await postcss([scopeKitSheet]).process(await build(from), { from })).root;
  const set = new Set<string>();
  for (const root of [kit, postcss.parse(await build(`${src}styles.css`))]) {
    root.walkAtRules("property", (rule) => void set.add(rule.params));
    root.walkDecls(/^--/, (line) => {
      const under = (line.parent as postcss.Rule).selector ?? "";
      // One theme's own value does not help the other three.
      if (!line.prop.startsWith("--ui-") || !/\[data-(theme|accent|font)/.test(under))
        set.add(line.prop);
    });
  }
  const code = [
    "src/components/ui/*.tsx",
    "../kit/src/**/*.{ts,tsx}",
    "../kit/node_modules/@base-ui/react/**/*.js",
  ]
    .flatMap((files) => globSync(files))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const inCode = new Set([...code.matchAll(/["'`](--[\w-]+)["'`]/g)].map(([, name]) => name!));
  // A utility of the kit's sets its own once a screen has the class.
  const base = postcss.parse(readFileSync("../kit/src/styles/base.css", "utf8"));
  base.walkAtRules("utility", (own) => own.walkDecls(/^--/, (line) => void set.add(line.prop)));
  const unset = new Map<string, string>();
  kit.walkDecls((line) => {
    for (const [, name] of line.value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g))
      if (!set.has(name!) && !inCode.has(name!)) unset.set(name!, line.prop);
  });
  expect([...unset]).toEqual([]);
});

it("opens dialogs and menus on penguin-ui's layers, and leaves a page's own order alone", async () => {
  const from = `${src}kit-beside/sheet.css`;
  const css = await build(from, ["z-50", "z-60"]);
  const kit = (await postcss([scopeKitSheet]).process(css, { from })).root;
  const box = document.createElement("div");
  // The panel at a window's edge has its layer in its own rule; its dimming has the class.
  box.innerHTML = `<p class="z-50"></p><p class="z-60"></p><p class="pk-sheet-content"></p>`;
  /** The last rule for each: the sheet's own stand behind the utilities they outrank. */
  const layers = (root: string) => {
    box.className = "";
    box.removeAttribute("data-base-ui-portal");
    if (root === "portal") box.setAttribute("data-base-ui-portal", "");
    else box.className = root;
    return [...box.children].map((one) => {
      let value = "";
      kit.walkDecls("z-index", (line) => {
        if (one.matches((line.parent as postcss.Rule).selector)) value = line.value;
      });
      return value;
    });
  };
  document.body.append(box);
  const [modal, popover] = ["var(--layer-modal)", "var(--layer-popover)"];
  expect(layers("portal")).toEqual([modal, popover, modal]);
  expect(layers("style-penguin")).toEqual(["50", "60", "50"]);
  box.remove();
});

it("gives a dark box in a light kit root the dark colours", async () => {
  const from = `${src}kit-beside/sheet.css`;
  const kit = (await postcss([scopeKitSheet]).process(await build(from, []), { from })).root;
  const page = document.body.appendChild(document.createElement("div"));
  page.innerHTML = `<div class="style-penguin"><p class="style-penguin dark"></p><p class="style-penguin"></p></div>`;
  const grounds = [...page.querySelectorAll("p")].map((one) => {
    let ground = "";
    kit.walkRules(/^\.dark :where/, (rule) => {
      rule.walkDecls("--background", (line) => {
        if (one.matches(rule.selector)) ground = line.value;
      });
    });
    return ground;
  });
  expect(grounds[0]).not.toBe("");
  expect(grounds[1]).toBe("");
  page.remove();
});

it("gives the picture of what one drags its look, which stands in the body", async () => {
  const from = `${src}kit-beside/sheet.css`;
  const kit = (await postcss([scopeKitSheet]).process(await build(from, []), { from })).root;
  const layer = document.body.appendChild(document.createElement("div"));
  layer.className = "pk-drag-layer";
  layer.innerHTML = `<div class="pk-drag-picture"></div>`;
  const placed = (one: Element) => {
    const found = new Set<string>();
    kit.walkRules(/^\.pk-drag-/, (rule) => {
      const around = (rule.parent as postcss.Rule).selector;
      if (one.matches(rule.selector.replaceAll("&", around)))
        for (const line of rule.nodes)
          if (line.type === "decl" && line.prop === "position") found.add(line.value);
    });
    return [...found];
  };
  expect([placed(layer), placed(layer.firstElementChild!)]).toEqual([["fixed"], ["absolute"]]);
  layer.remove();
});

it("colours a small shadow as the theme does by day and by night", async () => {
  const from = `${src}kit-beside/sheet.css`;
  const kit = (await postcss([scopeKitSheet]).process(await build(from, some), { from })).root;
  const style = document.createElement("style");
  kit.walkDecls("--ui-shadow-key", (line) => void style.append(line.parent!.toString()));
  document.head.append(style);
  const page = document.body.appendChild(document.createElement("div"));
  page.className = "style-penguin";
  const root = document.documentElement;
  const seen = ["modern", "geek", "doodle"].map((theme) =>
    ["", "dark"].map((mode) => {
      root.dataset.theme = theme;
      root.className = mode;
      return getComputedStyle(page).getPropertyValue("--ui-shadow-key");
    }),
  );
  root.className = "";
  delete root.dataset.theme;
  style.remove();
  page.remove();
  expect(seen).toEqual([
    ["rgb(0 0 0/0.14)", "rgb(0 0 0/0.28)"],
    ["transparent", "transparent"],
    ["rgb(50 36 29/0.14)", "rgb(0 0 0/0.28)"],
  ]);
});

afterEach(unmountAll);

it("closes one layer at a time, whichever library drew it", async () => {
  joinEscapeLayers();
  const closed: string[] = [];
  function Page() {
    const [kit, setKit] = useState(true);
    const [old, setOld] = useState(false);
    const [search, setSearch] = useState("opus");
    return h(
      Dialog,
      { open: kit, onOpenChange: (open: boolean) => (closed.push("kit"), setKit(open)) },
      h(
        DialogContent,
        null,
        h(DialogTitle, null, "Kit"),
        h("button", { id: "open-old", onClick: () => setOld(true) }),
        h(Modal, {
          open: old,
          title: "Old",
          onClose: () => (closed.push("old"), setOld(false)),
          children: h(SearchInput, { value: search, onChange: setSearch }),
        }),
      ),
    );
  }
  await mount(h(Page));
  const button = document.querySelector<HTMLElement>("#open-old")!;
  await act(async () => {
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    button.click();
  });
  const escape = () =>
    act(async () => {
      const press = { key: "Escape", bubbles: true, cancelable: true };
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", press));
    });
  const field = document.querySelector<HTMLInputElement>('input[type="search"]')!;
  field.focus();
  await escape();
  expect([field.value, closed]).toEqual(["", []]);
  await escape();
  expect(closed).toEqual(["old"]);
  await escape();
  expect(closed).toEqual(["old", "kit"]);
});
