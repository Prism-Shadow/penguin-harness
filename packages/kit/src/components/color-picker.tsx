"use client"

import * as React from "react"
import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { useShown } from "../lib/controlled"
import { keepTouch } from "../lib/keep-touch"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/* Colour maths: hex <-> HSV, all channels 0–1 except hue (0–360). */

interface Hsv {
  h: number
  s: number
  v: number
}

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const raw = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1]
  return [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16) / 255) as [number, number, number]
}

function toHex([r, g, b]: [number, number, number]) {
  return "#" + [r, g, b].map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")
}

function hexToHsv(hex: string): Hsv | null {
  const rgb = parseHex(hex)
  if (!rgb) return null
  const [r, g, b] = rgb
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max ? d / max : 0, v: max }
}

function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return toHex([f(5), f(3), f(1)])
}

/** `#rgb` / `#rrggbb` (with or without `#`) normalised to lowercase `#rrggbb`, or null. */
function normalizeHex(hex: string) {
  const rgb = parseHex(hex)
  return rgb ? toHex(rgb) : null
}

interface ColorPickerContextValue {
  value: string
  hsv: Hsv
  setHsv: (hsv: Hsv) => void
  setValue: (hex: string) => void
  disabled: boolean
}

const ColorPickerContext = React.createContext<ColorPickerContextValue | null>(null)

function useColorPicker() {
  const ctx = React.useContext(ColorPickerContext)
  if (!ctx) throw new Error("ColorPicker parts must be used inside <ColorPicker>")
  return ctx
}

/**
 * Picks a colour as a `#rrggbb` hex string: a trigger showing the colour, and a popover with a
 * saturation and brightness area, a hue slider, a hex box and, optionally, `ColorSwatches` of
 * preset colours. It is a Popover underneath, so `open` / `onOpenChange` work as there.
 *
 * ```tsx
 * <ColorPicker defaultValue="#3b82f6">
 *   <ColorPickerTrigger />
 *   <ColorPickerContent />
 * </ColorPicker>
 * ```
 */
function ColorPicker({
  value,
  defaultValue = "#000000",
  onValueChange,
  disabled = false,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Popover>, "children"> & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  disabled?: boolean
  children?: React.ReactNode
}) {
  const [inner, setInner] = React.useState(() => normalizeHex(defaultValue) ?? "#000000")
  const current = normalizeHex(useShown(value, inner, defaultValue)) ?? inner
  // The HSV the person is moving through. Kept apart from the hex so hue survives black, white and
  // greys (where the hex alone has no hue), and resynced when the value changes from outside.
  const [hsv, setHsvState] = React.useState<Hsv>(() => hexToHsv(current) ?? { h: 0, s: 0, v: 0 })
  const lastHex = React.useRef(current)
  if (current !== lastHex.current && hsvToHex(hsv) !== current) {
    lastHex.current = current
    const next = hexToHsv(current)
    if (next) setHsvState((old) => ({ ...next, h: next.s === 0 || next.v === 0 ? old.h : next.h }))
  }
  const emit = (hex: string) => {
    lastHex.current = hex
    if (value === undefined) setInner(hex)
    onValueChange?.(hex)
  }
  const ctx: ColorPickerContextValue = {
    value: current,
    hsv,
    disabled,
    setHsv: (next) => {
      setHsvState(next)
      const hex = hsvToHex(next)
      if (hex !== current) emit(hex)
    },
    setValue: (hex) => {
      const n = normalizeHex(hex)
      if (!n) return
      const next = hexToHsv(n)
      if (next) setHsvState((old) => ({ ...next, h: next.s === 0 || next.v === 0 ? old.h : next.h }))
      if (n !== current) emit(n)
    },
  }
  return (
    <ColorPickerContext.Provider value={ctx}>
      <Popover {...props}>{children}</Popover>
    </ColorPickerContext.Provider>
  )
}

/**
 * Opens the picker. An outline control showing the colour and its hex; pass `render` for another
 * element, or children for another label. Name it with `aria-label` when nothing visible does.
 */
function ColorPickerTrigger({
  className,
  children,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<typeof PopoverTrigger>) {
  const { value, disabled } = useColorPicker()
  // The visible hex starts the name ("#3b82f6, Label colour"), so a voice user can say what they
  // see and a screen reader hears the current colour (WCAG 2.5.3).
  const name = ariaLabel && children == null ? `${value}, ${ariaLabel}` : ariaLabel
  return (
    <PopoverTrigger
      data-slot="color-picker-trigger"
      aria-label={name}
      disabled={disabled}
      className={cn(
        "pk-color-picker-trigger inline-flex min-w-0 items-center outline-none disabled:pointer-events-none disabled:opacity-50",
        className
      )}
      {...props}
    >
      <span
        data-slot="color-picker-swatch"
        aria-hidden
        className="pk-color-picker-swatch shrink-0"
        style={{ backgroundColor: value }}
      />
      {children ?? <span className="pk-color-picker-value font-mono">{value}</span>}
    </PopoverTrigger>
  )
}

/** The popover. Without children: the area, the hue slider and the hex box. */
function ColorPickerContent({
  className,
  children,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  const t = useKitStrings()
  return (
    <PopoverContent
      aria-label={ariaLabel ?? t.pickColor}
      align="start"
      className={cn("pk-color-picker-content w-60", className)}
      {...props}
    >
      {children ?? (
        <>
          <ColorPickerArea />
          <ColorPickerHue />
          <ColorPickerInput />
        </>
      )}
    </PopoverContent>
  )
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * The saturation (across) and brightness (up) area. A 2D slider: drag it, or focus the thumb and
 * use the arrow keys (Shift for steps of 10%).
 */
function ColorPickerArea({ className, ...props }: React.ComponentProps<"div">) {
  const t = useKitStrings()
  const { hsv, setHsv, disabled } = useColorPicker()
  const area = React.useRef<HTMLDivElement>(null)
  const thumb = React.useRef<HTMLDivElement>(null)
  const move = (event: React.PointerEvent) => {
    const rect = area.current?.getBoundingClientRect()
    if (!rect) return
    setHsv({
      h: hsv.h,
      s: clamp01((event.clientX - rect.left) / rect.width),
      v: clamp01(1 - (event.clientY - rect.top) / rect.height),
    })
  }
  return (
    <div
      ref={area}
      data-slot="color-picker-area"
      data-disabled={disabled || undefined}
      className={cn("pk-color-picker-area relative w-full touch-none select-none", className)}
      style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        keepTouch(event.currentTarget, event.pointerId)
        move(event)
        thumb.current?.focus({ preventScroll: true })
        event.preventDefault()
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event)
      }}
      {...props}
    >
      <div aria-hidden className="pk-color-picker-area-saturation absolute inset-0 rounded-[inherit]" />
      <div aria-hidden className="pk-color-picker-area-brightness absolute inset-0 rounded-[inherit]" />
      <div
        ref={thumb}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t.colorArea}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`}
        aria-disabled={disabled || undefined}
        data-slot="color-picker-area-thumb"
        className="pk-color-picker-area-thumb absolute -translate-x-1/2 -translate-y-1/2 outline-none"
        style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hsvToHex(hsv) }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 0.1 : 0.01
          const delta: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, step],
            ArrowDown: [0, -step],
          }
          const d = delta[event.key]
          if (!d || disabled) return
          event.preventDefault()
          setHsv({ h: hsv.h, s: clamp01(hsv.s + d[0]), v: clamp01(hsv.v + d[1]) })
        }}
      />
    </div>
  )
}

/** The hue slider (0–360), on Base UI's Slider. */
function ColorPickerHue({ className, ...props }: Omit<SliderPrimitive.Root.Props, "value" | "onValueChange">) {
  const t = useKitStrings()
  const { hsv, setHsv, disabled } = useColorPicker()
  return (
    <SliderPrimitive.Root
      data-slot="color-picker-hue"
      value={hsv.h}
      min={0}
      max={360}
      step={1}
      largeStep={15}
      disabled={disabled}
      onValueChange={(h) => setHsv({ ...hsv, h: Array.isArray(h) ? h[0] : (h as number) })}
      className={cn("pk-color-picker-hue w-full", className)}
      {...props}
    >
      <SliderPrimitive.Control
        className="pk-color-picker-hue-control relative flex w-full touch-none items-center select-none"
        onPointerDown={(event) => keepTouch(event.currentTarget, event.pointerId)}
      >
        <SliderPrimitive.Track className="pk-color-picker-hue-track relative w-full">
          <SliderPrimitive.Thumb
            aria-label={t.hue}
            getAriaValueText={(_formatted, value) => `${Math.round(value)}°`}
            className="pk-color-picker-hue-thumb block"
            style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

/**
 * The hex box. What is typed is applied once it is a valid `#rgb` or `#rrggbb`; leaving the box
 * with anything else puts the current colour back.
 */
function ColorPickerInput({ className, onBlur, onChange, ...props }: React.ComponentProps<"input">) {
  const t = useKitStrings()
  const { value, setValue, disabled } = useColorPicker()
  const [draft, setDraft] = React.useState(value)
  const [focused, setFocused] = React.useState(false)
  React.useEffect(() => {
    if (!focused) setDraft(value)
  }, [value, focused])
  return (
    <div data-slot="color-picker-input" className={cn("pk-color-picker-input flex w-full min-w-0 items-center", className)}>
      <span
        aria-hidden
        className="pk-color-picker-swatch shrink-0"
        style={{ backgroundColor: value }}
      />
      <input
        aria-label={t.hexColor}
        spellCheck={false}
        autoComplete="off"
        maxLength={7}
        disabled={disabled}
        value={focused ? draft : value}
        onFocus={() => {
          setDraft(value)
          setFocused(true)
        }}
        onChange={(event) => {
          onChange?.(event)
          const text = event.currentTarget.value
          setDraft(text)
          if (/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text.trim())) setValue(text)
        }}
        onBlur={(event) => {
          onBlur?.(event)
          setFocused(false)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur()
        }}
        className="pk-color-picker-input-control w-full min-w-0 bg-transparent font-mono outline-none"
        {...props}
      />
    </div>
  )
}

/**
 * A row of round colour swatches, one chosen: an accent picker, the presets under a ColorPicker.
 * A radio group, so it is one tab stop and the arrow keys move the choice. Inside a ColorPicker
 * it follows and sets the picker's colour; on its own it takes `value` / `onValueChange`.
 */
function ColorSwatches({
  className,
  value,
  defaultValue,
  onValueChange,
  ...props
}: Omit<RadioGroupPrimitive.Props<string>, "value" | "defaultValue" | "onValueChange"> & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
}) {
  const picker = React.useContext(ColorPickerContext)
  const [inner, setInner] = React.useState(defaultValue ?? null)
  const own = useShown(value, inner, defaultValue ?? null)
  const current = value === undefined && picker ? picker.value : own
  return (
    <RadioGroupPrimitive
      data-slot="color-swatches"
      value={current}
      onValueChange={(next) => {
        const v = String(next)
        if (value === undefined && !picker) setInner(v)
        picker?.setValue(v)
        onValueChange?.(v)
      }}
      className={cn("pk-color-swatches flex flex-wrap items-center", className)}
      {...props}
    />
  )
}

/**
 * One swatch. `value` is its colour (any CSS colour inside ColorSwatches alone, a hex inside a
 * ColorPicker); `aria-label` names it and is shown as its tooltip, since a dot has no text.
 */
function ColorSwatch({
  className,
  value,
  color,
  "aria-label": ariaLabel,
  style,
  ...props
}: RadioPrimitive.Root.Props & {
  value: string
  /** The fill, when it differs from `value` (a token name as the value, its colour here). */
  color?: string
  "aria-label"?: string
}) {
  const picker = React.useContext(ColorPickerContext)
  const item = (
    <RadioPrimitive.Root
      value={picker ? (normalizeHex(value) ?? value) : value}
      data-slot="color-swatch"
      aria-label={ariaLabel ?? value}
      className={cn("pk-color-swatch shrink-0 outline-none disabled:pointer-events-none disabled:opacity-50", className)}
      style={{ backgroundColor: color ?? value, ...style }}
      {...props}
    />
  )
  if (!ariaLabel) return item
  return (
    <Tooltip>
      <TooltipTrigger render={item} />
      <TooltipContent>{ariaLabel}</TooltipContent>
    </Tooltip>
  )
}

export {
  ColorPicker,
  ColorPickerArea,
  ColorPickerContent,
  ColorPickerHue,
  ColorPickerInput,
  ColorPickerTrigger,
  ColorSwatch,
  ColorSwatches,
  hexToHsv,
  hsvToHex,
  normalizeHex,
}
