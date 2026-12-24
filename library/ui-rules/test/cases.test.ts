/** Ways the same mistake is written, and code that only looks like one. */
import { describe, expect, it } from "vitest";
import { scan, type Surface } from "../src/index.js";

/** The rule that must be found, or "" where nothing may be. */
type Case = readonly [rule: string, surface: Surface, path: string, text: string];

const P = "library/x/src/web/a.tsx";

const CASES: readonly Case[] = [
  [
    "warning-words",
    "product",
    P,
    `export const A = ({ why }) => <b className="text-warning"><XIcon /><i>{why}</i></b>;`,
  ],
  [
    "",
    "product",
    P,
    `export const A = ({ why }) => <b className="text-warning"><XIcon /><i className="text-foreground">{why}</i></b>;`,
  ],
  [
    "warning-words",
    "product",
    P,
    `export const A = () => <b className="text-warning">Unsaved</b>;`,
  ],
  [
    "warning-words",
    "product",
    P,
    `export const A = ({ n }) => <b className="text-warning">{n}</b>;`,
  ],
  ["", "product", P, `export const A = () => <b className="text-warning"><UnplugIcon /></b>;`],
  ["", "product", P, `export const A = ({ icon }) => <b className="text-warning">{icon}</b>;`],
  // a value that reaches the style by a name
  [
    "px-text",
    "app-tsx",
    "ui/app.tsx",
    `const SMALL = 13;\nexport const A = () => <p style={{ fontSize: SMALL }}>a</p>;`,
  ],
  ["px-text", "app-plain", "ui/app.js", "const SMALL = 13;\nel.style.fontSize = `${SMALL}px`;"],
  [
    "",
    "app-tsx",
    "ui/app.tsx",
    `const STEP = 13;\nexport const A = ({ n }) => <p style={{ fontSize: STEP * n + "rem" }}>a</p>;`,
  ],
  [
    "",
    "app-tsx",
    "ui/app.tsx",
    `const ROWS = 13;\nexport const A = () => <p style={{ opacity: 1 }}>{ROWS}</p>;`,
  ],
  [
    "fixed-color",
    "app-tsx",
    "ui/app.tsx",
    "export const Tag = ({ hue }) => <p className={`p-2 bg-${hue}-100`}>a</p>;",
  ],
  [
    "",
    "app-tsx",
    "ui/app.tsx",
    "export const Tag = ({ n }) => <p className={`col-${n}-100`}>a</p>;",
  ],
  // an error's own words, by every way they reach the page
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (e) { setError(e instanceof Error ? e.message : S.failed) }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (e) { setError(e.message || "The order could not be saved.") }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `class SaveError extends Error {}
const save = async (r) => { throw new SaveError(await r.text()); };
try { a() } catch (e) { setError(e instanceof SaveError ? e.message : "The order could not be saved.") }`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `load().catch(function (e) { out.textContent = e.message; });`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `load().then(draw, (e) => { out.textContent = e.message; });`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `load().then(draw, function (reason) { out.textContent = reason.message; });`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `try { a() } catch ({ message }) { out.textContent = message; }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `const q = useQuery({ onError: (e) => setNote(e.message) });`,
  ],
  ["raw-error", "app-tsx", "ui/a.tsx", `export const A = () => <p>{query.error.message}</p>;`],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <p>{query.error?.message ?? "Something went wrong"}</p>;`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (err) { setState({ busy: false, error: err.message }); }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (err) { setRows((prev) => ({ ...prev, [id]: { status: "failed", error: err.message } })); }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (err) { dispatch({ type: "failed", message: String(err) }); }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `let why = null;
try { a() } catch (e) { why = e instanceof Error ? e.message : String(e); }
if (why !== null) setFailure({ text: why, report: null });`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `const r = await fetch("/x");
if (!r.ok) { setError(await r.text()); return; }`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `const r = await fetch("/x");
if (!r.ok) { out.textContent = await r.text(); return; }`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `const r = await fetch("/x");
if (!r.ok) { out.textContent = r.statusText; return; }`,
  ],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `const words = (e) => (e instanceof Error ? e.message : String(e));
try { a() } catch (e) { setError(words(e)); }`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `try { a() } catch (e) { out.textContent = JSON.stringify(e); }`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (e) { setError(e.message.includes("409") ? "Someone else changed it. Load it again." : "The order could not be saved."); }`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `class SaveError extends Error {}
const save = async () => { throw new SaveError("The file is larger than 5 MB."); };
try { a() } catch (e) { setError(e instanceof SaveError ? e.message : "The order could not be saved.") }`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `const words = (e) => (e.status === 409 ? "Someone else changed it." : "The order could not be saved.");
try { a() } catch (e) { setError(words(e)); }`,
  ],
  ["", "app-tsx", "ui/a.tsx", `try { a() } catch (e) { setRows([]); log({ error: e.message }); }`],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div><strong>The orders could not be loaded</strong><p>{error.message}</p></div>;`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <Notice title="The orders could not be loaded" description={error.message} />;`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const r = await fetch("/notes.md");
if (!r.ok) throw new Error("no notes");
out.textContent = await r.text();`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `const t = await file.text();
setText(t);`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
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
    "app-tsx",
    "ui/a.tsx",
    `try { a() } catch (err) {
  if (err instanceof ReplyError) {
    dispatch({ type: "refused", message: err.message });
  } else dispatch({ type: "ended" });
}`,
  ],
  [
    "",
    "product",
    "library/x/src/web/a.tsx",
    `const A = () => <main><p>{t.desc}</p><Alert><Icon /><AlertDescription><span>{String(error)}</span></AlertDescription></Alert></main>;`,
  ],
  // the page's own background, whichever box paints it
  ["page-background", "app-plain", "ui/style.css", `.shell{height:100%;background:#fff}`],
  [
    "page-background",
    "app-plain",
    "ui/style.css",
    `body::before{content:"";position:fixed;inset:0;background:#fafafa}`,
  ],
  [
    "page-background",
    "product",
    P,
    `const A = () => <iframe className="h-screen w-full bg-white" title="Preview" />;`,
  ],
  ["", "app-plain", "ui/style.css", `.fill{height:100%;background:var(--wb-surface)}`],
  ["", "app-plain", "ui/style.css", `body::before{content:"";background:var(--wb-accent)}`],
  // a text and a background that are not a pair in every theme
  ["color-pair", "app-plain", "ui/a.css", `.a{background:var(--wb-accent);color:var(--wb-fg)}`],
  [
    "color-pair",
    "app-plain",
    "ui/a.css",
    `.a{background:var(--wb-tone-danger-fg);color:var(--wb-tone-danger-fg)}`,
  ],
  [
    "color-pair",
    "app-plain",
    "ui/a.css",
    `.a{background:var(--wb-accent)}\n.a .b{color:var(--wb-muted)}`,
  ],
  ["color-pair", "product", P, `const A = () => <p className="bg-primary text-foreground">a</p>;`],
  // A fill that comes with a choice while the text stays as it was.
  [
    "color-pair",
    "product",
    P,
    `const A = () => <p className={cn("text-foreground", on && "bg-primary")}>a</p>;`,
  ],
  [
    "color-pair",
    "product",
    P,
    `const A = () => <p className={cn("text-foreground", on ? "bg-primary" : "bg-transparent")}>a</p>;`,
  ],
  [
    "",
    "product",
    P,
    `const A = () => <p className={cn("text-foreground", on && "bg-primary text-primary-foreground")}>a</p>;`,
  ],
  [
    "",
    "product",
    P,
    `const A = () => <p className={cn("text-foreground", on && "bg-primary", on && "text-primary-foreground")}>a</p>;`,
  ],
  [
    "",
    "product",
    P,
    `const A = () => <p className={cn("text-foreground text-sm", on && "bg-primary/10")}>a</p>;`,
  ],
  ["", "app-plain", "ui/a.css", `.a{background:var(--wb-accent);color:var(--wb-accent-fg)}`],
  ["", "app-plain", "ui/a.css", `.a{background:var(--wb-tone-danger-bg);color:var(--wb-fg)}`],
  ["", "app-plain", "ui/a.css", `.a{background:var(--wb-accent);color:var(--on-photo)}`],
  ["", "product", P, `const A = () => <p className="bg-primary/10 text-foreground">a</p>;`],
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
  // The ring of /workbench-ui.css outweighs a class on a field or a button, not a rule for its focus.
  [
    "",
    "app-plain",
    "ui/index.html",
    `<style>.field{outline:none}</style><input class="field" aria-label="a">`,
  ],
  [
    "focus-hidden",
    "app-plain",
    "ui/index.html",
    `<style>.field:focus{outline:none}</style><input class="field" aria-label="a">`,
  ],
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
  [
    "clickable-box",
    "product",
    P,
    `const A = () => <TableRow onClick={open}><TableCell>a</TableCell></TableRow>;`,
  ],
  [
    "",
    "product",
    P,
    `const A = () => <TableRow onClick={open}><TableCell><Button onClick={open}>a</Button></TableCell></TableRow>;`,
  ],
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
  [
    "fixed-color",
    "app-tsx",
    "ui/a.tsx",
    `const card: React.CSSProperties = { background: "#fafafa", padding: 8 };`,
  ],
  [
    "fixed-color",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <Chart colors={["#4e79a7", "#f28e2b"]} stroke="#999" />;`,
  ],
  [
    "fixed-color",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <svg><path stroke="#888" d="M0 0L10 10" /></svg>;`,
  ],
  ["fixed-color", "app-plain", "ui/app.js", `el.setAttribute("style", "color: crimson");`],
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    "row.innerHTML = `<td style=\"background:${ok ? '#e6ffed' : '#ffeef0'}\">x</td>`;",
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    `const COLORS = ["#2563eb", "#16a34a"];\nbar.style.background = COLORS[i % 2];`,
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    `ctx.strokeStyle = "#ddd"; const ctx2 = document.querySelector("canvas").getContext("2d");`,
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/style.css",
    `:root{--brand:#0055ff}\nbutton{background:var(--brand)}`,
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/style.css",
    `@media (prefers-color-scheme: dark){body{color:#eee}}`,
  ],
  ["fixed-color", "product", P, `export const A = () => <div className="bg-black/40" />;`],
  [
    "fixed-color",
    "product",
    P,
    `export const A = () => <div className={active ? "border-blue-500" : ""} />;`,
  ],
  [
    "fixed-color",
    "product",
    P,
    `const TONES = { ok: "text-emerald-600", bad: "text-rose-600" } as const;`,
  ],
  [
    "fixed-color",
    "product",
    "library/x/src/web/a.ts",
    `export const toneClass = (t: string) => t === "bad" ? "bg-red-100" : "bg-muted";`,
  ],
  [
    "",
    "product",
    P,
    `export const A = () => <div className="bg-(--card) shadow-(--shadow-8) text-current bg-transparent" />;`,
  ],
  [
    "",
    "app-plain",
    "ui/style.css",
    `.a{color:var(--wb-fg, #222);background:var(--ui-surface, var(--wb-surface, #fff))}`,
  ],
  ["fixed-color", "app-plain", "ui/style.css", `.a{color:var(--my-ink, #222)}`],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const slide = { background: "#0f172a", elements: [] };\nawait send("/decks", "POST", { text: JSON.stringify(slide) });`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `if (/^#[0-9a-f]{6}$/i.test(input.value)) preview.style.background = input.value;`,
  ],
  ["", "standalone", "index.html", `<body style="background:#fdf6e3;color:#333">Hello</body>`],
  ["px-text", "app-tsx", "ui/a.tsx", `export const A = () => <b className="text-[13px]">x</b>;`],
  ["px-text", "app-plain", "ui/index.html", `<style>h1{font:700 24px/1.2 var(--wb-font)}</style>`],
  [
    "fixed-font",
    "app-plain",
    "ui/index.html",
    `<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"><style>body{font-family:'Inter',sans-serif}</style>`,
  ],
  [
    "fixed-font",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <b style={{ fontFamily: "Georgia, serif" }}>x</b>;`,
  ],
  ["fixed-font", "app-plain", "ui/app.js", `el.style.fontFamily = "monospace";`],
  ["", "app-plain", "ui/style.css", `code{font-family:var(--wb-mono)}button{font:inherit}`],
  ["small-text", "product", P, `export const A = () => <i style={{ fontSize: "0.6rem" }}>x</i>;`],
  ["small-text", "standalone", "style.css", `.foot{font-size:.7rem}`],
  ["small-text", "standalone", "style.css", `.foot{font-size:8pt}`],
  ["small-text", "standalone", "style.css", `.foot{font-size:clamp(10px, 1vw, 14px)}`],
  ["", "standalone", "style.css", `.foot{font-size:12px;line-height:10px}`],
  ["raw-control", "product", P, `export const A = () => <textarea rows={3} />;`],
  ["raw-control", "product", P, `export const A = () => <div role="dialog" aria-modal>…</div>;`],
  ["raw-control", "app-tsx", "ui/a.tsx", `export const A = () => <dialog ref={r}>x</dialog>;`],
  [
    "raw-control",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div role="switch" aria-checked={on} tabIndex={0} />;`,
  ],
  ["", "app-plain", "ui/index.html", `<button type="button">Save</button><input><select></select>`],
  [
    "",
    "product",
    P,
    `export const A = () => <CardTitle render={<button type="button" onClick={go} />}>x</CardTitle>;`,
  ],
  ["", "product", P, `export const A = () => <Input render={(p) => <input {...p} />} />;`],
  [
    "raw-z-index",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div style={{ position: "fixed", zIndex: 9999 }} />;`,
  ],
  ["raw-z-index", "app-plain", "ui/index.html", `<div style="position:fixed;z-index:100">x</div>`],
  ["raw-z-index", "product", P, `export const A = () => <div className="fixed inset-0 z-50" />;`],
  ["raw-z-index", "product", "library/x/src/web/a.css", `.x{z-index:3}`],
  ["raw-z-index", "app-plain", "ui/style.css", `:root{--z-modal:1000}\n.m{z-index:var(--z-modal)}`],
  ["", "product", P, `export const A = () => <div className="z-auto z-modal" />;`],
  [
    "transition-all",
    "app-plain",
    "ui/style.css",
    `.a{transition-property:all;transition-duration:var(--ui-dur-fast)}`,
  ],
  ["transition-all", "product", P, `export const A = () => <div className="transition-all" />;`],
  [
    "fixed-duration",
    "product",
    P,
    `export const A = () => <div className="transition-colors duration-200" />;`,
  ],
  ["fixed-duration", "app-plain", "ui/style.css", `.a{transition:opacity .2s ease}`],
  [
    "fixed-duration",
    "app-plain",
    "ui/app.js",
    `el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 });`,
  ],
  [
    "fixed-duration",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div style={{ transition: "transform 300ms" }} />;`,
  ],
  [
    "",
    "app-plain",
    "ui/style.css",
    `.spin{animation:spin 1s linear infinite}@keyframes spin{to{rotate:1turn}}`,
  ],
  [
    "reduced-motion",
    "app-plain",
    "ui/style.css",
    `.a::after{content:"";animation:pulse 1.2s infinite}@keyframes pulse{50%{opacity:.4}}`,
  ],
  [
    "reduced-motion",
    "app-tsx",
    "ui/a.css",
    `.a{animation:pulse 1.2s infinite}@keyframes pulse{50%{opacity:.4}}`,
  ],
  [
    "",
    "standalone",
    "style.css",
    `@media (prefers-reduced-motion: no-preference){.a{animation:fade 1s}}@keyframes fade{from{opacity:0}}`,
  ],
  [
    "focus-hidden",
    "product",
    P,
    `export const A = () => <a href="#" className="focus:outline-none">x</a>;`,
  ],
  [
    "focus-hidden",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <a href="#" style={{ outline: "none" }}>x</a>;`,
  ],
  // the whole line of a ring, taken for its colour
  [
    "focus-ring-line",
    "app-tsx",
    "ui/a.css",
    `.tab:focus-visible{outline:2px solid var(--ui-focus-ring, var(--ui-accent))}`,
  ],
  [
    "focus-ring-line",
    "app-plain",
    "ui/a.css",
    `.tab:focus{box-shadow:0 0 0 2px var(--ui-focus-ring)}`,
  ],
  ["", "app-tsx", "ui/a.css", `.tab:focus-visible{outline:var(--ui-focus-ring, 2px solid blue)}`],
  ["", "app-tsx", "ui/a.css", `.tab:focus-visible{box-shadow:var(--ui-focus-ring-input)}`],
  ["", "app-tsx", "ui/a.css", `.tab:focus-visible{outline:var(--ui-focus-ring) !important}`],
  ["", "app-tsx", "ui/a.css", `.tab:focus-visible{border:var(--ui-focus-ring)}`],
  ["focus-ring-line", "app-tsx", "ui/a.css", `.tab:focus{outline-color:var(--ui-focus-ring)}`],
  [
    "",
    "app-tsx",
    "ui/a.css",
    `:root{--ring:var(--ui-focus-ring)} .tab:focus-visible{outline:var(--ring)}`,
  ],
  ["focus-hidden", "app-plain", "ui/style.css", `button:focus-visible{outline:0}`],
  ["focus-hidden", "standalone", "style.css", `* { outline: none !important; }`],
  [
    "",
    "product",
    P,
    `export const A = () => <a href="#" className="outline-none focus-visible:ring-2">x</a>;`,
  ],
  ["", "standalone", "style.css", `main:focus{outline:none}`],
  ["image-alt", "product", P, `export const A = () => <img src={u} className="size-4" />;`],
  ["", "product", P, `export const A = (p) => <img {...p} />;`],
  [
    "clickable-box",
    "product",
    P,
    `export const A = () => <div className="row" onClick={() => open(id)}><span>{name}</span></div>;`,
  ],
  ["clickable-box", "app-plain", "ui/index.html", `<span class="link" onclick="go()">More</span>`],
  [
    "clickable-box",
    "app-plain",
    "ui/app.js",
    `const card = document.createElement("div");\ncard.className = "card";\ncard.onclick = () => open(card);\nroot.appendChild(card);`,
  ],
  [
    "",
    "product",
    P,
    `export const A = () => <div onClick={(e) => e.stopPropagation()}><Button>x</Button></div>;`,
  ],
  [
    "",
    "app-plain",
    "ui/index.html",
    `<div role="button" tabindex="0" onclick="go()" onkeydown="key(event)">x</div>`,
  ],
  ["", "app-plain", "ui/index.html", `<label onclick="x()">a</label>`],
  ["emoji-icon", "product", P, `export const A = () => <Button>🚀 Deploy</Button>;`],
  ["emoji-icon", "app-plain", "ui/app.js", `btn.textContent = "⚙️";`],
  ["emoji-icon", "app-plain", "ui/index.html", `<h2>📊 Dashboard</h2>`],
  [
    "drawn-icon",
    "product",
    P,
    `export const A = () => <button><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 12h14"/></svg></button>;`,
  ],
  [
    "letter-icon",
    "product",
    P,
    `export const A = ({ agent }) => <div className="size-8 rounded-full bg-muted">{agent.name.charAt(0)}</div>;`,
  ],
  [
    "letter-icon",
    "product",
    P,
    `export const A = ({ agent }) => <div className="size-8 rounded-full">{agent.name.slice(0, 1).toUpperCase()}</div>;`,
  ],
  ["", "product", P, `export const A = ({ m }) => <p>{m.text /* 😀 */}</p>;`],
  [
    "raw-error",
    "product",
    P,
    `export const A = () => { try { x(); } catch (e) { toast.error(String(e)); } };`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `load().catch(showError);\nfunction showError(err) { $("out").textContent = err.message; }`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    `window.onerror = (msg) => { };\ntry { a(); } catch (e) { alert(e); }`,
  ],
  ["raw-error", "app-tsx", "ui/a.tsx", `export const A = ({ error }) => <pre>{error.stack}</pre>;`],
  [
    "raw-error",
    "app-tsx",
    "ui/a.tsx",
    `const [err, setErr] = useState("");\nfetch("/x").catch((e) => setErr(e.message));\nreturn <p>{err}</p>;`,
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    'catchAll((error) => { box.innerHTML = `<p class="err">${error.message}</p>`; });',
  ],
  [
    "raw-error",
    "app-plain",
    "ui/app.js",
    "try{a()}catch(err){ box.innerHTML = `Error: ${err.message}`; }",
  ],
  ["", "app-tsx", "ui/a.tsx", `catch (e) { report(e); setError(t("saveFailed")); }`],
  ["page-background", "app-plain", "ui/style.css", `:root{background:var(--wb-surface)}`],
  [
    "page-background",
    "app-plain",
    "ui/style.css",
    `body{background-image:linear-gradient(var(--wb-surface),var(--wb-bg))}`,
  ],
  [
    "page-background",
    "app-tsx",
    "ui/a.tsx",
    `export const App = () => <div style={{ minHeight: "100vh", background: "var(--ui-surface)" }} />;`,
  ],
  [
    "page-background",
    "app-plain",
    "ui/style.css",
    `#app{min-height:100vh;background:var(--wb-surface)}`,
  ],
  ["", "app-plain", "ui/style.css", `body{background:transparent}`],
  ["", "app-plain", "ui/style.css", `body{background:var(--ui-canvas)}`],
  [
    "browser-dialog",
    "app-plain",
    "ui/index.html",
    `<button onclick="return confirm('Sure?')">x</button>`,
  ],
  [
    "browser-dialog",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <Button onClick={() => globalThis.confirm("x") && del()}>x</Button>;`,
  ],
  ["", "app-plain", "ui/app.js", `const { alert } = strings; show(alert.title); this.alert("x");`],
  ["fixed-width", "app-plain", "ui/style.css", `.modal{min-width:500px}`],
  ["fixed-width", "standalone", "index.html", `<div style="width:1200px;margin:auto">x</div>`],
  ["fixed-width", "product", P, `export const A = () => <div className="w-[640px]" />;`],
  ["fixed-width", "product", P, `export const A = () => <div className="min-w-96" />;`],
  [
    "fixed-width",
    "product",
    P,
    `export const A = () => <div className="grid grid-cols-[280px_1fr_320px]" />;`,
  ],
  ["fixed-width", "app-plain", "ui/style.css", `.side{flex:0 0 420px}`],
  ["", "app-plain", "ui/style.css", `.modal{width:min(500px,90vw)}`],
  ["", "product", P, `export const A = () => <div className="w-full max-w-2xl" />;`],
  ["", "product", P, `export const A = () => <div className="w-80" />;`],
  [
    "window-width",
    "product",
    P,
    `export const A = () => <div className="flex-col lg:flex-row" />;`,
  ],
  ["", "app-plain", "ui/style.css", `@media (max-width:600px){.a{display:none}}`],
  ["window-width", "product", P, "if (window.innerWidth < 768) setColumns(1);"],
  ["", "product", P, "const width = Math.min(window.innerWidth, 640);"],
  [
    "",
    "product",
    P,
    '<DialogContent className="sm:max-w-lg"><div className="grid sm:grid-cols-2" /></DialogContent>;',
  ],
  ["", "product", P, '<section className="px-4 md:px-6 sm:max-w-sm" />;'],
  // a time beside a curve from the theme is still a time
  ["fixed-duration", "app-plain", "ui/a.css", `.a{transition:opacity 200ms var(--wb-ease)}`],
  ["fixed-duration", "app-tsx", "ui/a.css", `.a{transition:opacity .2s var(--ui-ease-out)}`],
  ["", "app-plain", "ui/a.css", `.a{transition:opacity var(--ui-dur-fast, 200ms) ease-out}`],
  ["", "app-plain", "ui/a.css", `.a{transition:opacity calc(var(--ui-dur-fast) * 2) ease}`],
  [
    "fixed-duration",
    "app-plain",
    "ui/app.js",
    `const FADE = "opacity 200ms ease";\nel.style.transition = FADE;`,
  ],
  [
    "transition-all",
    "app-plain",
    "ui/a.css",
    `:root{--move:all var(--ui-dur-fast, 150ms)}\n.a{transition:var(--move)}`,
  ],
  [
    "transition-all",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <p className="[transition:all_0.2s]">a</p>;`,
  ],
  ["raw-z-index", "app-plain", "ui/a.css", `:root{--top:9999}\n.a{z-index:var(--top)}`],
  ["", "app-plain", "ui/a.css", `:root{--top:1}\n.a{z-index:var(--top)}`],
  [
    "raw-z-index",
    "app-tsx",
    "ui/a.tsx",
    `const TOP = 9999;\nexport const A = () => <p style={{ zIndex: TOP }}>a</p>;`,
  ],
  // CSS in an ordinary string
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    `const css = ".row { color: #c00; }";\nstyle.textContent = css;`,
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    `style.textContent = ".a { padding: 4px }" + ".row { color: #c00 }";`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const note = "use { color: red } here";\nout.textContent = note;`,
  ],
  // clicks on what is no button
  ["clickable-box", "app-plain", "ui/app.js", `const row = el("div", "row");\nrow.onclick = open;`],
  ["clickable-box", "app-plain", "ui/app.js", `const row = h("li", { onclick: open }, name);`],
  [
    "clickable-box",
    "app-plain",
    "ui/app.js",
    `const row = el("div", { class: "row", onClick: () => open(id) });`,
  ],
  ["", "app-plain", "ui/app.js", `const row = el("button", "row");\nrow.onclick = open;`],
  ["", "app-plain", "ui/app.js", `const row = h("button", { onclick: open }, name);`],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const row = h("div", { class: "row" }, h("button", { onclick: open }, name));`,
  ],
  [
    "clickable-box",
    "app-plain",
    "ui/index.html",
    `<div class="tile">A</div><script>document.querySelectorAll(".tile").forEach((t) => t.addEventListener("click", open));</script>`,
  ],
  [
    "clickable-box",
    "app-plain",
    "ui/index.html",
    `<div class="tile">A</div><script>document.querySelectorAll(".tile").forEach((t) => { t.onclick = () => open(t); });</script>`,
  ],
  [
    "clickable-box",
    "app-plain",
    "ui/index.html",
    `<div id="card">A</div><script>document.querySelector("#card").addEventListener("click", open);</script>`,
  ],
  [
    "",
    "app-plain",
    "ui/index.html",
    `<button class="tile">A</button><script>document.querySelectorAll(".tile").forEach((t) => t.addEventListener("click", open));</script>`,
  ],
  [
    "",
    "app-plain",
    "ui/index.html",
    `<ul id="list"></ul><script>document.querySelector("#list").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) open(b.dataset.id); });</script>`,
  ],
  [
    "clickable-box",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <motion.div onClick={open}>a</motion.div>;`,
  ],
  [
    "clickable-box",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div role="button" onClick={open}>a</div>;`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div role="button" tabIndex={0} onKeyDown={key} onClick={open}>a</div>;`,
  ],
  [
    "clickable-box",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div className="photo-overlay" onClick={open}>View</div>;`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div className="overlay" onClick={onClose} />;`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div className="overlay" onClick={() => setOpen(false)}><Panel /></div>;`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const mask = document.createElement("div");\nmask.className = "mask";\nmask.onclick = (e) => { if (e.target === mask) mask.remove(); };`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `const list = document.createElement("div");\nlist.addEventListener("click", (e) => { const row = e.target.closest("[data-id]"); if (row) open(row.dataset.id); });`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <div className="field" onClick={() => input.current?.focus()}><Icon /></div>;`,
  ],
  // the letter of a name that may be missing
  [
    "letter-icon",
    "app-tsx",
    "ui/a.tsx",
    `export const A = ({ title }) => <span>{(title ?? "?")[0]}</span>;`,
  ],
  [
    "letter-icon",
    "app-tsx",
    "ui/a.tsx",
    `export const A = ({ title }) => <span>{(title || "?").charAt(0).toUpperCase()}</span>;`,
  ],
  // the browser's box, in a file that has a name like it
  [
    "browser-dialog",
    "app-plain",
    "ui/app.js",
    `const labels = { confirm: "Yes" };\nif (confirm("Delete?")) remove();`,
  ],
  [
    "browser-dialog",
    "app-tsx",
    "ui/a.tsx",
    `const A = ({ onDone }) => <Button onClick={() => { if (confirm(S.sure)) onDone({ confirm: true }); }} />;`,
  ],
  [
    "browser-dialog",
    "app-plain",
    "ui/app.js",
    `function draw(confirm) { confirm(); }\nfunction drop() { if (confirm("Delete?")) remove(); }`,
  ],
  [
    "",
    "app-plain",
    "ui/app.js",
    `import { confirm } from "./dialog.js";\nif (await confirm("Delete?")) remove();`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `const { confirm, modals } = useConfirm();\nconst drop = () => confirm("Delete?");`,
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export function A({ confirm }: Props) { return <Button onClick={() => confirm()} />; }`,
  ],
  // focus
  ["", "standalone", "a.html", `<style>.box{outline:none}</style><div class="box">a</div>`],
  [
    "",
    "standalone",
    "a.html",
    `<style>.region:focus{outline:none}</style><section class="region" tabindex="-1">a</section>`,
  ],
  [
    "focus-hidden",
    "standalone",
    "a.html",
    `<style>.box{outline:none}</style><div class="box" tabindex="0">a</div>`,
  ],
  [
    "focus-hidden",
    "standalone",
    "a.html",
    `<style>.go{outline:none}</style><a class="go" href="/">a</a>`,
  ],
  ["focus-hidden", "standalone", "a.css", `.go{outline:none}`],
  // width
  [
    "",
    "app-plain",
    "ui/index.html",
    `<style>.wrap{overflow-x:auto}.wide{width:900px}</style><div class="wrap"><table class="wide"><tr><td>a</td></tr></table></div>`,
  ],
  [
    "fixed-width",
    "app-plain",
    "ui/index.html",
    `<style>.wrap{overflow-x:auto}.wide{width:900px}</style><div class="wrap"></div><div class="wide">a</div>`,
  ],
  ["", "app-plain", "ui/a.css", `*{max-width:100%}\n.a{width:480px}`],
  ["", "app-plain", "ui/index.html", `<style>img,.card{max-width:100%}.card{width:480px}</style>`],
  // a picture is not a theme
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    `export const A = () => <img className="dark:brightness-75" src={src} alt="A map" />;`,
  ],
  [
    "",
    "app-plain",
    "ui/a.css",
    `.a{-webkit-mask-image:linear-gradient(#000,transparent);mask-image:linear-gradient(black,transparent)}`,
  ],
  // The same handed on in a variable; a veil in a colour is a colour, whatever it is called.
  [
    "",
    "app-plain",
    "ui/a.css",
    `.a{--fade-mask:linear-gradient(#000,transparent);mask-image:var(--fade-mask)}`,
  ],
  [
    "",
    "product",
    P,
    `const A = () => <p className="[--fade-mask:linear-gradient(#000,#000)]">a</p>;`,
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/a.css",
    `:root{--modal-mask:#00000080}.a{background:var(--modal-mask)}`,
  ],
  // a page of its own inside a string: printed, mailed or shown in a frame
  [
    "",
    "app-plain",
    "ui/app.js",
    'const w = window.open("");\nw.document.write(`<!doctype html><html><head><style>body{background:#fff;color:#111;font-size:12px}</style></head><body><h1 style="color:#c00">${title}</h1></body></html>`);',
  ],
  [
    "",
    "app-tsx",
    "ui/a.tsx",
    'export const A = () => <iframe title="Mail" srcDoc={`<html><body style="background:#fff;color:#333">${body}</body></html>`} />;',
  ],
  [
    "fixed-color",
    "app-plain",
    "ui/app.js",
    'list.innerHTML = `<li style="color:#c00">${name}</li>`;',
  ],
  // a hidden field the button beside it opens
  [
    "",
    "product",
    P,
    `const A = () => <><input ref={pick} type="file" className="hidden" onChange={add} /><Button onClick={() => pick.current?.click()}>Add</Button></>;`,
  ],
  ["raw-control", "product", P, `const A = () => <input type="file" onChange={add} />;`],
  // a list a person picks files in is no select
  [
    "",
    "product",
    P,
    `const A = () => <div role="listbox" aria-multiselectable="true" aria-label="Files">{rows}</div>;`,
  ],
  ["raw-control", "product", P, `const A = () => <div role="listbox">{options}</div>;`],
  // a wide grid in its own scroller, and motion's own switch
  [
    "",
    "product",
    P,
    `const A = () => <div className="overflow-auto"><div className="grid grid-cols-[14rem_14rem]" /></div>;`,
  ],
  [
    "fixed-width",
    "product",
    P,
    `const A = () => <div className="p-2"><div className="grid grid-cols-[14rem_14rem]" /></div>;`,
  ],
  ["", "standalone", "a.css", `:root[data-motion="reduced"] .a{animation:fade 100ms both}`],
  // a reaction somebody gave is an emoji
  ["", "app-tsx", P, `const A = () => <BubbleReactions><span>👍</span></BubbleReactions>;`],
  ["", "app-tsx", P, `const A = () => <div className="reactions"><b>👍</b></div>;`],
  ["emoji-icon", "app-tsx", P, `const A = () => <Button><span>👍</span></Button>;`],
  // an argument of a call is not shown
  [
    "",
    "app-tsx",
    P,
    `const A = () => <p>{rows.length === 0 ? <Button onClick={() => setRows(initial)}>Reset</Button> : null}</p>;`,
  ],
  ["letter-icon", "app-tsx", P, `const A = () => <p>{icon ?? (initials)}</p>;`],
  // a page of its own that starts at its body
  [
    "",
    "app-tsx",
    P,
    'const html = `<body style="font: 15px system-ui; color: #333"><p>${n}</p></body>`;',
  ],
  // what a scroller's own position draws, unless it moves things
  [
    "",
    "standalone",
    "a.css",
    `@keyframes fade{from{opacity:0}} .a{animation:fade 1ms;animation-timeline:scroll(self)}`,
  ],
  [
    "reduced-motion",
    "standalone",
    "a.css",
    `@keyframes up{from{transform:translateY(4rem)}} .a{animation:up 1ms;animation-timeline:view()}`,
  ],
  // the kit's boxes show the focus of the link or the field in them
  [
    "",
    "app-tsx",
    P,
    `const A = () => <Card interactive><a href="#" className="outline-none after:absolute after:inset-0">a</a></Card>;`,
  ],
  [
    "focus-hidden",
    "app-tsx",
    P,
    `const A = () => <Card><a href="#" className="outline-none after:absolute after:inset-0">a</a></Card>;`,
  ],
  [
    "",
    "app-tsx",
    P,
    `const A = () => <InputGroup><textarea data-slot="input-group-control" className="outline-none" /></InputGroup>;`,
  ],
  // `all: unset` takes the ring with everything else
  ["focus-hidden", "app-tsx", "ui/a.css", `.list button{all:unset;padding:.5rem}`],
  [
    "",
    "app-tsx",
    "ui/a.css",
    `.list button{all:unset;padding:.5rem}.list button:focus-visible{outline:2px solid var(--ui-accent)}`,
  ],
  ["", "app-tsx", "ui/a.css", `.list dl{all:unset}`],
  // a caught error kept in a state of any name
  [
    "raw-error",
    "app-tsx",
    P,
    `const A = () => { const [failed, setFailed] = useState<Error | null>(null); const go = async () => { try { await run(); } catch (cause) { setFailed(cause as Error); } }; return <p>{failed.message}</p>; };`,
  ],
  [
    "raw-error",
    "app-tsx",
    P,
    `const A = () => { const [bad, setBad] = useState(null); const go = () => run().catch((e) => setBad(e)); return <p>{bad?.message}</p>; };`,
  ],
  [
    "",
    "app-tsx",
    P,
    `const A = () => { const [picked, setPicked] = useState(null); const go = () => setPicked(row); return <p>{picked.message}</p>; };`,
  ],
  // the focus shown by a row inside, or by the box around
  [
    "",
    "standalone",
    "a.tsx",
    `const A = () => <div tabIndex={0} className="group/wheel outline-none"><p className="group-focus-visible/wheel:ring-2">1</p></div>;`,
  ],
  [
    "focus-hidden",
    "standalone",
    "a.tsx",
    `const A = () => <div tabIndex={0} className="group/wheel outline-none"><p className="group-hover/wheel:ring-2">1</p></div>;`,
  ],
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
