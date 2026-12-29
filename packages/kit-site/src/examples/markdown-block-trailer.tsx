import { Attachment, AttachmentContent, AttachmentMedia, AttachmentTitle, Link, Markdown, toast } from "@prismshadow/penguin-kit"
import { FileIcon } from "lucide-react"
import type { ComponentProps } from "react"

import { monthCost, usd } from "../blocks/demo-data"

const source = `I wrote the report to [usage-2026-06.csv](files/usage-2026-06.csv). The month’s total is ${usd(monthCost)}.

- The raw export is in [export.json](files/export.json).
- Nothing else changed.`

// A file is no page of the site: your viewer opens it here.
const components = {
  a: ({ href, children }: ComponentProps<"a">) => (
    <Link render={<button type="button" />} onClick={() => toast(href)}>
      {children}
    </Link>
  ),
}

// Defined once, outside the component: the trailer is asked again whenever its identity changes.
function trailer(hrefs: string[]) {
  const files = hrefs.filter((href) => href.startsWith("files/"))
  if (files.length === 0) return null
  return (
    <div className="my-2 flex flex-wrap gap-2">
      {files.map((href) => (
        <Attachment key={href}>
          <AttachmentMedia>
            <FileIcon />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{href.slice("files/".length)}</AttachmentTitle>
          </AttachmentContent>
        </Attachment>
      ))}
    </div>
  )
}

export function MarkdownBlockTrailer() {
  return (
    <Markdown className="w-full max-w-xl" components={components} blockTrailer={trailer}>
      {source}
    </Markdown>
  )
}
