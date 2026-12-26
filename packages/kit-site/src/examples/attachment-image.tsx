import { XIcon } from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"

// The screenshot the upload story's failing spec left.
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

export function AttachmentImage() {
  return (
    <div className="mx-auto w-full max-w-sm py-12">
      <AttachmentGroup className="w-full">
        {images.map((image) => (
          <Attachment key={image.name} orientation="vertical">
            <AttachmentMedia variant="image">
              <img src={image.src} alt={image.alt} />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{image.name}</AttachmentTitle>
              <AttachmentDescription>{image.meta}</AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction aria-label={`Remove ${image.name}`}>
                <XIcon />
              </AttachmentAction>
            </AttachmentActions>
            <AttachmentTrigger
              render={
                <a
                  href={image.src}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open ${image.name}`}
                />
              }
            />
          </Attachment>
        ))}
      </AttachmentGroup>
    </div>
  )
}
