"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

type Katex = (typeof import("katex"))["default"]

let loading: Promise<Katex> | undefined

/** KaTeX and its style sheet, imported on first use; a failed import is retried next time. */
function loadKatex() {
  loading ??= Promise.all([
    import("katex"),
    // A style sheet: the bundler adds it to the page. Typed in css.d.ts.
    import("katex/dist/katex.min.css"),
  ]).then(
    ([mod]) => mod.default,
    (error: unknown) => {
      loading = undefined
      throw error
    }
  )
  return loading
}

/** The text of `children` when it is a string (or strings), else "". */
function sourceOf(children: React.ReactNode) {
  if (typeof children === "string") return children
  if (typeof children === "number") return String(children)
  if (Array.isArray(children)) return children.filter((c) => typeof c === "string").join("")
  return ""
}

type Rendered = { source: string; variant: string; html: string } | { source: string; variant: string; error: string }

const mathFormulaVariants = cva("pk-math-formula", {
  variants: {
    variant: {
      inline: "pk-math-formula-variant-inline",
      block: "pk-math-formula-variant-block block min-w-0 scroll-fade-x scrollbar-thin overflow-x-auto overflow-y-hidden",
    },
  },
  defaultVariants: {
    variant: "inline",
  },
})

/**
 * A TeX formula typeset with KaTeX. KaTeX and its style sheet load the first time a formula
 * mounts, so a page without math never downloads them. Until then, and when the source does not
 * parse, the TeX source shows in its place.
 */
function MathFormula({
  className,
  variant = "inline",
  children,
  ref,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> &
  VariantProps<typeof mathFormulaVariants> & {
    /** The TeX source, e.g. `\frac{1}{n}\sum_{i=1}^{n} x_i`. */
    children?: React.ReactNode
  }) {
  const source = sourceOf(children).trim()
  const mode = variant ?? "inline"
  const [rendered, setRendered] = React.useState<Rendered>()

  React.useEffect(() => {
    let alive = true
    loadKatex()
      .then((katex) => {
        if (!alive) return
        try {
          const html = katex.renderToString(source, {
            displayMode: mode === "block",
            throwOnError: true,
            strict: "ignore",
            trust: false,
            maxSize: 5,
            output: "htmlAndMathml",
          })
          setRendered({ source, variant: mode, html })
        } catch (error) {
          setRendered({
            source,
            variant: mode,
            // ui-allow raw-error: KaTeX says where in the formula it stopped, for whoever wrote it
            error: error instanceof Error ? error.message : String(error),
          })
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [source, mode])

  const current = rendered?.source === source && rendered.variant === mode ? rendered : undefined
  const html = React.useMemo(
    () => (current && "html" in current ? { __html: current.html } : undefined),
    [current]
  )
  const Tag = mode === "block" ? "div" : "span"
  // A block formula wider than its column scrolls; while it does it is a tab stop (WCAG 2.1.1).
  const scrollRef = useScrollFocusable<HTMLElement>(mode === "block" ? props.tabIndex : -1)
  const composedRef = useComposedRefs<HTMLElement>(mode === "block" ? scrollRef : undefined, ref as React.Ref<HTMLElement>)

  if (html) {
    return (
      <Tag
        ref={composedRef}
        data-slot="math-formula"
        data-variant={mode}
        className={cn(mathFormulaVariants({ variant: mode }), className)}
        dangerouslySetInnerHTML={html}
        {...(props as React.HTMLAttributes<HTMLElement>)}
      />
    )
  }

  const error = current && "error" in current ? current.error : undefined

  return (
    <Tag
      ref={composedRef}
      data-slot="math-formula"
      data-variant={mode}
      data-pending={current ? undefined : ""}
      data-invalid={error ? "" : undefined}
      title={error}
      className={cn(mathFormulaVariants({ variant: mode }), className)}
      {...(props as React.HTMLAttributes<HTMLElement>)}
    >
      <code data-slot="math-formula-source" className="pk-math-formula-source font-mono">
        {source}
      </code>
    </Tag>
  )
}

export { MathFormula, mathFormulaVariants }
