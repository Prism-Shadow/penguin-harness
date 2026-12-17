"use client"

import * as React from "react"
import { BanIcon, CheckIcon, CircleHelpIcon, XIcon } from "lucide-react"
import { useComposedRefs } from "../lib/text"
import { MotionChildren } from "../lib/motion-children"
import { cn } from "../lib/utils"

import { Badge } from "./badge"
import { useKitStrings } from "./kit-provider"

type PermissionEffect = "allow" | "ask" | "deny"

const PermissionRuleContext = React.createContext<PermissionEffect>("allow")

/**
 * The saved permission rules of an agent, one row each: the effect, the pattern it matches, where
 * it came from, and the actions to edit or remove it. Also the preview of a rule an "always"
 * approval would save, with commands it would and would not match.
 */
function PermissionRuleList({ className, ref, children, ...props }: React.ComponentProps<"ul">) {
  const listRef = React.useRef<HTMLUListElement>(null)
  useEffectColumnWidth(listRef)
  return (
    <ul
      ref={useComposedRefs(listRef, ref)}
      data-slot="permission-rule-list"
      className={cn("pk-permission-rule-list relative flex w-full min-w-0 flex-col", className)}
      {...props}
    >
      {/* A rule added or removed fades in or out while the rows around it close up (keyed rows). */}
      <MotionChildren wrap={false}>{children}</MotionChildren>
    </ul>
  )
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

/**
 * The effect column is as wide as the list's widest badge (`--permission-rule-effect-width` on the
 * list), so a short label leaves no hole before the pattern and the patterns still line up. Each
 * badge is measured at its own width, not the column's, so the measure does not feed on itself.
 */
function useEffectColumnWidth(ref: React.RefObject<HTMLUListElement | null>) {
  useIsomorphicLayoutEffect(() => {
    const list = ref.current
    if (!list || typeof ResizeObserver === "undefined") return
    const update = () => {
      const badges = list.querySelectorAll<HTMLElement>(":scope > .pk-permission-rule > .pk-permission-rule-effect-cell > .pk-permission-rule-effect")
      let widest = 0
      for (const badge of badges) {
        if (badge.getClientRects().length === 0) continue
        const saved = badge.style.maxWidth
        badge.style.maxWidth = "none"
        widest = Math.max(widest, badge.getBoundingClientRect().width)
        badge.style.maxWidth = saved
      }
      const value = widest > 0 ? `${Math.ceil(widest * 100) / 100}px` : ""
      if (list.style.getPropertyValue("--permission-rule-effect-width") !== value) {
        if (value) list.style.setProperty("--permission-rule-effect-width", value)
        else list.style.removeProperty("--permission-rule-effect-width")
      }
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(list)
    const mutation = new MutationObserver(update)
    mutation.observe(list, { childList: true, subtree: true, characterData: true })
    const fonts = typeof document === "undefined" ? undefined : document.fonts
    fonts?.addEventListener?.("loadingdone", update)
    return () => {
      resize.disconnect()
      mutation.disconnect()
      fonts?.removeEventListener?.("loadingdone", update)
    }
  }, [ref])
}

/** One rule. `effect` says what a match does: run without asking, ask, or refuse. */
function PermissionRule({
  effect = "allow",
  className,
  ...props
}: React.ComponentProps<"li"> & { effect?: PermissionEffect }) {
  return (
    <PermissionRuleContext.Provider value={effect}>
      {/* The props go first: inside a PermissionRuleList the row is its own motion item, and the
          item's generic slot must not replace this one. */}
      <li
        {...props}
        data-slot="permission-rule"
        data-effect={effect}
        className={cn("pk-permission-rule flex min-w-0 flex-wrap items-center", className)}
      />
    </PermissionRuleContext.Provider>
  )
}

const effectIcon = { allow: CheckIcon, ask: CircleHelpIcon, deny: BanIcon }
const effectVariant = { allow: "success", ask: "warning", deny: "destructive" } as const

/**
 * The rule's effect as a badge, worded and with an icon, so it does not rest on color. The badge
 * sits in a column of one width for every row, so the patterns line up down the list whatever the
 * label; props (a Tooltip trigger's included) go to the badge itself.
 */
function PermissionRuleEffect({ className, children, ...props }: React.ComponentProps<"span">) {
  const effect = React.useContext(PermissionRuleContext)
  const t = useKitStrings()
  const Icon = effectIcon[effect]
  const label = { allow: t.permissionAllow, ask: t.permissionAsk, deny: t.permissionDeny }[effect]
  return (
    <span data-slot="permission-rule-effect-cell" className="pk-permission-rule-effect-cell">
      <Badge
        data-slot="permission-rule-effect"
        variant={effectVariant[effect]}
        className={cn("pk-permission-rule-effect", className)}
        {...props}
      >
        <Icon aria-hidden="true" />
        {children ?? label}
      </Badge>
    </span>
  )
}

/**
 * A pattern's words, each one box: a line breaks only at the spaces between them, so `--force`
 * or `github.com` is never split. A word wider than the whole column breaks inside after `(`, `:`
 * or `/`, and anywhere only as the last resort. The spaces stay text, so a copy reads as typed.
 */
function patternWords(text: string) {
  return text.split(/(\s+)/).map((part, i) =>
    part === "" ? null : /^\s+$/.test(part) ? part : (
      <span key={i} data-code-word="">
        {part.split(/(?<=[(:/])/).map((piece, j) => (
          <React.Fragment key={j}>
            {j > 0 && <wbr />}
            {piece}
          </React.Fragment>
        ))}
      </span>
    )
  )
}

/** The pattern, verbatim and in mono: `Bash(npm test *)`, `WebFetch(domain:github.com)`. */
function PermissionRulePattern({ className, title, children, ...props }: React.ComponentProps<"code">) {
  return (
    <code
      data-slot="permission-rule-pattern"
      // Its own column beside the effect: a pattern too long for one line wraps inside that
      // column (at spaces, inside a word only when the word alone is wider), never under the
      // badge, so every row of a list keeps the same anatomy.
      title={title}
      className={cn("pk-permission-rule-pattern block min-w-0 wrap-break-word", className)}
      {...props}
    >
      {typeof children === "string" ? patternWords(children) : children}
    </code>
  )
}

/** Where the rule lives and when it was added: "Project · added today". Muted. */
function PermissionRuleMeta({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="permission-rule-meta"
      className={cn("pk-permission-rule-meta min-w-0", className)}
      {...props}
    />
  )
}

/** The rule's buttons, at the row's trailing edge. */
function PermissionRuleActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="permission-rule-actions"
      className={cn("pk-permission-rule-actions ms-auto flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** Sample commands under a rule, each marked as matched or not, so the reach is visible. */
function PermissionRuleExamples({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="permission-rule-examples"
      className={cn("pk-permission-rule-examples flex w-full min-w-0 flex-col", className)}
      {...props}
    />
  )
}

/** One sample. `matched` puts a check (it would match) or a cross before it, and says so. */
function PermissionRuleExample({
  matched = false,
  className,
  children,
  ...props
}: React.ComponentProps<"li"> & { matched?: boolean }) {
  const t = useKitStrings()
  const Icon = matched ? CheckIcon : XIcon
  return (
    <li
      data-slot="permission-rule-example"
      data-matched={matched || undefined}
      className={cn("pk-permission-rule-example flex min-w-0 items-start", className)}
      {...props}
    >
      <Icon aria-hidden="true" />
      {/* The label carries its own colon: full-width in Chinese. */}
      <span className="sr-only">{matched ? t.permissionMatches : t.permissionNoMatch} </span>
      <code className="min-w-0 wrap-anywhere">{children}</code>
    </li>
  )
}

export {
  PermissionRuleList,
  PermissionRule,
  PermissionRuleEffect,
  PermissionRulePattern,
  PermissionRuleMeta,
  PermissionRuleActions,
  PermissionRuleExamples,
  PermissionRuleExample,
  type PermissionEffect,
}
