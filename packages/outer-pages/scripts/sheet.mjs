/**
 * One small sheet for a page that can't load the Web App's: compiled from the Web App's own entry
 * (packages/web/src/styles.css: the kit, its tokens, the themes and the bridge between them), then
 * cut down to the rules and the variables the page can use. So a page here has the app's ground,
 * type, buttons and progress by construction, and changes when they do.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile, Polyfills } from "@tailwindcss/node";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import { optimizeSurely } from "../../../scripts/tailwind-optimize.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const ENTRY = path.join(root, "packages/web/src/styles.css");

/** The app's whole sheet for these class names; slow, so once for all pages of a run. */
export async function compileAppSheet(candidates) {
  const compiler = await compile(readFileSync(ENTRY, "utf8"), {
    base: path.dirname(ENTRY),
    polyfills: Polyfills.None,
    onDependency() {},
  });
  const { code } = await optimizeSurely(
    compiler.build([...candidates].sort()),
    { file: "outer-pages.css", minify: true },
    import.meta.url,
  );
  return code;
}

/** Pseudo-classes and pseudo-elements only a form control has. */
const OF_CONTROLS =
  /^::?(?:placeholder|placeholder-shown|file-selector-button|-webkit-(?:search|calendar|date|datetime|inner|outer|clear|file|meter|progress).*|-moz-(?:placeholder|focus|ui).*|checked|indeterminate|invalid|user-invalid|autofill|-webkit-autofill|read-only|required|optional)$/;

/**
 * Whether anything a page can show may match `selector` (a postcss-selector-parser Selector).
 * `lives(compound)` answers for one element: `{ tags, ids, classes, attributes }` it must have.
 */
function selectorLives(selector, lives) {
  let compound = { tags: [], ids: [], classes: [], attributes: [], controls: false };
  const compounds = [compound];
  let inner = true;
  for (const node of selector.nodes) {
    if (node.type === "combinator") {
      compound = { tags: [], ids: [], classes: [], attributes: [], controls: false };
      compounds.push(compound);
    } else if (node.type === "class") compound.classes.push(node.value);
    else if (node.type === "id") compound.ids.push(node.value);
    else if (node.type === "tag") compound.tags.push(node.value.toLowerCase());
    else if (node.type === "attribute") compound.attributes.push(node);
    else if (node.type === "pseudo") {
      const name = node.value.toLowerCase();
      if ([":is", ":where", ":has", ":-webkit-any", ":host"].includes(name) && node.nodes.length)
        inner &&= node.nodes.some((each) => selectorLives(each, lives));
      if (name === ":root") compound.tags.push("html");
      if (/^:host$|^::(?:backdrop|highlight|view-transition)|^:active-view/.test(name))
        return false;
      if (OF_CONTROLS.test(name)) compound.controls = true;
    }
  }
  return inner && compounds.every(lives);
}

/** `.dark` asks for the class the app sets. A page without one follows the system instead. */
function followSystem(sheet) {
  sheet.walkRules((rule) => {
    if (rule.parent.type === "atrule" && /keyframes$/.test(rule.parent.name)) return;
    const dark = [];
    const light = [];
    const both = [];
    for (const one of rule.selectors) {
      if (!/\.dark(?![\w-])/.test(one)) both.push(one);
      else if (/:not\([^()]*\.dark(?![\w-])/.test(one))
        light.push(one.replace(/:not\((?:\.dark|\.dark \*|:is\(\.dark \*\))\)/g, ""));
      else dark.push(one.replace(/\.dark(?![\w-])/g, ":root"));
    }
    if (!dark.length && !light.length) return;
    for (const [scheme, selectors] of [
      ["light", light],
      ["dark", dark],
    ]) {
      if (!selectors.length) continue;
      const media = postcss.atRule({ name: "media", params: `(prefers-color-scheme:${scheme})` });
      media.append(rule.clone({ selectors }));
      rule.after(media);
    }
    if (both.length) rule.selectors = both;
    else rule.remove();
  });
}

/** The variables a value reads. */
const reads = (value) => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);

/** Cuts `css` to what `lives` can match, and to the variables, animations and fonts that reads. */
export function cutSheet(css, { lives, dark }) {
  const sheet = postcss.parse(css);
  sheet.walkComments((comment) => comment.remove());
  sheet.walkRules((rule) => {
    if (rule.parent.type === "atrule" && /keyframes$/.test(rule.parent.name)) return;
    const kept = [];
    selectorParser((parsed) => {
      parsed.each((one) => {
        if (selectorLives(one, lives)) kept.push(String(one).trim());
      });
    }).processSync(rule.selector);
    if (kept.length) rule.selectors = kept;
    else rule.remove();
  });
  if (dark === "system") followSystem(sheet);

  // What is read, from the declarations that draw, through the variables that name others.
  const used = new Set();
  const defined = new Map();
  sheet.walkDecls((decl) => {
    if (decl.parent.type === "atrule" && decl.parent.name === "property") return;
    if (!decl.prop.startsWith("--")) for (const name of reads(decl.value)) used.add(name);
    else defined.set(decl.prop, [...(defined.get(decl.prop) ?? []), decl.value]);
  });
  for (const name of used)
    for (const value of defined.get(name) ?? []) for (const next of reads(value)) used.add(next);
  sheet.walkDecls(/^--/, (decl) => {
    if (!used.has(decl.prop)) decl.remove();
  });
  sheet.walkAtRules("property", (at) => {
    if (!used.has(at.params.trim())) at.remove();
  });

  let text = "";
  sheet.walkDecls((decl) => {
    if (decl.parent.name !== "font-face") text += `${decl.value};`;
  });
  const named = (name) =>
    new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(text);
  sheet.walkAtRules(/keyframes$/, (at) => {
    if (!named(at.params.trim())) at.remove();
  });
  sheet.walkAtRules("font-face", (at) => {
    // These pages load nothing: a face counts only when the system holds it.
    let family = "";
    let local = false;
    at.walkDecls((decl) => {
      if (decl.prop === "font-family") family = decl.value.replace(/["']/g, "");
      if (decl.prop === "src") local = !/url\(/.test(decl.value);
    });
    if (!local || !named(family)) at.remove();
  });
  // What is empty now goes, from the inside out.
  let again = true;
  while (again) {
    again = false;
    sheet.walk((node) => {
      if (node.nodes && node.nodes.length === 0) {
        node.remove();
        again = true;
      }
    });
  }
  sheet.walkAtRules("layer", (at) => {
    if (!at.nodes && at.params.split(",").length === 1) at.remove();
  });
  return sheet.toString().trim();
}

/** `lives` for a page whose whole markup is known: `documents` are its parsed states. */
export function livesIn(documents, rootStates) {
  const all = documents.flatMap((document) => [...document.querySelectorAll("*")]);
  const elements = all.map((element) => ({
    tag: element.tagName.toLowerCase(),
    id: element.id,
    classes: new Set(element.classList),
    attribute: (name) => (element.hasAttribute(name) ? [element.getAttribute(name)] : null),
  }));
  return (compound) =>
    [
      ...elements,
      {
        tag: "html",
        id: "",
        classes: new Set(["dark", ...documents[0].documentElement.classList]),
        attribute: (n) => rootStates[n] ?? null,
      },
    ].some(
      (element) =>
        compound.tags.every((tag) => tag === element.tag) &&
        compound.ids.every((id) => id === element.id) &&
        compound.classes.every((name) => element.classes.has(name)) &&
        (!compound.controls || ["input", "textarea", "select"].includes(element.tag)) &&
        compound.attributes.every((node) => {
          const values = element.attribute(node.attribute);
          if (values === null) return false;
          if (node.operator === undefined) return true;
          const wanted = node.value;
          return values.some((value) =>
            node.operator === "="
              ? value === wanted
              : node.operator === "*="
                ? value.includes(wanted)
                : node.operator === "^="
                  ? value.startsWith(wanted)
                  : node.operator === "$="
                    ? value.endsWith(wanted)
                    : node.operator === "~="
                      ? value.split(/\s+/).includes(wanted)
                      : value === wanted || value.startsWith(`${wanted}-`),
          );
        }),
    );
}

if (!existsSync(ENTRY)) throw new Error(`The Web App's sheet is not at ${ENTRY}.`);

/**
 * `lives` for pages that draw themselves: a class, an id or a `data-slot` counts when the scripts
 * hold its word, a tag always, and any other attribute when the scripts name it. A word the scripts
 * finish while they run (`pk-status-tone-${status}`) stands for every class that starts like it.
 */
export function livesInScripts(words, scripts, rootStates) {
  const states = /^data-(?:theme|theme-base)$|^lang$/;
  const starts = [...words].flatMap((word) => /^([a-z][\w-]*-)\$\{/.exec(word)?.[1] ?? []);
  const known = (name) =>
    name === "dark" || words.has(name) || starts.some((start) => name.startsWith(start));
  return (compound) =>
    compound.classes.every(known) &&
    compound.ids.every((id) => words.has(id)) &&
    compound.attributes.every((node) => {
      if (states.test(node.attribute))
        return node.operator === undefined || rootStates[node.attribute]?.includes(node.value);
      if (node.attribute === "data-slot" && node.operator === "=") return words.has(node.value);
      return !node.attribute.startsWith("data-") || scripts.includes(node.attribute);
    });
}
