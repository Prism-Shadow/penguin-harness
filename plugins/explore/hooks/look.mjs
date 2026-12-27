#!/usr/bin/env node
// The background agent's tool: `look <folder> <command>`, called through the launcher in its
// folder (launcher.mjs). Everything that leaves the machine, reaches the user or stays in the
// Memory goes through here, so that the rules are checked and not only asked for.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { dropHabit, habitsOf, keepHabit, memoryOff } from "./habits.mjs";
import { readJson, readText, writeJson, writeText } from "./files.mjs";
import { resultOf } from "./looks.mjs";
import { refusal } from "./private.mjs";
import { listProposals, propose } from "./propose.mjs";
import { PAGE_CHARS, asMaterial, read, search } from "./web.mjs";

const MAX_SEARCHES = 10;
const MAX_PAGES = 12;
const HEADLINE_CHARS = 120;
const NOTE_CHARS = 2000;

const [dir, command, ...rest] = process.argv.slice(2);
const look = readJson(path.join(dir, "look.json"));
const messages = readJson(path.join(dir, "messages.json"));
const said = messages.filter((m) => m.role === "user");
const today = new Date().toISOString().slice(0, 10);
const { values, positionals } = parseArgs({
  args: rest,
  allowPositionals: true,
  options: {
    from: { type: "string" },
    headline: { type: "string" },
    note: { type: "string" },
    title: { type: "string" },
    why: { type: "string" },
    files: { type: "string" },
    set: { type: "string", multiple: true },
    remove: { type: "boolean" },
  },
});
const text = positionals.join(" ").trim();
const save = () => writeJson(path.join(dir, "look.json"), look);
const known = () => new Set(look.urls ?? []);
const bare = (url) => url.replace(/#.*$/, "").replace(/\/$/, "");
const remember = (urls) => {
  look.urls = [...new Set([...known(), ...urls.map(bare)])].slice(0, 3000);
};

const COMMANDS = {
  async search() {
    if (!text) throw new Error("say what to search for");
    const why = refusal(
      text,
      look.private,
      said.map((m) => m.text),
    );
    if (why) throw new Error(`not sent: ${why}. Search for the subject in general words.`);
    look.searches = spend(look.searches, MAX_SEARCHES, "searches");
    const found = await search(text);
    remember(found.urls);
    save();
    return asMaterial("search results", found.text);
  },

  async read() {
    const url = URL.parse(text);
    if (!url) throw new Error("give one web address");
    // An address a search or a page gave may be anything. One the agent wrote itself could carry
    // something out in its path, so it has to look like the address of a page.
    if (!known().has(bare(url.href))) {
      const parts = decodeURIComponent(url.pathname).split("/");
      const why =
        url.search || url.pathname.length > 150 || parts.some((part) => part.length > 60)
          ? "it is not an address a search or a page gave"
          : refusal(parts.join(" ").slice(0, 160), look.private, []);
      if (why) throw new Error(`not fetched: ${why}`);
    }
    look.pages = spend(look.pages, MAX_PAGES, "pages");
    const page = await read(url.href);
    remember([url.href, page.url, ...page.urls]);
    save();
    const file = path.join(dir, "pages", `${look.pages}.txt`);
    writeText(file, page.text);
    const shown = page.text.slice(0, PAGE_CHARS);
    const more =
      shown.length < page.text.length
        ? `\n[cut here; all ${page.text.length} characters: ${file}]`
        : "";
    return asMaterial(page.url, `${shown}${more}`);
  },

  habits() {
    const kept = habitsOf(look.agentState).map((line, i) => `${i + 1}. ${line.slice(2)}`);
    const once = (readJson(path.join(dir, "..", "seen-once.json")) ?? []).map(
      (h) => `- ${h.text} (${h.from.join(", ")})`,
    );
    return `Kept in the Memory:\n${kept.join("\n") || "none yet"}\n\nSeen once in this conversation, not kept:\n${once.join("\n") || "none"}`;
  },

  habit() {
    if (memoryOff(look.agentState)) return "This Agent keeps no Memory: leave habits out.";
    const ids = (values.from ?? "").split(/[\s,]+/).filter(Boolean);
    const from = said.filter((m) => ids.includes(m.id));
    const became = keepHabit({
      agentState: look.agentState,
      text,
      from,
      session: look.session,
      today,
    });
    if (became === "kept") return "Kept.";
    const file = path.join(dir, "..", "seen-once.json");
    writeJson(file, [...(readJson(file) ?? []), { text, from: from.map((m) => m.id) }].slice(-20));
    return "Not kept: one message is not a habit. It is listed as seen once; name both messages when you see it again.";
  },

  "drop-habit": () => `Dropped: ${dropHabit(look.agentState, Number(text), today)}`,

  proposals: () => listProposals(),

  propose() {
    const pages = fs.existsSync(path.join(dir, "pages"))
      ? fs.readdirSync(path.join(dir, "pages")).map((f) => readText(path.join(dir, "pages", f)))
      : [];
    return propose({ name: text, dir, session: look.session, pages, ...values });
  },

  done() {
    if (resultOf(path.dirname(dir), look.n) !== null) throw new Error("this look is over already");
    const headline = (values.headline ?? "").replace(/\s+/g, " ").trim();
    const note = values.note ? (readText(path.resolve(dir, values.note)) ?? "").trim() : "";
    if (values.note && !note) throw new Error(`there is nothing in ${values.note}`);
    if (note && !headline)
      throw new Error("a note needs a --headline: the one line the user reads");
    if (headline.length > HEADLINE_CHARS) {
      throw new Error(
        `the headline has ${headline.length} characters, ${HEADLINE_CHARS} are the most`,
      );
    }
    if (note.length > NOTE_CHARS) {
      throw new Error(
        `the note has ${note.length} characters, ${NOTE_CHARS} are the most: keep what helps`,
      );
    }
    const cited = [...note.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)].map((m) =>
      bare(m[0].replace(/[.,;:]+$/, "")),
    );
    const unseen = cited.filter((url) => !known().has(url));
    if (unseen.length > 0) throw new Error(`you have not seen ${unseen[0]}: cite pages you read`);
    if (note && cited.length === 0)
      throw new Error("the note names no source: give the address behind each finding");
    writeJson(path.join(dir, "result.json"), {
      at: new Date().toISOString(),
      headline,
      ...(note ? { note } : {}),
    });
    return "Done. Stop here.";
  },
};

function spend(used = 0, most, what) {
  if (used >= most) throw new Error(`you have used your ${most} ${what} for this look`);
  return used + 1;
}

try {
  if (!Object.hasOwn(COMMANDS, command ?? "")) {
    throw new Error(`unknown command; there are ${Object.keys(COMMANDS).join(", ")}`);
  }
  process.stdout.write(`${await COMMANDS[command]()}\n`);
} catch (err) {
  const readOnly = ["EROFS", "EACCES", "EPERM"].includes(err.code);
  process.stderr.write(
    `${readOnly ? "The Agent State is read-only in this conversation: leave habits out." : err.message}\n`,
  );
  process.exitCode = 1;
}
