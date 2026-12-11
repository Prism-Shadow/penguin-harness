// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { beforeAll, describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorDialog,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
} from "../src/components/model-selector"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

async function description(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(node))
  const dialog = document.querySelector('[role="dialog"]')!
  const text = document.getElementById(dialog.getAttribute("aria-describedby")!)?.textContent
  act(() => root.unmount())
  host.remove()
  return text
}

describe("ModelSelectorDialog", () => {
  it("describes picking a model, not running a command", async () => {
    expect(await description(<ModelSelectorDialog open>{null}</ModelSelectorDialog>)).toBe(
      "Type to search; Enter picks the highlighted model."
    )
    expect(
      await description(
        <KitProvider locale="zh">
          <ModelSelectorDialog open>{null}</ModelSelectorDialog>
        </KitProvider>
      )
    ).toBe("输入以搜索，按 Enter 选择高亮的模型。")
  })
})

// P4-parity-b-011: the list was announced as cmdk's default "Suggestions".
async function listLabel(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(node))
  const label = document.querySelector('[role="listbox"]')?.getAttribute("aria-label")
  act(() => root.unmount())
  host.remove()
  return label
}

describe("ModelSelectorList", () => {
  function picker(listProps: React.ComponentProps<typeof ModelSelectorList> = {}) {
    return (
      <ModelSelector open>
        <ModelSelectorContent>
          <ModelSelectorInput />
          <ModelSelectorList {...listProps}>
            <ModelSelectorGroup heading="OpenAI">
              <ModelSelectorItem value="gpt">GPT</ModelSelectorItem>
            </ModelSelectorGroup>
          </ModelSelectorList>
        </ModelSelectorContent>
      </ModelSelector>
    )
  }

  it("names the list after choosing a model, in the kit's locale", async () => {
    expect(await listLabel(picker())).toBe("Choose a model")
    expect(await listLabel(<KitProvider locale="zh">{picker()}</KitProvider>)).not.toBe(
      "Suggestions"
    )
  })

  it("takes aria-label as the list's name", async () => {
    expect(await listLabel(picker({ "aria-label": "Search models" }))).toBe("Search models")
  })
})
