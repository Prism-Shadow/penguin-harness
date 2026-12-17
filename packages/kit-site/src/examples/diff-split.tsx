import { Diff, DiffContent, DiffHeader, DiffStat, DiffTitle } from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"

const before = `import { expect, test } from "@playwright/test"

test("uploads a file", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Attach files" }).click()
  await page.setInputFiles("input[type=file]", "e2e/notes.txt")
  await expect(page.getByText("notes.txt")).toBeVisible()
})
`

const after = `import { expect, test } from "@playwright/test"

import { files } from "./fixtures/files"

test("uploads a file", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Attach files" }).click()
  const input = page.locator("input[type=file]")
  await input.waitFor({ state: "attached" })
  await input.setInputFiles(files.notes)
  await expect(page.getByText(files.notes.name)).toBeVisible()
})
`

export function DiffSplit() {
  return (
    <Diff before={before} after={after} language="ts" className="w-full max-w-2xl">
      <DiffHeader>
        <DiffTitle>{uploadStory.spec}</DiffTitle>
        <DiffStat />
      </DiffHeader>
      <DiffContent view="split" />
    </Diff>
  )
}
