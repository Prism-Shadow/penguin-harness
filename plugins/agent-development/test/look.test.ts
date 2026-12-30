/**
 * look.mjs of the penguin-plugin Skill draws a page in an installed browser and says what is wrong
 * with it. Each fault a person would see is named once, with its element; a sound page gets no line,
 * the two kinds that once cried wolf included (small targets, controls without a name).
 * A machine without a browser is told apart from a page without faults.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { browser, lookAlone, Looks, type Looked } from "./looks.js";

const SIDE_BY_SIDE = { concurrent: true, timeout: 240_000 };
let looks: Looks;
/** One look in the browser that all of them share. */
const look = (args: string[]): Promise<Looked> => looks.at(args);
beforeAll(async () => {
  if (browser !== undefined) looks = await Looks.start();
});
afterAll(() => looks?.stop());

const page = (body: string, css = ""): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta name="viewport" content="width=device-width"><style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff}${css}</style>${body}`)}`;

const SOUND = page(
  `<header><h1>Stock</h1></header><main><p>12 items</p><button aria-label="Close" class="x">×</button>
   <svg tabindex="0" width="60" height="20"><rect width="20" height="20"/></svg>
   <span class="sr">Only for a screen reader, far too long to be seen</span>
   <label>Temperature <input inputmode="decimal"></label></main>`,
  `.x{width:16px;height:16px;padding:0} .sr{position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap}
   svg:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid #06c;outline-offset:2px}`,
);
const FAULTY = page(
  `<header><h1>Stock</h1></header>
   <main><p class="pale">Nothing here yet</p><button class="go">Save it</button>
   <select><option>A very long name of a meeting that nobody shortened, with the whole of its agenda in it</option></select>
   <label>Amount <input id="amount" inputmode="decimal"></label>
   <label>Note <input id="note" type="text" maxlength="20"></label></main>
   <script>amount.addEventListener("input", () => { amount.value = amount.value.replace(/[^0-9.]/g, ""); });</script>`,
  `main{padding-left:30px} .pale{color:#bbb} .go{background:#222;color:#fff;border:0;padding:8px}
   .go:hover{background:#eee} button:focus{outline:none} select{width:600px}`,
);

/** Three rows of a bar and its value; the value's column is as wide as its text, or one for all. */
const bars = (row: string): string =>
  `<ul>${["¥1,234.00", "¥4", "¥12.5"]
    .map((v) => `<li class="${row}"><div class="t"><i></i></div><span>${v}</span></li>`)
    .join("")}</ul>`;
const BARS = `ul{list-style:none;padding:0} li{gap:8px;align-items:center} .loose{display:flex}
  .even{display:grid;grid-template-columns:1fr 90px} .t{flex:1;height:8px;background:#ddd}
  .t i{display:block;width:40%;height:8px;background:#36c} .line{line-height:1.5}`;

describe.skipIf(browser === undefined)("the look at a drawn page", SIDE_BY_SIDE, () => {
  it("finds nothing on a sound page", async () => {
    const seen = await look(["--url", SOUND]);
    expect(seen.err).toBe("");
    expect(seen.out).toContain("Nothing found in the states it was seen in.");
    expect(seen.code).toBe(0);
  });

  it("names what a person would see, each fault once, with its element", async () => {
    // This one and the page inside the app start a browser of their own, as for an Agent.
    const { code, out } = await lookAlone(["--url", FAULTY]);
    expect(code).toBe(1);
    const lines = out.split("\n").filter((line) => /^\d+\. /.test(line));
    for (const part of [
      /<p\.pale>.*hard to read: 1\.9:1/,
      /under the pointer.*<button\.go>.*as good as gone/,
      /\[narrow.*<select>.*outside the page at 390 px/,
      /<h1>.*starts at 24 px and the content under it at 54 px/,
      /with Tab.*<button\.go>.*same with and without/,
      /<input#amount>.*“-5” into “5”/,
      /<input#note>.*after 20 characters/,
    ])
      expect(
        lines.filter((line) => part.test(line)),
        String(part),
      ).toHaveLength(1);
  });

  it("names a torn value and bars that can't be compared, and leaves what only looks like them", async () => {
    // Each line is just wide enough for its first part, so that the rest stands on the next one.
    const cut = (first: string, rest: string) =>
      `<p class="cut"><span>${first}</span></p><p>${first}${rest}</p>`;
    const fit = `<script>for (const p of document.querySelectorAll(".cut")) {
      const next = p.nextElementSibling;
      next.style.width = Math.ceil(p.firstChild.getBoundingClientRect().width) + 3 + "px";
      p.remove();
    }</script>`;
    const bad = await look([
      "--url",
      page(`<h1>Stock</h1>${bars("loose")}${cut("现在只剩 12", " 件了")}${fit}`, BARS),
    ]);
    expect(bad.out).toMatch(/<div\.t>.*can't be compared/);
    expect(bad.out).toMatch(/breaks “12 件” in two/);
    const sound = await look([
      "--url",
      page(
        `<h1>Stock</h1>${bars("even")}
         <section style="width:800px;max-width:100%"><div class="t"><i></i></div></section>
         <section style="width:300px"><div class="t"><i></i></div><div class="t"><i></i></div></section>
         ${cut("12/24", " 周四")}${cut("14:30", " 本机时间")}${cut("10:30", " 次日送达")}
         ${cut("只剩 10", " 本周送到")}${cut("最近 7", " 日志")}${fit}`,
        BARS,
      ),
    ]);
    expect(sound.out).toContain("Nothing found in the states it was seen in.");
  });

  const CARDS = `.card{box-sizing:border-box;width:300px;max-width:100%;padding:12px;border:1px solid #888;border-radius:8px}
    .scroll{overflow-x:auto} th,td{padding:6px 10px;text-align:left} .n{text-align:right;white-space:nowrap}
    .low{height:60px} .cut{height:46px;overflow:hidden} .on{position:absolute;top:10px} button:focus-visible,[tabindex]:focus-visible{outline:2px solid #06c}`;
  const LONG =
    "Three lines of text stand here, and the box that they are in has a fixed height that is good for one and a half of them.";
  /** An order's table: the longest name in one column, and the total under the last. */
  const order = (item: string, sum: string) =>
    `<div class="card scroll" style="width:460px"><table><thead><tr><th>Item<th class="n">Count<th class="n">Amount</thead>
     <tbody><tr><td>Chair<td class="n">3<td class="n">$389.70<tr><td>${item}<td class="n">12<td class="n">$1,219.00</tbody>
     <tfoot><tr><th>Total<td class="n" colspan="2">${sum}</tfoot></table></div>`;

  // One page for each way in which a text goes missing, none of which moves the page's own edge.
  it.each([
    [
      "a total behind a sideways scroll",
      order("ErgonomicMeshOfficeChairWithHeadrestForTheHarbour", "$1,608.70"),
      /<td\.n> “\$1,608\.70” is a total, and .* of it is out of sight/,
    ],
    [
      "columns that one long name pushes out",
      `<div class="scroll" style="width:560px;max-width:100%"><table><tr><th>Name<th>Date<th>State
       <tr><td style="white-space:nowrap">A very long name of a harbour, with its pier and its lamp and its keeper<td class="n">2026-12-25<td>Open
       <tr><td>Short<td class="n">2026-12-24<td>Closed</table></div>`,
      /<table>.*last columns are out of sight, though it would fit: the column “Name” takes \d+ px/,
    ],
    [
      "a sentence that never wraps",
      `<div class="card scroll"><p style="white-space:nowrap">A sentence that is a good deal longer than its card, and does not wrap</p></div>`,
      /<p> “A sentence.*is one line of \d+ px in a box of \d+ px/,
    ],
    [
      "a word that leaves its card at the side",
      `<div class="card"><p style="width:260px">HarbourMasterOfficeReference20261225</p></div>`,
      /<p> “HarbourMaster.*reaches \d+ px out of the box it stands in, <div\.card>/,
    ],
    [
      "the same inside a portal's wrapper, which has no height",
      `<div style="position:absolute;top:90px;left:24px;width:80%"><div class="card" style="position:absolute"><p style="width:260px">HarbourMasterOfficeReference20261225</p></div></div>`,
      /<p> “HarbourMaster.*reaches \d+ px out of the box/,
    ],
    [
      "text under its card's lower edge",
      `<div class="card low"><p>${LONG}</p></div>`,
      /<p> “Three lines.*reaches \d+ px at the bottom out of the box/,
    ],
    [
      "lines that a low box cuts off",
      `<div class="card cut"><p style="margin:0">${LONG}</p></div>`,
      /<p> “Three lines.*loses (its last lines|part of a line)/,
    ],
    [
      "a cell that cuts its own text, inside a box that scrolls",
      `<div class="scroll" style="width:300px"><div style="width:600px"><div class="cell" style="width:120px;overflow:hidden;white-space:nowrap">Name of a harbour, too long</div></div></div>`,
      /<div\.cell>.*is cut \d+ px short/,
    ],
    [
      "a text over another one, below the first window",
      `<div style="height:1200px"></div><div style="position:relative;height:60px"><span class="on">Total of the order</span><span class="on" style="left:80px">$1,219.00</span></div>`,
      /<span\.on> “Total of the order” and <span\.on> “\$1,219\.00” lie over each other/,
    ],
  ])("names %s", async (_, body, fault) => {
    const { out } = await look(["--url", page(`<h1>Stock</h1>${body}`, CARDS)]);
    const lines = out.split("\n").filter((line) => /^\d+\. /.test(line));
    expect(lines, out).toEqual([expect.stringMatching(fault)]);
    // On a phone a table may slide, as long as its total is in sight.
    expect(lines[0]).toMatch(
      body.includes("<table") && !body.includes("Total")
        ? /^1\. \[wide; low;/
        : /^1\. \[wide; narrow;/,
    );
  });

  it("leaves what scrolls, shortens, folds or lies over something on purpose", async () => {
    const column = (i: number) => `<td style="white-space:nowrap">${i % 3 ? `Words ${i}` : i * 10}`;
    const wide = Array.from({ length: 24 }, (_, i) => column(i)).join("");
    const months = Array.from({ length: 6 }, (_, i) => `<td class="n">1,2${i}0.00`).join("");
    const at = (left: number, top: number, ground: string) =>
      `position:absolute;left:${left}px;top:${top}px;width:240px;height:90px;padding:24px 16px;color:#fff;background:${ground}`;
    const sound = [
      // A sum under every column, and a name that only begins with the word.
      `<div class="scroll" style="width:300px"><table><tr><td>Tea${months}<tr><td>Rope${months}<tr><td>Total${months}</table></div>`,
      `<div class="scroll" style="width:200px"><table><tr><td class="n">TotalEnergies<td class="n">€61.20<td class="n">1.2%</table></div>`,
      `<div style="position:relative;height:120px"><div style="${at(0, 0, "linear-gradient(#246,#357)")}">Everyday account 4412</div><div style="${at(10, 8, "linear-gradient(#642,#753)")}">Savings account 9920</div></div>`,
      `<div class="card cut" style="padding:0"><div style="width:520px;padding:20px;transform:scale(0.5);transform-origin:0 0"><h2>Report</h2><p>${LONG}</p><p>${LONG}</p></div></div>`,
      `<div class="card cut" style="position:relative"><p style="margin:0">${LONG}</p><div style="position:absolute;inset:auto 0 0;height:40px;background:linear-gradient(transparent,#fff)"></div></div>`,
      `<div class="card scroll" style="font-family:monospace;white-space:nowrap"><div>2026-12-25 10:00 server request finished path=/api/orders status=200</div></div>`,
      `<div style="display:grid;grid-template-columns:repeat(12,1fr);max-width:320px"><div style="grid-column:3/5;height:24px;background:#cde;white-space:nowrap">Design of the pier</div></div>`,
      // Letters of the same height in a lower line, as in the usual font of a Linux server.
      `<style>@font-face{font-family:flat;src:local("Liberation Sans"),local("Arial");ascent-override:88%;descent-override:19%;line-gap-override:0%}</style>
       <div style="width:80px;height:24px;background:#cde;font-family:flat">Design</div>`,
      `<div style="width:300px;max-width:100%;box-sizing:border-box;height:28px;padding:3px;background:#eee"><div style="width:64px;height:22px;background:#9cf;white-space:nowrap">Storage, 12 of 64 GB</div></div>`,
      `<div style="position:relative;height:60px;width:140px"><div style="position:absolute;inset:4px 0 auto;height:28px;overflow:hidden;background:#cde">Meeting with the harbour master about the pier</div></div>`,
      `<div class="scroll"><table><tr>${wide}<tr>${wide}<tr>${wide}</table></div>`,
      order("Chair with a headrest", "$1,608.70"),
      `<div class="scroll" style="display:flex;gap:12px">${["Tea", "Rope", "Oil", "Nails", "Salt", "Wax"].map((name, i) => `<section class="card" style="flex:none"><h2>${name}</h2><p>${i + 7} items</p></section>`).join("")}</div>`,
      `<pre class="card scroll">const value = "a line of code that is a good deal longer than its box";</pre>`,
      `<div style="width:300px;max-width:100%;height:20px;background:#ddd"><div style="width:60px;height:20px;background:#cde;white-space:nowrap">Harbour master, 12 h</div></div>`,
      `<div style="position:relative;width:120px"><button>Letters</button><span style="position:absolute;left:62px;top:-9px;padding:0 5px;border-radius:9px;background:#a00;color:#fff;font-size:12px">3</span></div>`,
      `<div tabindex="0" style="height:200px;overflow:auto"><div style="position:sticky;top:0;height:24px;background:#fff">Head of the list</div>${"<p style='margin:0'>A row of the list</p>".repeat(30)}</div>`,
      `<div class="card"><p style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${LONG}</p></div>`,
      `<div class="card"><div style="height:44px;overflow:hidden"><p style="margin:0">${LONG}</p></div><button aria-expanded="false">Show all</button></div>`,
      `<p>So<span style="position:absolute;width:1px;height:1px;overflow:hidden">${"<b>".repeat(8)}cosine, for a screen reader${"</b>".repeat(8)}</span> it is.</p>`,
      `<h2 style="margin:0;line-height:1">A heading</h2><p style="margin:-3px 0 0;line-height:1.1">And the line under it</p>`,
    ];
    const seen = await look(["--url", page(`<h1>Stock</h1>${sound.join("")}`, CARDS)]);
    expect(seen.out).toContain("Nothing found in the states it was seen in.");
  });

  it("takes a place to drop files for work", async () => {
    const drop = (inside: string) =>
      page(
        `<h1>Receipts</h1><section class="area">${inside}</section>
         <ul>${["Harbour", "Station", "Old mill"].map((name) => `<li>${name}<br>Friday at ten</li>`).join("")}</ul>`,
        `ul{list-style:none;padding:0} li{padding:12px 0} .area{background:#174a43;color:#fff;height:340px;padding:20px}`,
      );
    const open = await look(["--url", drop(`<label>Drop photos here<input type="file"></label>`)]);
    expect(open.out).not.toContain("[work-starts-low]");
    const idle = await look(["--url", drop("<p>Every receipt in its place</p>")]);
    expect(idle.out).toContain("[work-starts-low]");
  });

  it("names content off its title's edge, and takes a drawing past the page for no edge", async () => {
    const under = (left: number) =>
      page(
        `<header><h1>Receipts</h1></header><main><p style="margin-left:${left}px">Ten this month</p></main>`,
        `body{margin:0} header{padding:8px 13px} p{white-space:nowrap}`,
      );
    const [near, past] = await Promise.all([45, -20].map((left) => look(["--url", under(left)])));
    expect(near!.out).toContain("[title-off-its-edge]");
    expect(past!.out).not.toContain("[title-off-its-edge]");
  });

  const row = (name: string) => `<li><b>${name}</b><br>Friday at ten</li>`;
  const css = `ul{list-style:none;padding:0} li{padding:12px 0} header{padding:0}
    .area{background:#174a43;color:#fff;height:300px;padding:20px;border-radius:12px} .area b{font-size:32px}
    .two{display:grid;grid-template-columns:1fr 2fr;gap:24px} canvas{width:600px;height:300px}`;

  it("names an area that stands over the work, and asks nothing about one beside it", async () => {
    const banner = await look([
      "--url",
      page(
        `<h1>Rounds</h1><section class="area"><b>Harbour</b><p>Friday at ten</p></section>
         <ul>${["Harbour", "Station", "Old mill"].map(row).join("")}</ul>`,
        css,
      ),
    ]);
    expect(banner.out).toMatch(
      /<section\.area> .*is 340 px high at 1280 × 800.*\[area-over-work\]/,
    );
    expect(banner.out).toMatch(/<section\.area> .*says “Harbour”.*\[said-twice\]/);
    expect(banner.out).toMatch(/A question, no fault: <section\.area>.*across the page/);
    expect(banner.out).toMatch(
      /first row, chart, field or text at 4\d\d px of 800.*\[work-starts-low\]/,
    );
    const beside = await look([
      "--url",
      page(
        `<h1>Rounds</h1><div class="two"><section class="area"><b>Harbour</b><p>Friday at ten</p><button>Done</button></section>
         <ul>${["Station", "Old mill", "Tower"].map(row).join("")}</ul></div>`,
        css,
      ),
    ]);
    expect(beside.out).not.toContain("A question, no fault");
  });

  it("names a chart that the lower edge cuts, and a form that runs on below it", async () => {
    const cut = await look([
      "--url",
      page(
        `<h1>Rounds</h1><div class="two"><form><label>Place <input></label></form>
         <div><p>Six rounds</p><canvas></canvas><canvas></canvas><canvas></canvas></div></div>`,
        css,
      ),
    ]);
    expect(cut.out).toMatch(/<canvas> .*is cut off by the lower edge at 1280 × 800.*\[chart-cut\]/);
    expect(cut.out).toMatch(/<form> .*runs on below the edge.*\[half-empty\]/);
  });

  it("names fields with their button far away", async () => {
    const far = await look([
      "--url",
      page(
        `<header><h1>Rounds</h1><button>Save</button></header><section><label>Place <input></label>
         <label>Day <input></label></section>`,
        `header{display:flex;justify-content:space-between} section{margin-top:300px}`,
      ),
    ]);
    expect(far.out).toMatch(/<section> .*has fields and no button near them.*\[send-far-away\]/);
  });

  it("names rows so high that a window holds only a few", async () => {
    const tall = await look([
      "--url",
      page(
        `<h1>Rounds</h1><ul>${["Harbour", "Station", "Old mill"].map((name) => `<li><b>${name}</b><br>Open<br>Friday<br>Ten</li>`).join("")}</ul>`,
        `ul{list-style:none;padding:0} li{padding:50px 0}`,
      ),
    ]);
    expect(tall.out).toMatch(
      /<li> .*a window of 1280 × 800 holds 4\.\d rows: 5 at least.*\[few-rows\]/,
    );
  });

  it("names a mark that says the same on each row, and words too close to an edge", async () => {
    const form = await look([
      "--url",
      page(
        `<main><form><label>Place <input></label><label>Day <input></label><button>Save</button></form>
         <span class="tile">12<br>Sat</span><ul>${["Harbour", "Station", "Old mill"].map((name) => `<li><span class="day">28<br>Dec</span><b>${name}</b></li>`).join("")}</ul></main>`,
        `form{background:#dde4ea;height:640px;width:320px} label{display:block;height:60px}
         ul{list-style:none;padding:0} li{display:flex;gap:12px;padding:8px 0} .day{width:56px;height:56px;background:#eee}
         .tile{display:block;width:40px;height:24px;background:#ddd}`,
      ),
    ]);
    expect(form.out).toMatch(/“28 Dec” .*says the same on 3 rows.*\[same-mark\]/);
    expect(form.out).toMatch(/“12 Sat” .*is too small for its words.*\[words-past-the-edge\]/);
    expect(form.out).toMatch(/<form> .*its words begin right at its edge.*\[words-on-the-edge\]/);
  });

  it("names what is stuck to the side of its card or to the app's top row", async () => {
    // A tick at the side of its card, and a page that begins right under the app's top row.
    const card = (pad: string) =>
      `<section style="margin:0 24px 24px;border:1px solid #888;border-radius:12px;padding:12px ${pad}"><label style="display:flex;gap:12px"><input type="checkbox">Harbour, Friday</label><p>Ten letters to go</p></section>`;
    const top = (gap: string) =>
      `<div data-slot="app-title-row" style="height:50px">Rounds</div><div style="padding-top:${gap}">`;
    const bare = "body{margin:0} input{margin:0}";
    const close = await look([
      "--url",
      page(`${top("0")}<h1 style="margin:0">Today</h1>${card("4px")}</div>`, bare),
    ]);
    expect(close.out).toMatch(
      /<input> .*stands right at the side of the <section>.*\[stuck-to-the-side\]/,
    );
    expect(close.out).toMatch(/<h1> .*begins right under the app's top row.*\[stuck-to-the-top\]/);
    const roomy = await look([
      "--url",
      page(`${top("20px")}<h1 style="margin:0">Today</h1>${card("16px")}</div>`, bare),
    ]);
    expect(roomy.out).not.toMatch(/stuck-to-the/);
  });

  it("names a title that is the text again, and a button under the text's last line", async () => {
    const letter =
      "The parcel came on Friday and one of the four cups in it was broken at the rim.";
    const text = `${letter} ${"I would like a new one, and I can send the old one back. ".repeat(5)}`;
    const reply = (over: string, under: string) =>
      page(
        `<main><h1>${over ? "Order 218" : "The parcel came on Friday and…"}</h1><article>${over}<p class="long">${text}</p>${under}</article></main>`,
        ".long{height:900px}",
      );
    const under = await look(["--url", reply("", "<button>Copy</button>")]);
    expect(under.out).toMatch(/<h1> .*says in large type what .*\[title-is-the-text\]/);
    expect(under.out).toMatch(/“Copy” .*under the last line.*\[under-the-text\]/);
    const over = await look(["--url", reply("<button>Copy</button>", "")]);
    expect(over.out).not.toMatch(/title-is-the-text|under-the-text/);
  });

  it("names a row without a picture, whose name begins beside the others", async () => {
    const rows = (tile: (i: number) => string) =>
      page(
        `<h1>Papers</h1><ul>${["Harbour", "Station", "Old mill", "Bridge"].map((name, i) => `<li>${tile(i)}<span>${name}</span></li>`).join("")}</ul>`,
        "ul{list-style:none;padding:0} li{display:flex;gap:12px;padding:10px 0;min-height:44px} i{width:44px;height:44px;background:#ddd}",
      );
    const crooked = await look(["--url", rows((i) => (i === 2 ? "" : "<i></i>"))]);
    expect(crooked.out).toMatch(
      /“Old mill” .*begins 56 px beside the names.*\[names-out-of-line\]/,
    );
    const straight = await look(["--url", rows(() => "<i></i>")]);
    expect(straight.out).not.toMatch(/names-out-of-line/);
  });

  it("leaves a page that opens at its work", async () => {
    const sound = await look([
      "--url",
      page(
        `<h1>Rounds</h1><p>Three to go</p><ul>${["Harbour", "Station", "Old mill"].map(row).join("")}</ul>`,
        css,
      ),
    ]);
    expect(sound.out).toMatch(
      /First view at 1280 × 800: the work begins at 1\d\d px; whole rows seen: 3 of 3\./,
    );
    expect(sound.out).not.toMatch(/area-over-work|said-twice|work-starts-low|chart-cut|half-empty/);
  });

  it("doesn't take a faint watermark for a text over another one", async () => {
    const body = `<div class="card" style="position:relative"><span style="position:absolute;top:4px;font-size:40px;opacity:0.06">DRAFT</span><p style="position:relative">Invoice for the harbour</p></div>`;
    const { out } = await look(["--url", page(`<h1>Stock</h1>${body}`, CARDS)]);
    expect(out).toContain("Looked at");
    expect(out).not.toContain("[text-over-text]");
  });

  it("runs the script it is given first, and waits for it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-test-"));
    try {
      const file = path.join(dir, "fill.js");
      await writeFile(
        file,
        `await new Promise((done) => setTimeout(done, 50));
         document.querySelector("main").insertAdjacentHTML("beforeend", '<p id="late" style="color:#ccc">Added late</p>');`,
      );
      const { out } = await look(["--url", SOUND, "--do", file]);
      expect(out).toMatch(/<p#late>.*hard to read/);
      expect(out).not.toContain("Seen only as it opens");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("goes on with the page that its script loads again", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-"));
    const server = createServer((req, res) => {
      if (req.method === "POST") filled = true;
      res.setHeader("content-type", "text/html");
      res.end(`<!doctype html><h1>Stock</h1><p>${filled ? "Twelve items" : "Nothing yet"}</p>`);
    });
    let filled = false;
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const fill = path.join(dir, "fill.js");
    for (const end of ["location.reload();", "setTimeout(() => location.reload(), 50);"]) {
      filled = false;
      await writeFile(fill, `await fetch(location.href, { method: "POST" }); ${end}`);
      const seen = await look(["--url", url, "--do", fill]);
      expect(seen.err).toBe("");
      expect(seen.out).toContain("Nothing found in the states it was seen in.");
      expect(filled).toBe(true);
    }
    server.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("takes the kit's dialog for one, and leaves the dimmed page behind it alone", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-test-"));
    try {
      const form = page(`<h1>Stock</h1><p id="behind">Behind</p>
        <div id="box" role="dialog" data-slot="dialog-content" hidden><label>Name <input></label></div>`);
      const opens = path.join(dir, "open.js");
      await writeFile(opens, `box.hidden = false; behind.style.color = "#ccc";`);
      const { out } = await look(["--url", form, "--dialog", opens]);
      expect(out).not.toContain("it is no dialog");
      expect(out).not.toContain("<p#behind>");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("names a table of the page's own beside parts of the kit, and leaves the kit's and a plain page's", async () => {
    const table = (slot = "") =>
      `<table${slot}><tr><th>Part</th><th>Count</th></tr><tr><td>Bolt</td><td>4</td></tr></table>`;
    const kits = `<div data-slot="table-container">${table(' data-slot="table"')}</div>
      <div data-slot="markdown">${table()}</div>`;
    const [own, ...others] = await Promise.all(
      [kits + table(), kits, table()].map((body) => look(["--url", page(`<h1>Stock</h1>${body}`)])),
    );
    expect(own!.out.match(/is a table of the page's own/g)).toHaveLength(1);
    expect(own!.out).toContain("[own-table]");
    for (const { out } of others) expect(out).not.toContain("own-table");
  });

  it("names what the page throws once something in it is pressed, and says whose dialog to take", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-test-"));
    try {
      const falls = page(`<h1>Stock</h1><button id="add">Add</button>
        <script>add.onclick = () => { throw new TypeError("record of null"); };</script>`);
      const opens = path.join(dir, "open.js");
      await writeFile(opens, `add.click();`);
      const { out, code } = await look(["--url", falls, "--dialog", opens]);
      expect(out).toContain("The page throws an error: TypeError: record of null");
      expect(out).toContain("make it the kit's `Dialog`");
      expect(code).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("saves its pictures in one run, and says which one it could not take", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-test-"));
    try {
      const form = page(
        `<h1>Stock</h1><button id="add" onclick="box.showModal()">Add</button>
         <dialog id="box"><label>Name <input type="text" maxlength="24"></label><button>Save</button></dialog>`,
        "button:focus-visible,input:focus-visible{outline:2px solid #06c;outline-offset:2px}",
      );
      const [opens, fails] = [path.join(dir, "open.js"), path.join(dir, "fail.js")];
      await writeFile(opens, `document.querySelector("#add").click()`);
      await writeFile(fails, `document.querySelector("#gone").click()`);
      const all = await look(["--url", form, "--dialog", opens, "--pictures", `${dir}/all`]);
      expect((await readdir(`${dir}/all`)).sort()).toEqual([
        "dark.png",
        "dialog-phone.png",
        "dialog.png",
        "phone.png",
        "wide.png",
      ]);
      expect(all.out).not.toMatch(/ No \w+\.png/);
      // The form's own fields are typed into as well.
      expect(all.out).toMatch(/\[typing\] <input>.*after 24 characters/);
      const width = async (name: string) =>
        (await readFile(path.join(dir, "all", name))).readUInt32BE(16);
      expect([await width("wide.png"), await width("phone.png")]).toEqual([1080, 390]);
      expect([await width("dialog.png"), await width("dialog-phone.png")]).toEqual([1080, 390]);
      const some = await look(["--url", form, "--dialog", fails, "--pictures", `${dir}/some`]);
      expect((await readdir(`${dir}/some`)).sort()).toEqual(["dark.png", "phone.png", "wide.png"]);
      expect(some.out).toMatch(/The dialog was not looked at: .*fail\.js opened none/);
      expect(some.out).toMatch(/ No dialog\.png: /);
      expect(some.code).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(browser === undefined)("the look at a served page", SIDE_BY_SIDE, () => {
  const serve = async (answer: (method: string, url: string, sent: string) => [number, string]) => {
    let sockets = 0;
    /** Once something was saved, "/page" comes late: later than the look waits after a script. */
    let filled = false;
    const server: Server = createServer(async (req, res) => {
      let sent = "";
      for await (const part of req) sent += part;
      const [status, body] = answer(req.method ?? "", req.url ?? "", sent);
      if (req.url === "/page" && filled) await new Promise((done) => setTimeout(done, 1500));
      filled ||= req.method === "POST";
      res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
      res.end(body);
    });
    server.on("upgrade", (_, socket) => {
      sockets++;
      socket.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}/`,
      stop: () => server.close(),
      sockets: () => sockets,
    };
  };

  it("doesn't take a page that isn't there for a sound one", async () => {
    const gone = await serve(() => [404, "<h1>Not found</h1>"]);
    const missing = await look(["--url", gone.url]);
    gone.stop();
    expect(missing.code).toBe(2);
    expect(missing.err).toContain("Not looked at: HTTP 404 for /");
    const closed = await look(["--url", gone.url]);
    expect(closed.code).toBe(2);
    expect(closed.err).toContain("ERR_CONNECTION_REFUSED");
  });

  it("says that the server refused what the script sent, in the words of the script if it has any", async () => {
    const page = await serve((method) =>
      method === "GET" ? [200, "<h1>Stock</h1><p>Nothing yet</p>"] : [400, "name is missing"],
    );
    const dir = await mkdtemp(path.join(tmpdir(), "look-"));
    const fill = path.join(dir, "fill.js");
    const send = `const answer = await fetch("/api/records", { method: "POST", body: "{}" });`;
    try {
      await writeFile(fill, `${send} location.reload();`);
      const silent = await look(["--url", page.url, "--do", fill]);
      expect(silent.out).toMatch(
        /refused what fill\.js sent.*400 for POST \/api\/records\. It went as plain text: add headers.*\[script-refused\]/,
      );
      expect(silent.code).toBe(1);
      await writeFile(fill, `${send} if (!answer.ok) throw new Error(await answer.text());`);
      const thrown = await look(["--url", page.url, "--do", fill]);
      expect(thrown.err).toContain("name is missing");
      expect(thrown.code).toBe(2);
    } finally {
      page.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("saves nothing of what it types as a trial, and sees a field without a ring", async () => {
    const writes: string[] = [];
    const page = await serve((method, url) => {
      if (method !== "GET") writes.push(url);
      return [
        200,
        `<!doctype html><h1>Stock</h1><input id="n" inputmode="decimal" style="outline:none">
         <script>n.oninput = () => fetch("/save", { method: "POST", body: n.value });</script>`,
      ];
    });
    const { out } = await look(["--url", page.url]);
    page.stop();
    expect(writes).toEqual([]);
    expect(out).toMatch(/with Tab.*<input#n>.*same with and without/);
  });

  it("waits for a page inside the app that its script loads again, and types into it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "look-"));
    const fill = path.join(dir, "fill.js");
    await writeFile(fill, `await fetch("/page", { method: "POST" }); location.reload();`);
    const app = await serve((_, url) => [
      200,
      url.startsWith("/api/")
        ? JSON.stringify({ workbenches: [{ id: "quotes", tabs: [{}] }] })
        : url.startsWith("/app/")
          ? `<!doctype html><button>Exit</button><iframe src="/page" style="border:0;width:100%;height:95vh"></iframe>`
          : `<!doctype html><style>:focus-visible{outline:2px solid #06c}</style><div id="root"><h1>Quote</h1>
           <label>To <input id="to" value="Li"></label><label>Note <textarea id="note">13% VAT</textarea></label></div>
           <script>note.oninput = () => { root.remove(); throw new TypeError("value of null"); };</script>`,
    ]);
    const { out, err } = await lookAlone(["an-agent", "quotes", "--do", fill], {
      PENGUIN_API_URL: app.url,
      PENGUIN_API_TOKEN: "made-up",
      PENGUIN_PROJECT_ID: "made-up",
    });
    app.stop();
    await rm(dir, { recursive: true, force: true });
    expect(err).toBe("");
    // The app's frame has to get the keys first. The field typed into before it may be named as well,
    // and nothing else.
    const typed = out.split("\n").filter((line) => line.includes("[typing]"));
    expect(typed).toEqual([
      expect.stringMatching(
        /\[typing\] (<input#to>( “[^”]*”)? or )?<textarea#note>( “[^”]*”)? empties the whole page.*value of null/,
      ),
    ]);
  });

  it("names a page that one typed character empties, and lets nothing typed out of its trial", async () => {
    const writes: string[] = [];
    const parts: Record<string, string> = {
      // What an Agent's page did: an event read too late.
      emptied: `<div id="root"><h1>Quote</h1><label>Note <textarea id="note">13% VAT</textarea></label></div>
        <script>note.oninput = () => { root.remove(); throw new TypeError("value of null"); };</script>`,
      // A moment later, when another field may have had its character too.
      late: `<div id="root"><h1>Quote</h1><label>One <input id="one" value="Li"></label><label>Two <input id="two" value="Li"></label></div>
        <script>one.oninput = () => setTimeout(() => { root.remove(); throw new TypeError("late one"); }, 500);</script>`,
      // Between two fields: the error is there before the second one is typed into.
      between: `<div id="root"><h1>Quote</h1><label>One <input id="one"></label><label>Two <input id="two"></label></div>
        <script>one.oninput = (e) => { if (e.inputType === "deleteContentBackward") { root.remove(); throw new TypeError("between two"); } };</script>`,
      many: `<h1>Quote</h1><div id="root"></div><script>
        for (let i = 0; i < 300; i++) root.insertAdjacentHTML("beforeend", "<label>Field " + i + " <input value='Li'></label>");</script>`,
      // A field that sends its form leads elsewhere; what was found before is kept.
      leaves: `<h1>Find</h1><form action="/found"><label>Find <input name="q" id="q"></label></form><p style="color:#ddd">Pale</p>
        <script>q.oninput = () => q.form.submit();</script>`,
      // Pages that write or open a socket only to load.
      posts: `<div id="root"></div><script>fetch("/list", { method: "POST", body: "list Li" }).then((r) => { if (r.ok)
          root.innerHTML = '<h1>Boats</h1><label>Name <input id="q" type="number"></label>'; q.oninput = () => { if (!(q.value < 0)) q.value = 5; }; });</script>`,
      onSocket: `<div id="root"></div><script>const w = new WebSocket(location.href.replace("http", "ws"));
          w.onclose = () => { root.innerHTML = '<h1>Live</h1><label>Name <input id="q"></label>'; q.oninput = () => new WebSocket(w.url); };</script>`,
      // Everything a page may save with, while it is open and when it is left.
      saves: `<h1>Quote</h1><label>To <input id="to" value="Li"></label><button id="add">Add</button>
        <dialog id="d"><h2>Line</h2><label>Amount <input id="amount"></label></dialog><script>
        const send = (how) => { const body = how + " " + to.value;
          if (how === "beacon") navigator.sendBeacon("/save", body);
          else fetch("/save", { method: "POST", body, keepalive: how === "kept" }).catch(() => {}); };
        const old = localStorage.getItem("draft"); if (old) fetch("/save", { method: "POST", body: "stored " + old });
        const socket = new WebSocket(location.href.replace("http", "ws")); 
        const worker = new Worker(URL.createObjectURL(new Blob(["onmessage = (e) => fetch(e.data[0], { method: 'POST', body: 'worker ' + e.data[1] })"])));
        to.oninput = () => { localStorage.setItem("draft", to.value); send("now"); send("kept"); send("beacon");
          worker.postMessage([new URL("/save", location.href).href, to.value]);
          setTimeout(() => send("later"), 400); };
        addEventListener("pagehide", () => { send("beacon"); send("kept"); });
        addEventListener("storage", () => send("other tab"));
        add.onclick = () => { d.showModal(); send("opened"); };</script>`,
      // The field is built anew with every character, and saved when the form opens.
      rebuilt: `<div id="root"></div><button id="add">Add</button><dialog id="d"><h2>Line</h2><label>Amount <input></label></dialog>
        <script>let title = "Li"; const draw = () => { root.innerHTML = '<h1>Quote</h1><label>To <input id="to"></label>';
          to.value = title; to.oninput = () => { title = to.value; draw(); }; }; draw();
          add.onclick = () => { d.showModal(); fetch("/save", { method: "POST", body: "opened " + title }); };</script>`,
      // Sound against its server, which answers a save with the record.
      autosave: `<div id="root"></div><script>let rec = { title: "Quote", items: [1, 2] };
        const draw = () => { if (!root.firstChild) { root.innerHTML = '<h1>Quote</h1><label>Title <input id="t"></label><p id="n"></p>'; t.value = rec.title;
          t.oninput = async () => { rec.title = t.value; const answer = await fetch("/save", { method: "POST", body: JSON.stringify(rec) });
            rec = await answer.json(); try { draw(); } catch (e) { root.remove(); throw e; } }; }
          n.textContent = rec.items.length + " rows"; }; draw();</script>`,
      digits: `<h1>Contact</h1><label>Phone, digits only <input id="p" type="tel" maxlength="11"></label>
        <script>p.oninput = () => { p.value = p.value.replace(/\\D/g, ""); };</script>`,
      spinner: `<div id="root"></div><script>let v = ""; const draw = () => {
          root.innerHTML = '<h1>Search</h1><label>City <input id="q"></label>'; q.value = v;
          q.oninput = () => { v = q.value; root.innerHTML = '<svg width="24" height="24" aria-label="Loading"></svg>'; setTimeout(draw, 700); }; }; draw();</script>`,
      search: `<input id="q" aria-label="Search"><ul id="l"><li>Tea<li>Milk</ul>
        <script>q.oninput = () => { for (const x of l.children) x.hidden = !!q.value && !x.textContent.startsWith(q.value); };</script>`,
    };
    const page = await serve((method, url, body) => {
      if (method !== "GET") writes.push(body);
      const part = parts[new URL(url, "http://x").searchParams.get("p") ?? ""];
      return [200, `<!doctype html><style>:focus-visible{outline:2px solid #06c}</style>${part}`];
    });
    const dir = await mkdtemp(path.join(tmpdir(), "look-test-"));
    const opener = path.join(dir, "open.js");
    await writeFile(opener, `document.querySelector("#add").click()`);
    const seen = await Promise.all(
      Object.keys(parts).map(async (part) => {
        const dialog = parts[part]!.includes("<dialog") ? ["--dialog", opener] : [];
        return [part, await look(["--url", `${page.url}?p=${part}`, ...dialog])] as const;
      }),
    );
    page.stop();
    await rm(dir, { recursive: true, force: true });
    const said = Object.fromEntries(seen.map(([part, { out }]) => [part, out]));
    expect(said.emptied).toMatch(
      /\[typing\] <textarea#note>.*empties the whole page.*value of null/,
    );
    // On a slow machine it falls before the second field has its turn.
    expect(said.late).toMatch(/\[typing\] <input#one>( or <input#two>)? empties.*late one/);
    expect(said.between).toMatch(/\[typing\] <input#one> or <input#two>.*between two/);
    const falls = ["emptied", "late", "between"];
    for (const part of Object.keys(parts).filter((name) => !falls.includes(name)))
      expect(`${part}: ${said[part]}`).not.toContain("[typing]");
    expect(said.leaves).toMatch(/<p> “Pale” is hard to read[^]*went to another address.*<input#q>/);
    expect(said.many).toMatch(/not every field was tried[^]*Typed into \d+ of 300 fields/);
    expect(said.many).not.toContain("Nothing found in the states");
    for (const part of ["saves", "posts", "onSocket", "leaves"])
      expect(said[part]).not.toMatch(/Typed into|Typing ended|showed nothing/);
    // The forms were opened to be looked at, with what stood there; the trial's letter went nowhere.
    expect(writes.filter((sent) => sent === "opened Li")).toHaveLength(2);
    expect(writes.filter((sent) => !sent.endsWith(" Li"))).toEqual([]);
    // Each of the two pages opens one in each load, and none after a key.
    expect(page.sockets()).toBe(5);
  });
});

describe("the look without what it needs", () => {
  it("says how to call it outside a Session", async () => {
    const env = { PENGUIN_API_URL: "", PENGUIN_API_TOKEN: "", PENGUIN_PROJECT_ID: "" };
    const { code, err } = await lookAlone(["agent", "app"], env);
    expect(code).toBe(2);
    expect(err).toContain("Usage: node look.mjs");
  });
});
