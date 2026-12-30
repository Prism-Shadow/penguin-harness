/**
 * Counts what the home page says of each of its apps: the lines the Agent wrote, the lines of the
 * drawings beside them, the names the app takes from the kit instead of writing them, and the lines
 * of the kit behind those names (kit-lines.mjs). Counted as the site is built (vite.config.ts), so a
 * number on the page is never older than the code.
 */
import fs from "node:fs"
import path from "node:path"

import { agentCode } from "../../src/home/agent-code.ts"
import { kitLines } from "./kit-lines.mjs"

const apps = path.join(import.meta.dirname, "../../src/home/apps")

const linesOf = (text) => (text ? agentCode(text).split("\n").length : 0)
const taken = (text) => (text.match(/import \{([^}]*)\} from "@prismshadow\/penguin-kit"/)?.[1] ?? "").split(",").map((name) => name.trim())

/** @param {string} app its file @param {string} [art] its drawings */
export function count(app, art = "") {
  const names = [...new Set([...taken(app), ...taken(art)])].filter((name) => name && !name.startsWith("type "))
  return { lines: linesOf(app), drawing: linesOf(art), kit: kitLines(names), names }
}

export function countAll() {
  const read = (name, file) => {
    const at = path.join(apps, name, file)
    return fs.existsSync(at) ? fs.readFileSync(at, "utf8") : undefined
  }
  const names = fs.readdirSync(apps, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
  return Object.fromEntries(names.map((name) => [name, count(read(name, "app.tsx"), read(name, "art.tsx"))]))
}
