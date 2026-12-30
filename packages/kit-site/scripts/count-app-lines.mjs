#!/usr/bin/env node
/**
 * Counts what the home page says of each of its apps: the lines the Agent wrote, the lines of the
 * drawings beside them, and the names the app takes from the kit instead of writing them.
 *
 *   node scripts/count-app-lines.mjs           writes src/home/app-lines.json
 *   node scripts/count-app-lines.mjs --check   fails when that file is out of date
 */
import fs from "node:fs"
import path from "node:path"

import { agentCode } from "../src/home/agent-code.ts"

const home = path.join(import.meta.dirname, "../src/home")
const out = path.join(home, "app-lines.json")

const linesOf = (text) => (text ? agentCode(text).split("\n").length : 0)
const taken = (text) => (text.match(/import \{([^}]*)\} from "@prismshadow\/penguin-kit"/)?.[1] ?? "").split(",").map((name) => name.trim())

/** @param {string} app its file @param {string} [art] its drawings */
export const count = (app, art = "") => ({
  lines: linesOf(app),
  drawing: linesOf(art),
  names: [...new Set([...taken(app), ...taken(art)])].filter((name) => name && !name.startsWith("type ")),
})

export function countAll() {
  const read = (name, file) => {
    const at = path.join(home, "apps", name, file)
    return fs.existsSync(at) ? fs.readFileSync(at, "utf8") : undefined
  }
  const names = fs.readdirSync(path.join(home, "apps"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
  return Object.fromEntries(names.map((name) => [name, count(read(name, "app.tsx"), read(name, "art.tsx"))]))
}

if (process.argv[1] === import.meta.filename) {
  const json = `${JSON.stringify(countAll(), null, 2)}\n`
  if (!process.argv.includes("--check")) fs.writeFileSync(out, json)
  else if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== json) {
    console.error("src/home/app-lines.json is out of date: node packages/kit-site/scripts/count-app-lines.mjs")
    process.exit(1)
  }
}
