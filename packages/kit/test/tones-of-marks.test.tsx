/** A mark that says something takes its tone from a prop, so nobody colours it from outside. */
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { AlertDialogMedia } from "../src/components/alert-dialog"
import { Avatar, AvatarBadge } from "../src/components/avatar"

it("an avatar's badge is green for somebody who is online, and only then", () => {
  const badge = (variant?: "success") =>
    renderToStaticMarkup(
      <Avatar>
        <AvatarBadge variant={variant} />
      </Avatar>,
    )
  expect(badge("success")).toMatch(/data-variant="success"[^>]*\bbg-success\b/)
  expect(badge()).not.toContain("bg-success")
})

it("the icon over a delete is red, and only there", () => {
  expect(renderToStaticMarkup(<AlertDialogMedia variant="destructive" />)).toContain("text-destructive")
  expect(renderToStaticMarkup(<AlertDialogMedia />)).not.toContain("text-destructive")
})
