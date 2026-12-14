import type { ReactNode } from "react";
import { MarkdownProvider, Table, type MarkdownOptions } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

function tableLabel(el: HTMLElement): string {
  const clean = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() ?? "";
  const caption = clean(el.querySelector("caption")?.textContent);
  if (caption.length > 0) return caption;
  const columnHeaders = el.querySelectorAll('thead th, th[scope="col"]');
  const headerNodes =
    columnHeaders.length > 0 ? columnHeaders : el.querySelectorAll("tr:first-child th");
  const headers = Array.from(headerNodes, (node) => clean(node.textContent)).filter(
    (text) => text.length > 0,
  );
  return headers.length > 0 ? headers.join(", ") : S.chat.replyTable;
}

/** The shared grammar classifies table cells. The Kit table provides its own scroll box. */
const TABLES: MarkdownOptions["components"] = {
  div: ({ node: _node, className, children, ...props }) =>
    className === "md-table" ? (
      <>{children}</>
    ) : (
      <div className={className} {...props}>
        {children}
      </div>
    ),
  table: ({ node: _node, ...props }) => <Table getScrollLabel={tableLabel} {...props} />,
};

export function ReplyTableRule({ children }: { children?: ReactNode }) {
  return <MarkdownProvider components={TABLES}>{children}</MarkdownProvider>;
}
