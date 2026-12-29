"use client"

import * as React from "react"
import { FileCodeIcon, FileTextIcon, PlusIcon, XIcon } from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  Button,
} from "@prismshadow/penguin-kit"

import { uploadFiles } from "../blocks/demo-data"

// The upload story's files: the spec, its failure screenshot, its fixture and the Playwright config.
const files = uploadFiles.map((f) => ({ name: f.name, meta: `${f.kind} · ${f.kb} KB`, code: f.code }))

export function MotionAttachments() {
  const [shown, setShown] = React.useState(files.slice(0, 3))
  const add = () =>
    setShown((s) => {
      const next = files.find((f) => !s.includes(f))
      return next ? [...s, next] : s
    })
  return (
    <div className="@container flex w-full max-w-xl flex-col gap-3">
      <Button variant="outline" size="sm" className="w-fit" onClick={add} data-motion-action="add">
        <PlusIcon />
        Attach a file
      </Button>
      <AttachmentGroup className="flex-wrap gap-2 overflow-visible" data-motion-target>
        {shown.map((f) => (
          <Attachment key={f.name} className="w-52 max-w-[100cqw]">
            <AttachmentMedia>{f.code ? <FileCodeIcon /> : <FileTextIcon />}</AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{f.name}</AttachmentTitle>
              <AttachmentDescription>{f.meta}</AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction
                aria-label={`Remove ${f.name}`}
                data-motion-action="remove"
                onClick={() => setShown((s) => s.filter((x) => x !== f))}
              >
                <XIcon />
              </AttachmentAction>
            </AttachmentActions>
          </Attachment>
        ))}
      </AttachmentGroup>
    </div>
  )
}
