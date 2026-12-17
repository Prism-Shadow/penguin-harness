import {
  FileCodeIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@prismshadow/penguin-kit"

import { sessions, uploadStory } from "../blocks/demo-data"

// The upload story's files (sessions.uploadTest), by name, and the screenshot its failing spec left.
const [spec, fixture, config] = sessions.uploadTest.files!.map((f) => f.path.split("/").pop()!)
const screenshot = uploadStory.spec.split("/").pop()!.replace(".spec.ts", "-failure.png")

type Item = {
  name: string
  meta: string
  icon?: LucideIcon
  src?: string
}

const items: Item[] = [
  { name: spec, meta: "TypeScript · 2 KB", icon: FileCodeIcon },
  {
    name: screenshot,
    meta: "PNG · 240 KB",
    src: `${import.meta.env.BASE_URL}images/login-error.svg`,
  },
  { name: fixture, meta: "TypeScript · 3 KB", icon: FileCodeIcon },
  { name: config, meta: "TypeScript · 1 KB", icon: FileCodeIcon },
]

export function AttachmentGroupDemo() {
  return (
    <div className="mx-auto w-full max-w-sm py-12">
      <AttachmentGroup className="w-full">
        {items.map((item) => {
          const Icon = item.icon

          return (
            <Attachment key={item.name} className="w-64">
              {item.src ? (
                <AttachmentMedia variant="image">
                  <img src={item.src} alt={item.name} />
                </AttachmentMedia>
              ) : Icon ? (
                <AttachmentMedia>
                  <Icon />
                </AttachmentMedia>
              ) : null}
              <AttachmentContent>
                <AttachmentTitle>{item.name}</AttachmentTitle>
                <AttachmentDescription>{item.meta}</AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction aria-label={`Remove ${item.name}`}>
                  <XIcon />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>
          )
        })}
      </AttachmentGroup>
    </div>
  )
}
