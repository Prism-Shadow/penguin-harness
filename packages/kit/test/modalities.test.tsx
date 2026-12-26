// @vitest-environment jsdom
/**
 * The coloured tiles of what a model reads and makes (modalities.tsx), and the heading of a part of a
 * table they stand in (table.tsx).
 *
 * - The tiles stand in one order whatever order they are given in, and a screen reader hears their names.
 * - `named` tiles stand beside their names in words, so they are silent.
 * - A part's heading names its column in the head row, and its rows where it spans the table.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { KitProvider, Modalities, Table, TableBody, TableGroupHead, TableHeader, TableRow } from "../src"

const draw = (node: React.ReactNode, locale: "en" | "zh" = "en") => {
  const host = document.createElement("div")
  host.innerHTML = renderToStaticMarkup(<KitProvider locale={locale}>{node}</KitProvider>)
  return host
}
const kinds = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>("[data-modality]")].map((tile) => tile.dataset.modality)

it("has one order of tiles, and says their names", () => {
  const host = draw(<Modalities kinds={["audio", "text", "image"]} />)
  expect(kinds(host)).toEqual(["text", "image", "audio"])
  expect(host.textContent).toBe("Text, Images, Audio")
  expect(draw(<Modalities kinds={["audio", "image"]} />, "zh").textContent).toBe("图片、音频")
  expect(draw(<Modalities kinds={["embedding"]} />, "zh").textContent).toBe("嵌入")
})

it("is silent beside its names, and draws nothing for none", () => {
  const host = draw(<Modalities named kinds={["image"]} />)
  expect(kinds(host)).toEqual(["image"])
  expect(host.textContent).toBe("")
  expect(draw(<Modalities kinds={[]} />).childElementCount).toBe(0)
})

it("heads its column in the head row, and the rows under it over a later part", () => {
  const host = draw(
    <Table size="lg">
      <TableHeader>
        <TableRow>
          <TableGroupHead>Chat</TableGroupHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableGroupHead colSpan={3}>Images</TableGroupHead>
        </TableRow>
      </TableBody>
    </Table>,
  )
  expect(host.querySelector("table")!.dataset.size).toBe("lg")
  expect([...host.querySelectorAll("th")].map((th) => th.scope)).toEqual(["col", "rowgroup"])
})
