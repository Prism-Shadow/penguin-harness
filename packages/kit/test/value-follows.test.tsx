// @vitest-environment jsdom
// Given a form that starts empty and hands its parts `value={draft.x ?? undefined}`, when the person
// changes the part, the form then holds another record and is cleared, each part shows what the form
// holds. Given a wrapper that hands on a `value` nobody gave, the part keeps the person's change.
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, expect, it } from "vitest"
import { Calendar } from "../src/components/calendar"
import { Checkbox } from "../src/components/checkbox"
import { ColorSwatch, ColorSwatches } from "../src/components/color-picker"
import { Combobox, ComboboxInput } from "../src/components/combobox"
import { DatePicker } from "../src/components/date-picker"
import { Dock, DockTab, DockTabList } from "../src/components/dock"
import { EditableText } from "../src/components/editable-text"
import { HotkeyInput } from "../src/components/hotkey-input"
import { Input } from "../src/components/input"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "../src/components/input-otp"
import { ModelSelector, ModelSelectorContent, ModelSelectorItem } from "../src/components/model-selector"
import { NativeSelect, NativeSelectOption } from "../src/components/native-select"
import { NumberInput } from "../src/components/number-input"
import { PasswordInput } from "../src/components/password-input"
import { PictureChoice, PictureChoiceLabel, PictureChoiceMedia, PictureChoices } from "../src/components/picture-choice"
import { RadioGroup, RadioGroupItem } from "../src/components/radio-group"
import { Rating } from "../src/components/rating"
import { SearchInput } from "../src/components/search-input"
import { Segmented, SegmentedItem } from "../src/components/segmented"
import { Select, SelectTrigger, SelectValue } from "../src/components/select"
import { Slider } from "../src/components/slider"
import { Switch } from "../src/components/switch"
import { Tabs, TabsList, TabsTrigger } from "../src/components/tabs"
import { TagInput } from "../src/components/tag-input"
import { Textarea } from "../src/components/textarea"
import { TimeWheels } from "../src/components/time-wheels"
import { Toggle } from "../src/components/toggle"
import { ToggleGroup, ToggleGroupItem } from "../src/components/toggle-group"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.scrollTo ??= () => {}
  Element.prototype.getAnimations ??= () => []
  document.elementFromPoint ??= () => null
  globalThis.PointerEvent ??= MouseEvent as unknown as typeof PointerEvent
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

type Give = (value: any) => void
interface Part {
  draw: (value: any, change: Give) => React.ReactNode
  read: (el: HTMLElement) => unknown
  /** The person's own change, to `mine`. */
  use?: (el: HTMLElement) => void
  mine?: unknown
  /** Two values the form gives, as `read` shows them, and what `read` shows for none. */
  a: readonly [value: unknown, shown: unknown]
  b: readonly [value: unknown, shown: unknown]
  none: unknown
}

const one = <T extends HTMLElement = HTMLInputElement>(el: HTMLElement, find: string) => {
  const found = el.querySelector<T>(find)
  if (!found) throw new Error(`no ${find}`)
  return found
}
const box = (el: HTMLElement) => one<HTMLInputElement>(el, "input:not([type=hidden]), textarea").value
/** Types as a person does: React hears it only through the element's own setter. */
const type = (text: string) => (el: HTMLElement) => {
  const field = one(el, "input:not([type=hidden]), textarea, select")
  const of = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
  field.focus()
  Object.getOwnPropertyDescriptor((of as typeof HTMLInputElement).prototype, "value")!.set!.call(field, text)
  field.dispatchEvent(new Event("input", { bubbles: true }))
  field.dispatchEvent(new Event("change", { bubbles: true }))
  field.blur()
}
const press = (find: string) => (el: HTMLElement) => one<HTMLElement>(el, find).click()
const checkedOne = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>("[data-checked],[data-pressed],[aria-selected=true]")].map((x) => x.getAttribute("aria-label")).filter(Boolean).join()
const event = (change: Give) => (e: { currentTarget: { value: string } }) => change(e.currentTarget.value)
const text = { a: ["one", "one"], b: ["two", "two"], none: "", read: box, use: type("mine"), mine: "mine" } as const
const items = ["x", "y", "z"]
const picks = { a: ["x", "x"], b: ["y", "y"], none: "", read: checkedOne, use: press("[aria-label=z]"), mine: "z" } as const
const onOff = (change: string) =>
  ({ a: [true, true], b: [false, false], none: false, mine: true, read: (el: HTMLElement) => !!el.querySelector(change), use: press("[role=switch],[role=checkbox],button") }) as const

const PARTS: Record<string, Part> = {
  Input: { ...text, draw: (v, set) => <Input value={v} onChange={event(set)} /> },
  PasswordInput: { ...text, draw: (v, set) => <PasswordInput value={v} onChange={event(set)} /> },
  Textarea: { ...text, draw: (v, set) => <Textarea value={v} onChange={event(set)} /> },
  SearchInput: { ...text, draw: (v, set) => <SearchInput value={v} onValueChange={set} /> },
  NativeSelect: {
    ...picks,
    read: (el) => one(el, "select").value,
    use: type("z"),
    draw: (v, set) => (
      <NativeSelect value={v} onChange={event(set)}>
        <NativeSelectOption value="">None</NativeSelectOption>
        {items.map((x) => <NativeSelectOption key={x} value={x}>{x}</NativeSelectOption>)}
      </NativeSelect>
    ),
  },
  NumberInput: { a: [68.5, "68.5"], b: [1280, "1,280"], none: "", mine: "10", read: box, use: type("10"), draw: (v, set) => <NumberInput value={v} onValueChange={set} /> },
  EditableText: {
    a: ["one", "one"], b: ["two", "two"], none: "",
    read: (el) => el.querySelector("[data-slot=editable-text]")?.textContent?.match(/one|two/)?.[0] ?? "",
    draw: (v, set) => <EditableText aria-label="Name" allowEmpty placeholder="Name" value={v} onValueChange={set} />,
  },
  TagInput: {
    a: [["one"], "one"], b: [["two"], "two"], none: "", mine: "mine",
    // By what it posts: a tag taken back is still drawn while it fades out.
    read: (el) => [...el.querySelectorAll<HTMLInputElement>("input[type=hidden]")].map((x) => x.value).join(),
    use: (el) => {
      type("mine")(el)
      one(el, "[data-slot=tag-input-input]").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    },
    draw: (v, set) => <TagInput name="tags" aria-label="Tags" value={v} onValueChange={set} />,
  },
  InputOTP: {
    a: ["12", "12"], b: ["34", "34"], none: "", mine: "56", read: box, use: type("56"),
    draw: (v, set) => <InputOTP maxLength={2} value={v} onChange={set}><InputOTPGroup><InputOTPSlot index={0} /><InputOTPSlot index={1} /></InputOTPGroup></InputOTP>,
  },
  HotkeyInput: {
    a: ["Control+K", "K"], b: ["Control+J", "J"], none: "", read: (el) => el.textContent?.match(/[KJ]$|[KJ](?=\W|$)/)?.[0] ?? "",
    draw: (v, set) => <HotkeyInput aria-label="Key" value={v} onValueChange={set} />,
  },
  Select: {
    a: ["x", "x"], b: ["y", "y"], none: "", read: (el) => one<HTMLElement>(el, "[data-slot=select-value]").textContent,
    draw: (v, set) => <Select value={v} onValueChange={set}><SelectTrigger><SelectValue /></SelectTrigger></Select>,
  },
  "Select, several": {
    a: [["x"], "x"], b: [["y", "z"], "y, z"], none: "", read: (el) => one<HTMLElement>(el, "[data-slot=select-value]").textContent,
    draw: (v, set) => <Select multiple value={v} onValueChange={set}><SelectTrigger><SelectValue /></SelectTrigger></Select>,
  },
  Combobox: {
    a: ["x", "x"], b: ["y", "y"], none: "", read: box,
    draw: (v, set) => <Combobox items={items} value={v} onValueChange={set}><ComboboxInput /></Combobox>,
  },
  RadioGroup: { ...picks, draw: (v, set) => <RadioGroup value={v} onValueChange={set}>{items.map((x) => <RadioGroupItem key={x} value={x} aria-label={x} />)}</RadioGroup> },
  Segmented: { ...picks, draw: (v, set) => <Segmented value={v} onValueChange={set}>{items.map((x) => <SegmentedItem key={x} value={x} aria-label={x}>{x}</SegmentedItem>)}</Segmented> },
  PictureChoices: {
    ...picks,
    read: (el) => items.filter((_, i) => el.querySelectorAll("[role=radio]")[i]?.getAttribute("aria-checked") === "true").join(),
    use: (el) => el.querySelectorAll<HTMLElement>("[role=radio]")[2]!.click(),
    draw: (v, set) => <PictureChoices value={v} onValueChange={set}>{items.map((x) => <PictureChoice key={x} value={x}><PictureChoiceMedia /><PictureChoiceLabel>{x}</PictureChoiceLabel></PictureChoice>)}</PictureChoices>,
  },
  ToggleGroup: { ...picks, a: [["x"], "x"], b: [["y"], "y"], draw: (v, set) => <ToggleGroup value={v} onValueChange={set}>{items.map((x) => <ToggleGroupItem key={x} value={x} aria-label={x} />)}</ToggleGroup> },
  Toggle: { ...onOff("[data-pressed]"), draw: (v, set) => <Toggle pressed={v} onPressedChange={set} aria-label="Bold" /> },
  Switch: { ...onOff("[role=switch][data-checked]"), draw: (v, set) => <Switch checked={v} onCheckedChange={set} aria-label="On" /> },
  Checkbox: { ...onOff("[role=checkbox][data-checked]"), draw: (v, set) => <Checkbox checked={v} onCheckedChange={set} aria-label="On" /> },
  Slider: { a: [30, "30"], b: [70, "70"], none: "0", mine: "55", read: (el) => one(el, "input[type=range]").value, use: type("55"), draw: (v, set) => <Slider aria-label="Room" value={v} onValueChange={set} /> },
  Rating: { a: [2, "2"], b: [4, "4"], none: "0", mine: "3", read: (el) => String([...el.querySelectorAll("[role=radio]")].findIndex((x) => x.getAttribute("aria-checked") === "true") + 1), use: (el) => el.querySelectorAll<HTMLElement>("[role=radio]")[2]!.click(), draw: (v, set) => <Rating value={v} onValueChange={set} /> },
  ColorSwatches: { ...picks, draw: (v, set) => <ColorSwatches aria-label="Colour" value={v} onValueChange={set}>{items.map((x) => <ColorSwatch key={x} value={x} aria-label={x} />)}</ColorSwatches> },
  DatePicker: {
    a: ["2026-03-01", "March 1"], b: ["2026-07-09", "July 9"], none: undefined, read: (el) => el.textContent?.match(/(March|July|Mar|Jul) \d+/)?.[0].replace(/^(Mar|Jul) /, (m) => (m[0] === "M" ? "March " : "July ")),
    draw: (v, set) => <DatePicker aria-label="Day" value={v} onValueChange={set} />,
  },
  TimeWheels: {
    a: ["09:30", "9:30"], b: ["11:05", "11:5"], none: "0:0", read: (el) => [...el.querySelectorAll("[role=spinbutton]")].slice(0, 2).map((x) => x.getAttribute("aria-valuenow")).join(":"),
    draw: (v, set) => <TimeWheels hourCycle="h23" value={v} onValueChange={set} />,
  },
  Calendar: {
    a: [new Date(2026, 2, 1), "1"], b: [new Date(2026, 2, 9), "9"], none: undefined, mine: "20",
    read: (el) => el.querySelector("[aria-selected=true]")?.textContent ?? undefined,
    use: (el) => [...el.querySelectorAll("button")].find((x) => x.textContent === "20")!.click(),
    draw: (v, set) => <Calendar mode="single" defaultMonth={new Date(2026, 2, 1)} selected={v} onSelect={set} />,
  },
  Tabs: { ...picks, draw: (v, set) => <Tabs value={v} onValueChange={set}><TabsList>{items.map((x) => <TabsTrigger key={x} value={x} aria-label={x}>{x}</TabsTrigger>)}</TabsList></Tabs> },
  Dock: { ...picks, draw: (v, set) => <Dock value={v} onValueChange={set}><DockTabList>{items.map((x) => <DockTab key={x} value={x} aria-label={x}>{x}</DockTab>)}</DockTabList></Dock> },
}

function mount(part: Part, hears: boolean) {
  let give!: Give
  let change!: () => void
  function Form() {
    const [value, set] = React.useState<unknown>(undefined)
    const [, again] = React.useReducer((n: number) => n + 1, 0)
    give = set
    change = again
    // As a model writes it: null, the kit's word for none, becomes undefined.
    return part.draw(value, (next) => hears && set(next ?? undefined))
  }
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Form />))
  return { el: host, give: (value: unknown) => act(() => give(value)), again: () => act(() => change()) }
}
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)))

it.each(Object.entries(PARTS))("%s shows what the form holds, also when that starts and ends undefined", async (name, part) => {
  const { el, give } = mount(part, true)
  await settle()
  const start = part.read(el)
  if (part.use) {
    act(() => part.use!(el))
    await settle()
    expect(part.read(el), "after the person's change").toEqual(part.mine)
  }
  give(part.a[0])
  await settle()
  expect(part.read(el), "another record").toEqual(part.a[1])
  give(undefined)
  await settle()
  expect(part.read(el), "cleared").toEqual(name === "Tabs" || name === "Dock" ? start : part.none)
  give(part.b[0])
  await settle()
  expect(part.read(el), "the next record").toEqual(part.b[1])
})

// Not the Calendar: with `onSelect` its library always waits for the caller.
it.each(Object.entries(PARTS).filter(([name, part]) => part.use && name !== "Calendar"))("%s keeps the person's change when nobody ever gives a value", async (_, part) => {
  const { el, again } = mount(part, false)
  await settle()
  act(() => part.use!(el))
  await settle()
  again()
  expect(part.read(el)).toEqual(part.mine)
})

it("a default stands until a value is given, also beside `value={undefined}`", async () => {
  const { el, give } = mount({ ...PARTS.NumberInput!, draw: (v, set) => <NumberInput value={v} defaultValue={5} onValueChange={set} /> }, true)
  await settle()
  expect(box(el)).toBe("5")
  give(68.5)
  expect(box(el)).toBe("68.5")
})

it.each(["TagInput", "InputOTP", "TimeWheels"])("%s takes null for none, as the guide says", async (name) => {
  const part = PARTS[name]!
  const { el, give } = mount(part, true)
  for (const [value, shown] of [[null, part.none], part.a, [null, part.none]] as const) {
    give(value)
    await settle()
    expect(part.read(el)).toEqual(shown)
  }
})

it("ModelSelector keeps the person's choice while its value is null", async () => {
  mount(
    {
      ...PARTS.Input!,
      draw: () => (
        <ModelSelector open value={null as unknown as string}>
          <ModelSelectorContent>
            <ModelSelectorItem value="x">x</ModelSelectorItem>
            <ModelSelectorItem value="y">y</ModelSelectorItem>
          </ModelSelectorContent>
        </ModelSelector>
      ),
    },
    false
  )
  await settle()
  const rows = () => [...document.querySelectorAll<HTMLElement>("[cmdk-item]")]
  act(() => rows()[1]!.click())
  await settle()
  expect(rows().filter((x) => x.dataset.checked === "true").map((x) => x.textContent)).toEqual(["y"])
})
