/** Ways the same mistake is written, and code that only looks like one. */
import { describe, expect, it } from "vitest";
import { scan, type Surface } from "../src/index.js";

/** The rule that must be found, or "" where nothing may be; the surface and the kind of file. */
type Case = readonly [rule: string, where: string, text: string];

const CASES: readonly Case[] = [
  [
    "",
    "product tsx",
    `export const A = ({ why }) => <b className="text-warning-mark"><XIcon /><i className="text-foreground">{why}</i></b>;`,
  ],
  [
    "warning-words",
    "product tsx",
    `export const A = () => <b className="text-warning">Unsaved</b>;`,
  ],
  [
    "warning-icon",
    "product tsx",
    `export const A = () => <b className="text-warning"><UnplugIcon /></b>;`,
  ],
  // a value that reaches the style by a name
  ["px-text", "app js", "const SMALL = 13;\nel.style.fontSize = `${SMALL}px`;"],
  [
    "",
    "app tsx",
    `const STEP = 13;\nexport const A = ({ n }) => <p style={{ fontSize: STEP * n + "rem" }}>a</p>;`,
  ],
  ["", "app tsx", `const ROWS = 13;\nexport const A = () => <p style={{ opacity: 1 }}>{ROWS}</p>;`],
  [
    "fixed-color",
    "app tsx",
    "export const Tag = ({ hue }) => <p className={`p-2 bg-${hue}-100`}>a</p>;",
  ],
  // an error's own words, by every way they reach the page
  [
    "raw-error",
    "app tsx",
    `try { a() } catch (e) { setError(e.message || "The order could not be saved.") }`,
  ],
  [
    "raw-error",
    "app tsx",
    `class SaveError extends Error {}
const save = async (r) => { throw new SaveError(await r.text()); };
try { a() } catch (e) { setError(e instanceof SaveError ? e.message : "The order could not be saved.") }`,
  ],
  ["raw-error", "app js", `load().then(draw, (e) => { out.textContent = e.message; });`],
  ["raw-error", "app js", `try { a() } catch ({ message }) { out.textContent = message; }`],
  [
    "raw-error",
    "app tsx",
    `let why = null;
try { a() } catch (e) { why = e instanceof Error ? e.message : String(e); }
if (why !== null) setFailure({ text: why, report: null });`,
  ],
  [
    "raw-error",
    "app tsx",
    `const words = (e) => (e instanceof Error ? e.message : String(e));
try { a() } catch (e) { setError(words(e)); }`,
  ],
  [
    "",
    "app tsx",
    `export const A = () => <div><strong>The orders could not be loaded</strong><p>{error.message}</p></div>;`,
  ],
  [
    "",
    "app tsx",
    `export const A = () => <Notice title="The orders could not be loaded" description={error.message} />;`,
  ],
  [
    "",
    "app js",
    `class Told extends Error {}
function words(error, what) {
  if (error instanceof Told) return error.message;
  console.error(error);
  return what;
}
try { a() } catch (e) { out.textContent = words(e, ""); }`,
  ],
  [
    "",
    "product tsx",
    `const A = () => <main><p>{t.desc}</p><Alert><Icon /><AlertDescription><span>{String(error)}</span></AlertDescription></Alert></main>;`,
  ],
  // the page's own background, whichever box paints it
  ["page-background", "app css", `.shell{height:100%;background:#fff}`],
  [
    "page-background",
    "app css",
    `body::before{content:"";position:fixed;inset:0;background:#fafafa}`,
  ],
  [
    "page-background",
    "product tsx",
    `const A = () => <iframe className="h-screen w-full bg-white" title="Preview" />;`,
  ],
  // a text and a background that are not a pair in every theme
  [
    "color-pair",
    "app css",
    `.a{background:var(--ui-tone-danger-fg);color:var(--ui-tone-danger-fg)}`,
  ],
  ["color-pair", "product tsx", `const A = () => <p className="bg-primary text-foreground">a</p>;`],
  // A fill that comes with a choice while the text stays as it was.
  [
    "color-pair",
    "product tsx",
    `const A = () => <p className={cn("text-foreground", on && "bg-primary")}>a</p>;`,
  ],
  ["", "app css", `.a{background:var(--ui-tone-danger-bg);color:var(--ui-fg)}`],
  ["", "app css", `.a{background:var(--ui-accent);color:var(--on-photo)}`],
  ["", "product tsx", `const A = () => <p className="bg-primary/10 text-foreground">a</p>;`],
  // colours
  ["fixed-color", "app js", `card.style.cssText = "border:1px solid #ddd;padding:4px";`],
  ["fixed-color", "app css", `.a{border:1px solid hsl(210 20% 80%)}`],
  ["fixed-color", "app css", `.a{background:linear-gradient(90deg,#fff,#eee)}`],
  ["fixed-color", "app css", `.a{box-shadow:0 1px 2px rgba(0,0,0,.2)}`],
  ["", "app css", `/* #fff */ .a{color:currentColor}`],
  [
    "fixed-color",
    "app tsx",
    `const C = { ok: "#22c55e", bad: "#ef4444" };\nexport const Dot = ({ s }) => <i style={{ background: C[s] }} />;`,
  ],
  [
    "fixed-color",
    "product tsx",
    `export const A = () => <div className={cn("p-2", on && "bg-red-50 text-red-700")} />;`,
  ],
  // a kit part's `color` is a name of the theme's, also from a table
  [
    "",
    "app tsx",
    `const KINDS = { docs: { color: "teal" }, code: { color: "pink" } };\nexport const A = ({ k }) => <IconTile color={KINDS[k].color}>a</IconTile>;`,
  ],
  [
    "fixed-color",
    "app tsx",
    `export const A = () => <Badge color="blue" style={{ background: "orange" }}>a</Badge>;`,
  ],
  ["fixed-color", "product tsx", `export const A = () => <div className="bg-[#fafafa]" />;`],
  // type
  ["small-text", "app css", `.a{font:600 11px/1 var(--ui-font-ui)}`],
  ["small-text", "product tsx", `export const A = () => <b className="text-[11px]">x</b>;`],
  ["small-text", "product tsx", `export const A = () => <b className="text-[0.65rem]">x</b>;`],
  // z
  ["raw-z-index", "app js", `menu.style.setProperty("z-index", "999");`],
  ["raw-z-index", "product tsx", `export const A = () => <div className="md:z-[60]" />;`],
  ["", "product css", `.a{z-index:var(--layer-menu)}`],
  // motion
  ["transition-all", "app css", `.a{transition:.2s}`],
  [
    "",
    "alone css",
    `@media (prefers-reduced-motion: reduce){*{transition:none!important}}\n.a{transition: opacity .3s ease}`,
  ],
  // :has() on an ancestor
  ["has-around", "alone css", `.a:not(:has(.b)) ~ .c .d{color:inherit}`],
  ["has-around", "alone css", `.a:has(.b){color:inherit;& .c{color:inherit}}`],
  [
    "has-around",
    "product tsx",
    `export const A = () => <div className="group-has-[.b]/row:opacity-0" />;`,
  ],
  ["has-around", "product tsx", `export const A = () => <div className="has-[.b]:*:opacity-0" />;`],
  ["", "product tsx", `export const A = () => <div className="peer-has-[.b]:opacity-0" />;`],
  ["reduced-motion", "app js", `list.scrollTo({ top: 0, behavior: "smooth" });`],
  [
    "",
    "alone js",
    `const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;\nif (!calm) el.animate([{opacity:0},{opacity:1}], 200);`,
  ],
  ["reduced-motion", "alone css", `html{scroll-behavior:smooth}`],
  // focus
  ["focus-hidden", "alone css", `*:focus{outline:none}`],
  // The ring of /workbench-ui.css outweighs a class on a field or a button, not a rule for its focus.
  ["focus-hidden", "alone html", `<input style="outline:none">`],
  ["", "app css", `.search input{outline:0}\n.search:focus-within{border-color:var(--ui-accent)}`],
  // a11y
  ["image-alt", "alone html", `<img src="a.png">`],
  ["clickable-box", "alone html", `<a onclick="go()">Go</a>`],
  [
    "clickable-box",
    "product tsx",
    `const A = () => <TableRow onClick={open}><TableCell>a</TableCell></TableRow>;`,
  ],
  [
    "",
    "product tsx",
    `const A = () => <TableRow onClick={open}><TableCell><Button onClick={open}>a</Button></TableCell></TableRow>;`,
  ],
  // icons
  ["emoji-icon", "app html", `<button>🗑️</button>`],
  [
    "letter-icon",
    "app tsx",
    `export const A = ({ name }) => <span className="avatar">{name[0].toUpperCase()}</span>;`,
  ],
  // errors
  [
    "",
    "app js",
    `load().catch((e) => { status.textContent = "Could not load the list. " + e.message; });`,
  ],
  ["raw-error", "alone js", `fetch("/x").catch(err => out.innerHTML = "<p>" + err + "</p>");`],
  [
    "raw-error",
    "app js",
    `function show(m){ $("err").textContent = m; }\ntry{ a() }catch(e){ show(e.message) }`,
  ],
  // background
  ["page-background", "app css", `.shell { min-height: 100vh; background: var(--ui-surface) }`],
  ["page-background", "app html", `<body style="background: var(--ui-surface)"><p>x</p></body>`],
  // dialogs
  ["browser-dialog", "app js", `if (!confirm("Delete?")) return;`],
  ["", "app tsx", `import { confirm } from "./dialogs";\nif (await confirm("x")) go();`],
  // width
  [
    "",
    "app css",
    `.grid{display:grid;grid-template-columns:260px 1fr 240px}\n@media (max-width:700px){.grid{grid-template-columns:1fr}}`,
  ],
  [
    "fixed-width",
    "app css",
    `.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr))}`,
  ],
  ["", "app css", `.t-wrap{overflow-x:auto}\n.t-wrap table{min-width:640px}`],
  [
    "fixed-color",
    "app tsx",
    `const card: React.CSSProperties = { background: "#fafafa", padding: 8 };`,
  ],
  [
    "fixed-color",
    "app tsx",
    `export const A = () => <svg><path stroke="#888" d="M0 0L10 10" /></svg>;`,
  ],
  ["fixed-color", "app js", `el.setAttribute("style", "color: crimson");`],
  [
    "fixed-color",
    "app js",
    "row.innerHTML = `<td style=\"background:${ok ? '#e6ffed' : '#ffeef0'}\">x</td>`;",
  ],
  [
    "fixed-color",
    "app js",
    `const COLORS = ["#2563eb", "#16a34a"];\nbar.style.background = COLORS[i % 2];`,
  ],
  ["fixed-color", "app css", `@media (prefers-color-scheme: dark){body{color:#eee}}`],
  ["fixed-color", "product tsx", `export const A = () => <div className="bg-black/40" />;`],
  [
    "fixed-color",
    "product tsx",
    `export const A = () => <div className={active ? "border-blue-500" : ""} />;`,
  ],
  [
    "fixed-color",
    "product tsx",
    `const TONES = { ok: "text-emerald-600", bad: "text-rose-600" } as const;`,
  ],
  [
    "",
    "product tsx",
    `export const A = () => <div className="bg-(--card) shadow-(--shadow-8) text-current bg-transparent" />;`,
  ],
  [
    "",
    "app css",
    `.a{color:var(--ui-fg, #222);background:var(--ui-surface, var(--ui-surface, #fff))}`,
  ],
  ["fixed-color", "app css", `.a{color:var(--my-ink, #222)}`],
  [
    "",
    "app js",
    `if (/^#[0-9a-f]{6}$/i.test(input.value)) preview.style.background = input.value;`,
  ],
  ["px-text", "app tsx", `export const A = () => <b className="text-[13px]">x</b>;`],
  ["fixed-font", "app js", `el.style.fontFamily = "monospace";`],
  ["", "app css", `code{font-family:var(--ui-font-mono)}button{font:inherit}`],
  ["small-text", "alone css", `.foot{font-size:8pt}`],
  ["raw-control", "product tsx", `export const A = () => <div role="dialog" aria-modal>…</div>;`],
  ["", "product tsx", `export const A = () => <Input render={(p) => <input {...p} />} />;`],
  ["raw-z-index", "app css", `:root{--z-modal:1000}\n.m{z-index:var(--z-modal)}`],
  [
    "transition-all",
    "app css",
    `.a{transition-property:all;transition-duration:var(--ui-dur-fast)}`,
  ],
  [
    "fixed-duration",
    "product tsx",
    `export const A = () => <div className="transition-colors duration-200" />;`,
  ],
  ["fixed-duration", "app js", `el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 });`],
  [
    "fixed-duration",
    "app tsx",
    `export const A = () => <div style={{ transition: "transform 300ms" }} />;`,
  ],
  [
    "",
    "alone css",
    `@media (prefers-reduced-motion: no-preference){.a{animation:fade 1s}}@keyframes fade{from{opacity:0}}`,
  ],
  // the whole line of a ring, taken for its colour
  [
    "focus-ring-line",
    "app css",
    `.tab:focus-visible{outline:2px solid var(--ui-focus-ring, var(--ui-accent))}`,
  ],
  [
    "",
    "product tsx",
    `export const A = () => <a href="#" className="outline-none focus-visible:ring-2">x</a>;`,
  ],
  ["", "app html", `<div role="button" tabindex="0" onclick="go()" onkeydown="key(event)">x</div>`],
  [
    "drawn-icon",
    "product tsx",
    `export const A = () => <button><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 12h14"/></svg></button>;`,
  ],
  ["", "product tsx", `export const A = ({ m }) => <p>{m.text /* 😀 */}</p>;`],
  [
    "page-background",
    "app css",
    `body{background-image:linear-gradient(var(--ui-surface),var(--ui-surface))}`,
  ],
  [
    "page-background",
    "app tsx",
    `export const App = () => <div style={{ minHeight: "100vh", background: "var(--ui-surface)" }} />;`,
  ],
  ["fixed-width", "alone html", `<div style="width:1200px;margin:auto">x</div>`],
  ["fixed-width", "product tsx", `export const A = () => <div className="w-[640px]" />;`],
  ["fixed-width", "product tsx", `export const A = () => <div className="min-w-96" />;`],
  ["fixed-width", "app css", `.side{flex:0 0 420px}`],
  ["window-width", "product tsx", "if (window.innerWidth < 768) setColumns(1);"],
  [
    "",
    "product tsx",
    '<DialogContent className="sm:max-w-lg"><div className="grid sm:grid-cols-2" /></DialogContent>;',
  ],
  // a time beside a curve from the theme is still a time
  [
    "transition-all",
    "app tsx",
    `export const A = () => <p className="[transition:all_0.2s]">a</p>;`,
  ],
  // CSS in an ordinary string
  ["fixed-color", "app js", `const css = ".row { color: #c00; }";\nstyle.textContent = css;`],
  // clicks on what is no button
  [
    "",
    "app html",
    `<button class="tile">A</button><script>document.querySelectorAll(".tile").forEach((t) => t.addEventListener("click", open));</script>`,
  ],
  ["clickable-box", "app tsx", `export const A = () => <div role="button" onClick={open}>a</div>;`],
  [
    "clickable-box",
    "app tsx",
    `export const A = () => <div className="photo-overlay" onClick={open}>View</div>;`,
  ],
  [
    "",
    "app js",
    `const list = document.createElement("div");\nlist.addEventListener("click", (e) => { const row = e.target.closest("[data-id]"); if (row) open(row.dataset.id); });`,
  ],
  // focus
  ["", "alone html", `<style>.box{outline:none}</style><div class="box">a</div>`],
  [
    "",
    "alone html",
    `<style>.region:focus{outline:none}</style><section class="region" tabindex="-1">a</section>`,
  ],
  // The same handed on in a variable; a veil in a colour is a colour, whatever it is called.
  ["", "app css", `.a{--fade-mask:linear-gradient(#000,transparent);mask-image:var(--fade-mask)}`],
  [
    "",
    "product tsx",
    `const A = () => <p className="[--fade-mask:linear-gradient(#000,#000)]">a</p>;`,
  ],
  ["fixed-color", "app css", `:root{--modal-mask:#00000080}.a{background:var(--modal-mask)}`],
  // a page of its own inside a string: printed, mailed or shown in a frame
  [
    "",
    "app js",
    'const w = window.open("");\nw.document.write(`<!doctype html><html><head><style>body{background:#fff;color:#111;font-size:12px}</style></head><body><h1 style="color:#c00">${title}</h1></body></html>`);',
  ],
  [
    "",
    "app tsx",
    'export const A = () => <iframe title="Mail" srcDoc={`<html><body style="background:#fff;color:#333">${body}</body></html>`} />;',
  ],
  // a hidden field the button beside it opens
  [
    "",
    "product tsx",
    `const A = () => <><input ref={pick} type="file" className="hidden" onChange={add} /><Button onClick={() => pick.current?.click()}>Add</Button></>;`,
  ],
  ["raw-control", "product tsx", `const A = () => <input type="file" onChange={add} />;`],
  // a list a person picks files in is no select
  [
    "",
    "product tsx",
    `const A = () => <div role="listbox" aria-multiselectable="true" aria-label="Files">{rows}</div>;`,
  ],
  // a wide grid in its own scroller, and motion's own switch
  [
    "",
    "product tsx",
    `const A = () => <div className="overflow-auto"><div className="grid grid-cols-[14rem_14rem]" /></div>;`,
  ],
  [
    "fixed-width",
    "product tsx",
    `const A = () => <div className="p-2"><div className="grid grid-cols-[14rem_14rem]" /></div>;`,
  ],
  ["", "alone css", `:root[data-motion="reduced"] .a{animation:fade 100ms both}`],
  // a reaction somebody gave is an emoji
  ["", "app tsx", `const A = () => <BubbleReactions><span>👍</span></BubbleReactions>;`],
  // what a scroller's own position draws, unless it moves things
  [
    "",
    "alone css",
    `@keyframes fade{from{opacity:0}} .a{animation:fade 1ms;animation-timeline:scroll(self)}`,
  ],
  // the kit's boxes show the focus of the link or the field in them
  [
    "",
    "app tsx",
    `const A = () => <Card interactive><a href="#" className="outline-none after:absolute after:inset-0">a</a></Card>;`,
  ],
  [
    "",
    "app tsx",
    `const A = () => <InputGroup><textarea data-slot="input-group-control" className="outline-none" /></InputGroup>;`,
  ],
  // a caught error kept in a state of any name
  [
    "raw-error",
    "app tsx",
    `const A = () => { const [bad, setBad] = useState(null); const go = () => run().catch((e) => setBad(e)); return <p>{bad?.message}</p>; };`,
  ],
  // the focus shown by a row inside, or by the box around
  [
    "focus-hidden",
    "alone tsx",
    `const A = () => <div tabIndex={0} className="group/wheel outline-none"><p className="group-hover/wheel:ring-2">1</p></div>;`,
  ],
];

const SURFACES: Record<string, Surface> = {
  product: "product",
  app: "app-tsx",
  alone: "standalone",
};
const run = ([, where, text]: Case) => {
  const [surface, kind] = where.split(" ") as [string, string];
  const path = surface === "product" ? `library/x/src/web/a.${kind}` : `ui/a.${kind}`;
  return scan([{ path, text }], { surface: SURFACES[surface]! }).findings.map((f) => f.rule);
};

describe("a mistake, however it is written", () => {
  it.each(CASES.filter(([rule]) => rule !== ""))("%s on %s: %s", (...c) => {
    expect(run(c)).toContain(c[0]);
  });
});

describe("code that only looks like one", () => {
  it.each(CASES.filter(([rule]) => rule === ""))("%s%s: %s", (...c) => {
    expect(run(c)).toEqual([]);
  });
});
