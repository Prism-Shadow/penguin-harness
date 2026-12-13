/**
 * The scroll box around a table in a reply, made reachable from the keyboard: while the table is
 * wider than the box, the box is a tab stop (so the arrow keys scroll it, WCAG 2.1.1), named as
 * a region, with the kit's inset ring for a scroll container. A box that fits stays out of the
 * tab order, as the kit Table's container does (packages/kit lib/scroll.ts).
 *
 * p4: kit gap — replies still render through the UI package's Markdown (message-item.tsx), which
 * draws the box (`div.md-table`, markdown-table.ts). This reaches it through the UI package's
 * element overrides until replies move to the kit Markdown, whose Table carries the rule itself.
 */
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
// The provider is configuration, not drawing: it hands element overrides to the reply's Markdown.
import { MdExtensionsProvider, type MdExtensions } from "@prismshadow/penguin-ui";
import { cn } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

function isTableBox(className: unknown): boolean {
  return typeof className === "string" && className.split(/\s+/).includes("md-table");
}

function TableBox({ className, children, ...props }: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const update = () => {
      if (el.scrollWidth > el.clientWidth + 1) el.tabIndex = 0;
      else el.removeAttribute("tabindex");
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    for (const child of Array.from(el.children)) resize.observe(child);
    return () => resize.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      role="region"
      aria-label={S.chat.replyTable}
      className={cn(
        className,
        "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** Every `div` the reply's Markdown renders: the table box gets the rule, the rest pass through. */
function ReplyDiv({
  node: _node,
  className,
  ...props
}: ComponentProps<"div"> & { node?: unknown }) {
  return isTableBox(className) ? (
    <TableBox className={className} {...props} />
  ) : (
    <div className={className} {...props} />
  );
}

/** One value for the whole app: react-markdown takes a component as an element type. */
const EXTENSIONS: MdExtensions = { plugins: [], components: { div: ReplyDiv } };

/** Hands the table rule to every reply below it. */
export function ReplyTableRule({ children }: { children?: ReactNode }) {
  return <MdExtensionsProvider extensions={EXTENSIONS}>{children}</MdExtensionsProvider>;
}
