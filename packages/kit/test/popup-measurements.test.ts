import { readdirSync, readFileSync } from "node:fs"
import { expect, test } from "vitest"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const css = read("../src/styles/style-penguin.css")

const MEASUREMENTS = ["--available-width", "--available-height", "--anchor-width", "--anchor-height", "--transform-origin"]

/** Left out on purpose: the combobox's list reads the height, the others hold a line or two of text. */
const EXCEPT = ["pk-combobox-content", "pk-tooltip-content"]

function stop() {
  const rule = [...css.matchAll(/:is\(([^)]*)\) > \* \{([^}]*)\}/g)].find((m) => m[2]!.includes("--anchor-height: initial"))
  return { popups: rule?.[1]?.split(",").map((name) => name.trim().slice(1)) ?? [], body: rule?.[2] ?? "" }
}

test("every anchored popup keeps the positioner's measurements from its content", () => {
  const { popups, body } = stop()
  for (const name of MEASUREMENTS) expect(body).toContain(`${name}: initial;`)
  const folder = new URL("../src/components/", import.meta.url)
  const readers = readdirSync(folder)
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) => [...read(`../src/components/${file}`).matchAll(/"(pk-[\w-]+-content) [^"]*origin-\(--transform-origin\)/g)].map((m) => m[1]!))
  expect(readers.length).toBeGreaterThan(6)
  expect(readers.filter((name) => !popups.includes(name) && !EXCEPT.includes(name))).toEqual([])
})

test("the combobox's list still gets the available height", () => {
  expect(css).toMatch(/pk-combobox-list[^}]*var\(--available-height\)/)
  expect(stop().popups).not.toContain("pk-combobox-content")
})
