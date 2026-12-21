import { ChevronRightIcon, MoreHorizontalIcon } from "lucide-react"
import * as React from "react"
import { flushSync } from "react-dom"
import { getStyleEpoch, hasNativeRO } from "../lib/env"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { textOf } from "../lib/text"
import { cn } from "../lib/utils"
import { buttonVariants } from "./button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { useKitStrings } from "./kit-provider"


function Breadcrumb({ className, ...props }: React.ComponentProps<"nav">) {
  const t = useKitStrings()
  return (
    <nav
      aria-label={t.breadcrumb}
      data-slot="breadcrumb"
      className={cn("pk-breadcrumb", className)}
      {...props}
    />
  )
}

function BreadcrumbList({ className, ...props }: React.ComponentProps<"ol">) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn(
        // One row. Each crumb's column grows to its full width while there is room; when there is
        // not, the longest crumbs give up width first and end in an ellipsis (with a title).
        "pk-breadcrumb-list grid min-w-0 auto-cols-[minmax(0,max-content)] grid-flow-col items-center justify-start",
        className
      )}
      {...props}
    />
  )
}

function BreadcrumbItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-item"
      className={cn("pk-breadcrumb-item inline-flex min-w-0 items-center", className)}
      {...props}
    />
  )
}

function BreadcrumbLink({
  className,
  render,
  ...props
}: useRender.ComponentProps<"a">) {
  return useRender({
    defaultTagName: "a",
    props: mergeProps<"a">(
      {
        className: cn("pk-breadcrumb-link min-w-0 truncate", className),
        title: textOf(props.children),
      },
      props
    ),
    render,
    state: {
      slot: "breadcrumb-link",
    },
  })
}

function BreadcrumbPage({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="breadcrumb-page"
      role="link"
      aria-disabled="true"
      aria-current="page"
      title={textOf(props.children)}
      className={cn("pk-breadcrumb-page min-w-0 truncate", className)}
      {...props}
    />
  )
}

function BreadcrumbSeparator({
  children,
  className,
  ...props
}: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn("pk-breadcrumb-separator shrink-0", className)}
      {...props}
    >
      {children ?? (
        <ChevronRightIcon className="pk-rtl-flip" />
      )}
    </li>
  )
}

function BreadcrumbEllipsis({
  className,
  ...props
}: React.ComponentProps<"span">) {
  const t = useKitStrings()
  return (
    <span
      data-slot="breadcrumb-ellipsis"
      role="presentation"
      aria-hidden="true"
      className={cn(
        "pk-breadcrumb-ellipsis flex shrink-0 items-center justify-center",
        className
      )}
      {...props}
    >
      <MoreHorizontalIcon />
      <span className="sr-only">{t.more}</span>
    </span>
  )
}

interface BreadcrumbTrailItem {
  /** The crumb's text; also its entry in the menu of folded crumbs. */
  label: React.ReactNode
  /** Where the crumb goes. The last item is the current page and never a link. */
  href?: string
  /** A router link to render instead of `<a href>`: `render={<Link to="/docs" />}`. */
  render?: React.ReactElement
}

type Fold = { start: number; count: number }

/**
 * A breadcrumb built from `items` that stays on one row by folding crumbs into a "…" menu, from
 * the width it is given rather than a fixed count. The first crumb (the root) and the last (the
 * current page) stay; the crumbs after the root fold first, then the root, and the current page
 * shortens with an ellipsis only once it stands alone. The "…" opens a menu of the folded crumbs.
 *
 * Every crumb is measured at its full width in a hidden copy of the trail, so a fold is exact for
 * any font, language or zoom; a ResizeObserver refolds on resize. Until the first measurement the
 * whole trail shows, so a path that fits never flashes a "…".
 */
function BreadcrumbTrail({
  items,
  className,
  ref,
  ...props
}: Omit<React.ComponentProps<"nav">, "children"> & { items: BreadcrumbTrailItem[] }) {
  const t = useKitStrings()
  const nav = React.useRef<HTMLElement | null>(null)
  const measure = React.useRef<HTMLOListElement | null>(null)
  const [fold, setFold] = React.useState<Fold>({ start: 1, count: 0 })
  const setRef = React.useCallback(
    (el: HTMLElement | null) => {
      nav.current = el
      if (typeof ref === "function") ref(el)
      else if (ref) ref.current = el
    },
    [ref]
  )

  React.useLayoutEffect(() => {
    const root = nav.current
    const list = measure.current
    if (!root || !list) return
    let cachedGap: number | null = null
    let cachedEpoch = -1
    const update = () => {
      const available = root.clientWidth
      if (available <= 0) return
      const width = (el: Element | null) => (el ? el.getBoundingClientRect().width : 0)
      const epoch = getStyleEpoch()
      if (cachedGap === null || cachedEpoch !== epoch) {
        cachedGap = parseFloat(getComputedStyle(list).columnGap) || 0
        cachedEpoch = epoch
      }
      const gap = cachedGap
      const sep = width(list.querySelector("[data-measure=separator]"))
      const ellipsis = width(list.querySelector("[data-measure=ellipsis]"))
      const widths = [...list.querySelectorAll("[data-measure=item]")].map(width)
      const row = (ws: number[]) =>
        ws.reduce((a, b) => a + b, 0) + Math.max(0, ws.length - 1) * (sep + 2 * gap)
      const n = widths.length
      let next: Fold = { start: 1, count: 0 }
      if (n > 2 && row(widths) > available + 0.5) {
        next = { start: 0, count: n - 1 }
        for (let count = 1; count <= n - 2; count++) {
          if (row([widths[0], ellipsis, ...widths.slice(1 + count)]) <= available + 0.5) {
            next = { start: 1, count }
            break
          }
        }
      } else if (n === 2 && row(widths) > available + 0.5) {
        next = { start: 0, count: 1 }
      }
      setFold((prev) => (prev.start === next.start && prev.count === next.count ? prev : next))
    }
    if (!hasNativeRO()) update()
    if (typeof ResizeObserver === "undefined") return
    let first = true
    // The first fold lands before the first paint, so a long trail never paints unfolded.
    const observer = new ResizeObserver(() => {
      if (first) flushSync(update)
      else update()
      first = false
    })
    observer.observe(root)
    observer.observe(list)
    return () => observer.disconnect()
  }, [items])

  const crumb = (item: BreadcrumbTrailItem, last: boolean) =>
    last ? (
      <BreadcrumbPage>{item.label}</BreadcrumbPage>
    ) : (
      <BreadcrumbLink render={item.render ?? <a href={item.href} />}>{item.label}</BreadcrumbLink>
    )
  const folded = items.slice(fold.start, fold.start + fold.count)
  const shown: (BreadcrumbTrailItem | "fold")[] = fold.count
    ? [...items.slice(0, fold.start), "fold", ...items.slice(fold.start + fold.count)]
    : items

  return (
    <Breadcrumb
      ref={setRef}
      data-folded={fold.count || undefined}
      className={cn("pk-breadcrumb-trail relative min-w-0", className)}
      {...props}
    >
      <BreadcrumbList>
        {shown.map((item, i) => (
          <React.Fragment key={item === "fold" ? "fold" : fold.count && i > fold.start ? i + fold.count - 1 : i}>
            {i > 0 ? <BreadcrumbSeparator /> : null}
            <BreadcrumbItem>
              {item === "fold" ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={t.showHiddenCrumbs}
                    className={cn(buttonVariants({ variant: "ghost", size: "icon-xs" }), "pk-breadcrumb-trail-fold")}
                  >
                    <BreadcrumbEllipsis />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuGroup>
                      {folded.map((f, j) => (
                        <DropdownMenuItem key={j} render={f.render ?? <a href={f.href} />}>
                          {f.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                crumb(item, i === shown.length - 1)
              )}
            </BreadcrumbItem>
          </React.Fragment>
        ))}
      </BreadcrumbList>
      {/* Every crumb at its full width, to fold by. Zero-sized and clipped, so it never widens the page. */}
      <div aria-hidden inert className="pk-breadcrumb-trail-measure pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden">
        <ol ref={measure} className="pk-breadcrumb-list flex w-max items-center whitespace-nowrap">
          {items.map((item, i) => (
            <li key={i} data-measure="item" className="pk-breadcrumb-item inline-flex items-center">
              <span className={i === items.length - 1 ? "pk-breadcrumb-page" : "pk-breadcrumb-link"}>{item.label}</span>
            </li>
          ))}
          <li data-measure="separator" className="pk-breadcrumb-separator">
            <ChevronRightIcon />
          </li>
          <li data-measure="ellipsis" className="pk-breadcrumb-item inline-flex items-center">
            <BreadcrumbEllipsis />
          </li>
        </ol>
      </div>
    </Breadcrumb>
  )
}

export {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
  BreadcrumbTrail,
  type BreadcrumbTrailItem,
}
