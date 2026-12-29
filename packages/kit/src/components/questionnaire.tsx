"use client"

import { CheckIcon } from "lucide-react"
import * as React from "react"
import { Questionnaire as QuestionnairePrimitive } from "@shadcn/react/questionnaire"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { holdClip, timingOf, prefersReducedMotion } from "../lib/presence"
import type { Of } from "../lib/part"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { buttonVariants, type Button } from "./button"

/* The primitive shows and hides its parts with `hidden`. These keep a part that is being hidden on
   screen while it fades out, and fade in one that is shown. `through`: another part takes the place, so
   the exit is much shorter. `height`: the part also opens and closes on its height. */
type FadeOpts = { height?: boolean; through?: boolean; onLeft?: () => void }

// Animates `shown` turning true (in) or false (out, then `onLeft`); `null` is "not known yet".
function useToggleFade(own: React.RefObject<HTMLElement | null>, shown: boolean | null, o: FadeOpts) {
  const { height, through } = o
  const onLeft = React.useRef(o.onLeft)
  onLeft.current = o.onLeft
  const seen = React.useRef(shown)
  React.useLayoutEffect(() => {
    const el = own.current
    const was = seen.current
    seen.current = shown
    if (shown == null || was === shown) return
    if (!el || typeof el.animate !== "function") return void (!shown && onLeft.current?.())
    const reduce = prefersReducedMotion(el)
    const anims: Animation[] = []
    const h = `${el.getBoundingClientRect().height}px`
    const size = timingOf(el, shown ? "spatial-default" : "spatial-fast")
    if (height && !reduce && size.duration) {
      const restore = holdClip(el)
      const a = el.animate({ height: shown ? ["0px", h] : [h, "0px"] }, { ...size, fill: shown ? "none" : "forwards" })
      a.finished.then(restore, restore)
      anims.push(a)
    }
    let cancelled = false
    if (shown) {
      const t = timingOf(el, reduce ? "effects-fast" : "effects-default")
      if (t.duration) anims.push(el.animate({ opacity: [0, 1] }, t))
    } else {
      const t = timingOf(el, through ? "effects-through" : "effects-fast")
      if (t.duration) anims.push(el.animate({ opacity: [1, 0] }, { ...t, fill: "forwards" }))
      Promise.all(anims.map((a) => a.finished)).then(
        () => !cancelled && onLeft.current?.(),
        () => {}
      )
    }
    return () => {
      cancelled = true
      for (const a of anims) a.cancel()
    }
  }, [own, shown, height, through])
}

type FadeFrameProps = React.HTMLAttributes<HTMLElement> & FadeOpts & {
  tag: "p" | "button"
  ref?: React.Ref<HTMLElement>
  inert?: boolean
}

// A part's `render`: it stays (inert) while it fades out after the primitive hides it.
function FadeFrame({ tag: Tag, height, through, hidden, inert, ref, ...rest }: FadeFrameProps) {
  const own = React.useRef<HTMLElement>(null)
  const composed = useComposedRefs(ref, own)
  const shown = !hidden
  const [last, setLast] = React.useState(shown)
  const [keep, setKeep] = React.useState(false)
  if (last !== shown) {
    setLast(shown)
    setKeep(!shown)
  }
  useToggleFade(own, shown, { height, through, onLeft: () => setKeep(false) })
  return <Tag ref={composed as React.Ref<never>} hidden={hidden && !keep} inert={inert || (keep && !shown)} {...rest} />
}

/*
 * Which item is leaving and which is coming, so the two fade through: the root learns it from
 * the primitive's `onItemChange`, reading the item still shown and its place before the commit.
 */
type ItemSwap = { from: string | null; to: string | null; place: React.CSSProperties | null; left: (name: string) => void }
const QuestionnaireSwapContext = React.createContext<ItemSwap | null>(null)

function Questionnaire(p: React.ComponentProps<typeof QuestionnairePrimitive.Root>) {
  const { className, onItemChange, ref, ...props } = p
  const own = React.useRef<HTMLFormElement>(null)
  const [swap, setSwap] = React.useState<Omit<ItemSwap, "left">>({ from: null, to: null, place: null })
  const left = React.useCallback((name: string) => setSwap((s) => (s.from === name ? { ...s, from: null, place: null } : s)), [])
  // The root's height before the swap: it eases to the next item's height on spatial.default
  // instead of jumping (a centred form would jump by half the difference). While it eases the
  // actions keep to its bottom edge, so they glide with it.
  const before = React.useRef<number | null>(null)
  React.useLayoutEffect(() => {
    const el = own.current
    const from = before.current
    before.current = null
    if (!el || from === null || typeof el.animate !== "function") return
    if (prefersReducedMotion(el)) return
    const to = el.getBoundingClientRect().height
    const timing = timingOf(el, "spatial-default")
    if (Math.abs(from - to) < 0.5 || !timing.duration) return
    const actions = el.querySelector<HTMLElement>(":scope > [data-slot=questionnaire-actions]")
    const margin = actions?.style.marginTop ?? ""
    if (actions) actions.style.marginTop = "auto"
    const restore = holdClip(el)
    const done = () => {
      restore()
      if (actions) actions.style.marginTop = margin
    }
    el.animate({ height: [`${from}px`, `${to}px`] }, timing).finished.then(done, done)
  }, [swap])
  const change = (next: string) => {
    before.current = own.current?.getBoundingClientRect().height ?? null
    const shown = own.current?.querySelector<HTMLElement>("fieldset[data-slot=questionnaire-item]:not([hidden])")
    const from = shown?.dataset.name ?? null
    // Its place, so it fades out there out of the flow while the next item takes the flow.
    const place = shown ? { position: "absolute", top: shown.offsetTop, left: shown.offsetLeft, width: shown.offsetWidth, height: shown.offsetHeight } as const : null
    setSwap(from !== next ? { from, to: next, place } : { from: null, to: next, place: null })
    onItemChange?.(next)
  }
  return (
    <QuestionnaireSwapContext.Provider value={React.useMemo(() => ({ ...swap, left }), [swap, left])}>
      <QuestionnairePrimitive.Root
        ref={useComposedRefs(ref, own)}
        data-slot="questionnaire"
        className={cn("pk-questionnaire relative flex w-full min-w-0 flex-col", className)}
        onItemChange={change}
        {...props}
      />
    </QuestionnaireSwapContext.Provider>
  )
}

function QuestionnaireProgress(p: React.ComponentProps<typeof QuestionnairePrimitive.Progress>) {
  const { className, children, render, ...props } = p
  const t = useKitStrings()
  return (
    <QuestionnairePrimitive.Progress
      data-slot="questionnaire-progress"
      aria-label={t.questionnaireProgressLabel}
      className={cn(
        // ui-allow hand-size: room for the longest count, so the line keeps its place
        "pk-questionnaire-progress min-h-[1lh] w-fit min-w-[14ch] font-medium text-muted-foreground",
        className
      )}
      // The primitive's own text is English; this speaks the KitProvider locale.
      render={
        render ??
        ((p, state) => {
          const text = state.total
            ? t.questionnaireProgress
                .replace("{current}", String(state.current))
                .replace("{total}", String(state.total))
            : undefined
          return <div {...p} aria-valuetext={text}>{children ?? text}</div>
        })
      }
      {...props}
    />
  )
}

/** Whether the enclosing item is required, for QuestionnaireError's default text. */
const QuestionnaireItemRequiredContext = React.createContext(false)

function QuestionnaireItem(p: React.ComponentProps<typeof QuestionnairePrimitive.Item>) {
  const { className, style, ref, ...props } = p
  const swap = React.useContext(QuestionnaireSwapContext)
  const own = React.useRef<HTMLFieldSetElement>(null)
  const leaving = swap?.from === props.name
  const shown = leaving ? false : swap?.to === props.name ? true : null
  useToggleFade(own, shown, { through: true, onLeft: () => swap?.left(props.name) })
  return (
    <QuestionnaireItemRequiredContext.Provider value={!!props.required}>
      <QuestionnairePrimitive.Item
        ref={useComposedRefs(ref, own)}
        data-slot="questionnaire-item"
        data-name={props.name}
        className={cn(
          "pk-questionnaire-item min-w-0 border-0 p-0 outline-none",
          className
        )}
        style={leaving ? { ...style, ...swap.place } : style}
        {...props}
        // A leaving item stays on screen (inert) until its fade ends.
        {...(leaving ? { hidden: false, inert: true } : {})}
      />
    </QuestionnaireItemRequiredContext.Provider>
  )
}

function QuestionnaireTitle(p: React.ComponentProps<typeof QuestionnairePrimitive.Title>) {
  const { className, ...props } = p
  return (
    <QuestionnairePrimitive.Title
      data-slot="questionnaire-title"
      className={cn(
        "pk-questionnaire-title pk-font-heading text-pretty",
        className
      )}
      {...props}
    />
  )
}

function QuestionnaireDescription(p: React.ComponentProps<typeof QuestionnairePrimitive.Description>) {
  const { className, ...props } = p
  return (
    <QuestionnairePrimitive.Description
      data-slot="questionnaire-description"
      className={cn(
        "pk-questionnaire-description text-pretty text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function QuestionnaireChoices(p: React.ComponentProps<typeof QuestionnairePrimitive.Choices>) {
  const { className, ...props } = p
  return (
    <QuestionnairePrimitive.Choices
      data-slot="questionnaire-choices"
      className={cn(
        "pk-questionnaire-choices group/questionnaire-choices grid min-w-0",
        className
      )}
      {...props}
    />
  )
}

function QuestionnaireChoice(p: React.ComponentProps<typeof QuestionnairePrimitive.Choice>) {
  const { children, className, ...props } = p
  const hasDescription = hasChildElement(
    children,
    (el) => el.type === QuestionnaireChoiceDescription,
    true,
  )
  return (
    <QuestionnairePrimitive.Choice
      data-slot="questionnaire-choice"
      data-has-description={hasDescription ? "" : undefined}
      className={cn(
        "pk-questionnaire-choice group/questionnaire-choice relative flex min-h-11 items-start text-start transition-colors outline-none select-none",
        "data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <QuestionnairePrimitive.ChoiceInput
        data-slot="questionnaire-choice-input"
        className="pk-questionnaire-choice-input absolute inset-0 z-10 size-full opacity-0"
      />
      <span
        aria-hidden="true"
        data-slot="questionnaire-choice-indicator"
        className="pk-questionnaire-choice-indicator pointer-events-none relative flex shrink-0 items-center justify-center border group-data-[type=radio]/questionnaire-choice:rounded-full"
      >
        <span
          data-slot="questionnaire-choice-indicator-dot"
          className="pk-questionnaire-choice-indicator-dot rounded-full group-data-[type=checkbox]/questionnaire-choice:hidden opacity-0 transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) group-data-checked/questionnaire-choice:opacity-100"
        />
        <CheckIcon data-slot="questionnaire-choice-indicator-check" className="pk-questionnaire-choice-indicator-check group-data-[type=radio]/questionnaire-choice:hidden opacity-0 transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) group-data-checked/questionnaire-choice:opacity-100" />
      </span>
      <QuestionnairePrimitive.ChoiceLabel
        data-slot="questionnaire-choice-label"
        className="pk-questionnaire-choice-label pk-questionnaire-choice-content flex min-w-0 flex-1 flex-col leading-snug"
      >
        {children}
      </QuestionnairePrimitive.ChoiceLabel>
      <QuestionnairePrimitive.ChoiceShortcut
        data-slot="questionnaire-choice-shortcut"
        className="pk-questionnaire-choice-shortcut pk-questionnaire-shortcut pointer-events-none ms-auto hidden shrink-0 group-data-[shortcut]/questionnaire-choice:inline-flex"
      />
    </QuestionnairePrimitive.Choice>
  )
}

function QuestionnaireChoiceDescription(p: React.ComponentProps<"span">) {
  const { className, ref, ...props } = p
  const localRef = React.useRef<HTMLSpanElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="questionnaire-choice"]', "data-has-description")
  return (
    <span
      ref={composedRef}
      data-slot="questionnaire-choice-description"
      className={cn("pk-questionnaire-choice-description", className)}
      {...props}
    />
  )
}

function QuestionnaireInput(p: React.ComponentProps<typeof QuestionnairePrimitive.Input>) {
  const { className, ...props } = p
  return (
    <div
      data-slot="questionnaire-input-wrapper"
      className="pk-questionnaire-input-wrapper group/questionnaire-input relative min-w-0"
    >
      <QuestionnairePrimitive.Input
        data-slot="questionnaire-input"
        className={cn(
          "pk-questionnaire-input min-h-11 w-full min-w-0 transition-[color,box-shadow,background-color] outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0",
          "selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground",
          className
        )}
        {...props}
      />
    </div>
  )
}

function QuestionnaireError(p: React.ComponentProps<typeof QuestionnairePrimitive.Error>) {
  const { className, children, ...props } = p
  const t = useKitStrings()
  return (
    <QuestionnairePrimitive.Error
      data-slot="questionnaire-error"
      render={<FadeFrame tag="p" height />}
      className={cn("pk-questionnaire-error text-destructive", className)}
      {...props}
    >
      {children ?? <QuestionnaireErrorText required={t.questionnaireRequired} optional={t.questionnaireOptional} />}
    </QuestionnairePrimitive.Error>
  )
}

/** The default error text: the item's own `required` picks the sentence. */
function QuestionnaireErrorText({ required, optional }: { required: string; optional: string }) {
  const item = React.useContext(QuestionnaireItemRequiredContext)
  return <>{item ? required : optional}</>
}

function QuestionnaireActions(p: React.ComponentProps<"div">) {
  const { className, ...props } = p
  return (
    <div
      data-slot="questionnaire-actions"
      className={cn(
        "pk-questionnaire-actions min-h-11 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center",
        className
      )}
      {...props}
    />
  )
}

type ButtonLook = Pick<React.ComponentProps<typeof Button>, "size" | "variant">
type StepWord = "questionnairePrevious" | "skip" | "questionnaireNext" | "submit"

// One of the row's buttons, by its recipe class, its place in the row and its word.
function stepButton<P extends { className?: string; children?: React.ReactNode }>(
  Step: React.ElementType,
  recipe: `pk-${string}`,
  place: string,
  word: StepWord,
  look: ButtonLook["variant"]
): Of<P & ButtonLook> {
  return ({ children, className, size = "default", variant = look, ...props }) => {
    const t = useKitStrings()
    return (
      <Step
        data-slot={recipe.slice(3)}
        render={<FadeFrame tag="button" through />}
        data-size={size}
        data-variant={variant}
        className={cn(buttonVariants({ size, variant }), recipe, "row-start-1 max-sm:min-h-11", place, className)}
        {...props}
      >
        {children ?? t[word]}
      </Step>
    )
  }
}

const QuestionnairePrevious: Of<React.ComponentProps<typeof QuestionnairePrimitive.Previous> & ButtonLook> = stepButton(
  QuestionnairePrimitive.Previous,
  "pk-questionnaire-previous",
  "col-start-1 justify-self-start",
  "questionnairePrevious",
  "outline"
)
const QuestionnaireSkip: Of<React.ComponentProps<typeof QuestionnairePrimitive.Skip> & ButtonLook> = stepButton(
  QuestionnairePrimitive.Skip,
  "pk-questionnaire-skip",
  "col-start-2 justify-self-end",
  "skip",
  "outline"
)
const QuestionnaireNext: Of<React.ComponentProps<typeof QuestionnairePrimitive.Next> & ButtonLook> = stepButton(
  QuestionnairePrimitive.Next,
  "pk-questionnaire-next",
  "col-start-3 justify-self-end",
  "questionnaireNext",
  "default"
)
const QuestionnaireSubmit: Of<React.ComponentProps<typeof QuestionnairePrimitive.Submit> & ButtonLook> = stepButton(
  QuestionnairePrimitive.Submit,
  "pk-questionnaire-submit",
  "col-start-3 justify-self-end",
  "submit",
  "default"
)

export {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
}
