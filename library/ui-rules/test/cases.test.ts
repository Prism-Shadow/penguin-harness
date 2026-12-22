/** Ways the same mistake is written, and code that only looks like one. */
import { describe, expect, it } from "vitest";
import { scan, type Surface } from "../src/index.js";

/** The rule that must be found, or "" where nothing may be. */
type Case = readonly [rule: string, surface: Surface, path: string, text: string];

const CASES: readonly Case[] = [
  // colours
  ["fixed-color", "app-plain", "ui/app.js", `el.style.color = failed ? "red" : "var(--wb-fg)";`],
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    `card.style.cssText = "border:1px solid #ddd;padding:4px";`,
  ],
  ["fixed-color", "app-plain", "ui/index.html", `<div style="background:white">x</div>`],
  ["fixed-color", "app-plain", "ui/style.css", `.a{border:1px solid hsl(210 20% 80%)}`],
  ["fixed-color", "app-plain", "ui/style.css", `.a{background:linear-gradient(90deg,#fff,#eee)}`],
  ["", "app-plain", "ui/style.css", `.white-space{white-space:nowrap}\n.tan{margin:0}`],
  ["", "app-plain", "ui/style.css", `.a{color:color-mix(in srgb, var(--wb-fg) 60%, transparent)}`],
  ["fixed-color", "app-plain", "ui/style.css", `.a{box-shadow:0 1px 2px rgba(0,0,0,.2)}`],
  ["", "app-plain", "ui/style.css", `/* #fff */ .a{color:currentColor}`],
  ["", "app-plain", "ui/app.js", `const issue = "#1234"; link.textContent = issue;`],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const theme = { accent: "#3366ff" }; deck.theme = theme; save(deck);`,
  ],
  ["", "app-plain", "ui/index.html", `<input type="color" value="#ff0000">`],
  ["", "app-plain", "ui/index.html", `<meta name="theme-color" content="#ffffff">`],
  [
    "fixed-color",
    "app-tsx",
    "ui/app.tsx",
    `const C = { ok: "#22c55e", bad: "#ef4444" };\nexport const Dot = ({ s }) => <i style={{ background: C[s] }} />;`,
  ],
  [
    "fixed-color",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <div className={cn("p-2", on && "bg-red-50 text-red-700")} />;`,
  ],
  [
    "fixed-color",
    "product",
    "library/x/src/web/a.tsx",
    `const S = cva("inline-flex", { variants: { tone: { ok: "text-green-600" } } });`,
  ],
  [
    "fixed-color",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <div className="bg-[#fafafa]" />;`,
  ],
  [
    "",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <div className="bg-primary text-primary-foreground" />;`,
  ],
  // type
  ["px-text", "app-plain", "ui/app.js", `label.style.fontSize = "13px";`],
  [
    "px-text",
    "app-plain",
    "ui/app.js",
    `document.head.insertAdjacentHTML("beforeend", \`<style>.x{font-size:13px}</style>\`);`,
  ],
  ["px-text", "app-plain", "ui/style.css", `.a{font-size:calc(12px + 1vw)}`],
  ["small-text", "app-plain", "ui/style.css", `.a{font:600 11px/1 var(--wb-font)}`],
  ["small-text", "app-plain", "ui/style.css", `:root{--small:11px}\n.a{font-size:var(--small)}`],
  ["small-text", "standalone", "index.html", `<p style="font-size: 10px">fine print</p>`],
  ["", "standalone", "style.css", `body{font-size:16px}`],
  ["", "standalone", "style.css", `body{font-family:Inter,sans-serif;color:#222}`],
  [
    "small-text",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <b style={{ fontSize: 11 }}>x</b>;`,
  ],
  [
    "small-text",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <b className="text-[11px]">x</b>;`,
  ],
  [
    "small-text",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <b className="text-[0.65rem]">x</b>;`,
  ],
  ["", "app-plain", "ui/style.css", `sup{font-size:0}`],
  // controls
  [
    "raw-control",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <select value={x}><option>1</option></select>;`,
  ],
  ["raw-control", "app-tsx", "ui/a.tsx", `const h = <input\n  type="checkbox"\n  checked={x}\n/>;`],
  [
    "raw-control",
    "product",
    "library/x/src/web/a.tsx",
    `const h = React.createElement("button", { onClick }, "x");`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `// use <button> here\nconst s = "<button>";\nexport const A = () => <Button>ok</Button>;`,
  ],
  ["", "app-tsx", "ui/a.tsx", `const x = a < button && b > c;`],
  // z
  ["raw-z-index", "app-plain", "ui/app.js", `menu.style.zIndex = 1000;`],
  ["raw-z-index", "app-plain", "ui/app.js", `menu.style.setProperty("z-index", "999");`],
  ["", "app-plain", "ui/style.css", `.head{position:sticky;z-index:2}`],
  [
    "raw-z-index",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <div className="md:z-[60]" />;`,
  ],
  ["", "product", "library/x/src/web/a.css", `.a{z-index:var(--layer-menu)}`],
  // motion
  ["transition-all", "app-plain", "ui/style.css", `.a{transition:.2s}`],
  ["transition-all", "standalone", "style.css", `.a{transition: all .3s ease}`],
  [
    "",
    "standalone",
    "style.css",
    `@media (prefers-reduced-motion: reduce){*{transition:none!important}}\n.a{transition: opacity .3s ease}`,
  ],
  ["fixed-duration", "app-tsx", "ui/a.css", `.a{transition: opacity 180ms}`],
  ["", "app-plain", "ui/style.css", `.a{transition: opacity var(--ui-dur-fast)}`],
  [
    "reduced-motion",
    "standalone",
    "style.css",
    `.a{animation: spin 1s linear infinite}\n@keyframes spin{to{transform:rotate(1turn)}}`,
  ],
  ["reduced-motion", "app-plain", "ui/app.js", `list.scrollTo({ top: 0, behavior: "smooth" });`],
  [
    "",
    "standalone",
    "app.js",
    `const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;\nif (!calm) el.animate([{opacity:0},{opacity:1}], 200);`,
  ],
  ["reduced-motion", "standalone", "style.css", `html{scroll-behavior:smooth}`],
  // focus
  ["focus-hidden", "standalone", "style.css", `*:focus{outline:none}`],
  [
    "",
    "standalone",
    "style.css",
    `a:focus{outline:none}\na:focus-visible{box-shadow:0 0 0 2px blue}`,
  ],
  ["focus-hidden", "app-plain", "ui/style.css", `input:focus-visible{outline:none}`],
  ["focus-hidden", "standalone", "index.html", `<input style="outline:none">`],
  ["focus-hidden", "app-tsx", "ui/a.css", `.search input{outline:0}`],
  [
    "",
    "app-tsx",
    "ui/a.css",
    `.search input{outline:0}\n.search:focus-within{border-color:var(--ui-accent)}`,
  ],
  // a11y
  ["image-alt", "standalone", "index.html", `<img src="a.png">`],
  ["", "standalone", "index.html", `<img src="a.png" alt="">`],
  [
    "image-alt",
    "app-plain",
    "ui/app.js",
    `const img = document.createElement("img"); img.src = u; box.append(img);`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const img = new Image(); img.src = u; img.alt = t; box.append(img);`,
  ],
  [
    "clickable-box",
    "app-plain",
    "ui/app.js",
    `row.innerHTML = \`<div class="row" onclick="open(\${i})">x</div>\`;`,
  ],
  [
    "clickable-box",
    "app-plain",
    "ui/app.js",
    `const li = document.createElement("li"); li.addEventListener("click", () => open(x)); ul.append(li);`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `document.querySelectorAll(".tile").forEach((t) => (t.onclick = go));`,
  ],
  ["clickable-box", "standalone", "index.html", `<a onclick="go()">Go</a>`],
  // icons
  ["emoji-icon", "app-plain", "ui/index.html", `<button>🗑️</button>`],
  ["", "app-plain", "ui/index.html", `<p>Nice work 🎉</p>`],
  ["emoji-icon", "app-tsx", "ui/a.tsx", `const tabs = [{ icon: "📊", label: "Stats" }];`],
  [
    "letter-icon",
    "app-tsx",
    "ui/a.tsx",
    `export const A = ({ name }) => <span className="avatar">{name[0].toUpperCase()}</span>;`,
  ],
  // errors
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `load().catch((e) => { status.textContent = e.message; });`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `load().catch((e) => { status.textContent = "Could not load the list. " + e.message; });`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `try { await x(); } catch (err) { setError((err as Error).message); }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `const { error } = useQuery();\nreturn <p>{error.message}</p>;`,
  ],
  ["", "app-plain", "ui/app.js", `try{ await x() }catch(e){ console.error(e.message); }`],
  [
    "raw-error",
    "standalone",
    "app.js",
    `fetch("/x").catch(err => out.innerHTML = "<p>" + err + "</p>");`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `const msg = err instanceof Error ? err.message : String(err);\nbox.textContent = msg;`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `function show(m){ $("err").textContent = m; }\ntry{ a() }catch(e){ show(e.message) }`,
  ],
  // background
  [
    "page-background",
    "app-plain",
    "ui/style.css",
    `html, body { height:100%; background: var(--wb-surface) }`,
  ],
  ["", "app-plain", "ui/style.css", `body { background: var(--wb-canvas) }`],
  [
    "page-background",
    "app-plain",
    "ui/style.css",
    `.shell { min-height: 100vh; background: var(--wb-surface) }`,
  ],
  [
    "page-background",
    "app-tsx",
    "ui/index.html",
    `<style>body{background-color:var(--ui-surface-muted)}</style>`,
  ],
  [
    "page-background",
    "app-plain",
    "ui/index.html",
    `<body style="background: var(--wb-surface)"><p>x</p></body>`,
  ],
  [
    "page-background",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <main className="flex min-h-screen bg-muted p-4" />;`,
  ],
  [
    "",
    "product",
    "library/x/src/web/a.tsx",
    `export const A = () => <div className="flex h-10 bg-muted" />;`,
  ],
  // dialogs
  ["browser-dialog", "app-plain", "ui/app.js", `if (!confirm("Delete?")) return;`],
  ["browser-dialog", "product", "library/x/src/web/a.tsx", `window.alert(S.saved);`],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const confirm = await ask(); dialog.confirm(); function prompt(x){}`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `import { confirm } from "./dialogs";\nif (await confirm("x")) go();`,
  ],
  // width
  ["fixed-width", "app-plain", "ui/style.css", `.wrap{width:900px;margin:0 auto}`],
  ["", "app-plain", "ui/style.css", `.wrap{max-width:900px;margin:0 auto}`],
  [
    "fixed-width",
    "app-plain",
    "ui/style.css",
    `.grid{display:grid;grid-template-columns:260px 1fr 240px}`,
  ],
  [
    "",
    "app-plain",
    "ui/style.css",
    `.grid{display:grid;grid-template-columns:260px 1fr 240px}\n@media (max-width:700px){.grid{grid-template-columns:1fr}}`,
  ],
  [
    "fixed-width",
    "app-plain",
    "ui/style.css",
    `.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr))}`,
  ],
  ["", "app-plain", "ui/style.css", `.t-wrap{overflow-x:auto}\n.t-wrap table{min-width:640px}`],
  ["fixed-width", "app-tsx", "ui/a.tsx", `export const A = () => <div style={{ width: 480 }} />;`],
  ["fixed-width", "app-plain", "ui/style.css", `body{min-width:1024px}`],
];

const run = ([, surface, path, text]: Case) =>
  scan([{ path, text }], { surface }).findings.map((f) => f.rule);

describe("a mistake, however it is written", () => {
  it.each(CASES.filter(([rule]) => rule !== ""))("%s on %s: %s %s", (...c) => {
    expect(run(c)).toContain(c[0]);
  });
});

describe("code that only looks like one", () => {
  it.each(CASES.filter(([rule]) => rule === ""))("%s%s: %s %s", (...c) => {
    expect(run(c)).toEqual([]);
  });
});
