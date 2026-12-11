import { FileCodeIcon, XIcon } from "lucide-react"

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
import { Spinner } from "@prismshadow/penguin-kit"

import { sessions, uploadStory } from "../blocks/demo-data"

// The upload story's files (sessions.uploadTest), by name, and the screenshot its failing spec left.
const [spec, , config] = sessions.uploadTest.files!.map((f) => f.path.split("/").pop()!)
const screenshot = uploadStory.spec.split("/").pop()!.replace(".spec.ts", "-failure.png")

const images = [
  {
    name: screenshot,
    meta: "PNG · 240 KB",
    src: `${import.meta.env.BASE_URL}images/login-error.svg`,
    alt: "The upload page when the test failed",
  },
  {
    name: "ice-shelf.svg",
    meta: "SVG · 4 KB",
    src: `${import.meta.env.BASE_URL}images/ice-shelf.svg`,
    alt: "Ice shelf wallpaper from theme-pack",
  },
]

export function AttachmentDemo() {
  return (
    <div className="mx-auto flex w-fit max-w-full flex-col gap-3 py-12">
      <AttachmentGroup>
        {images.map((image) => (
          <Attachment key={image.name} orientation="vertical" className="w-42">
            <AttachmentMedia variant="image">
              <img src={image.src} alt={image.alt} />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{image.name}</AttachmentTitle>
              <AttachmentDescription>{image.meta}</AttachmentDescription>
            </AttachmentContent>
          </Attachment>
        ))}
      </AttachmentGroup>
      <Attachment state="uploading" className="w-full">
        <AttachmentMedia>
          <Spinner />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{config}</AttachmentTitle>
          <AttachmentDescription>Uploading · 64%</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label="Cancel upload">
            <XIcon />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
      <Attachment className="w-full">
        <AttachmentMedia>
          <FileCodeIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{spec}</AttachmentTitle>
          <AttachmentDescription>TypeScript · 2 KB</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label={`Remove ${spec}`}>
            <XIcon />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
    </div>
  )
}
