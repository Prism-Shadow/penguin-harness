import * as React from "react"
import { XIcon } from "lucide-react"
import { Button } from "../components/button"
import { useKitStrings } from "../components/kit-provider"
import { staysWithPage } from "./page-overlays"
import { useOpenAfterMount } from "./presence"

/** The root of a dialog or a sheet. */
export function windowRoot<P extends { open?: boolean }>(root: React.ComponentType<P>, slot: string) {
  const Root = staysWithPage(root) as React.ElementType
  return (props: P) => <Root data-slot={slot} {...props} open={useOpenAfterMount(props.open)} />
}

/** The × in a window's corner. */
export function CornerClose({ as: Close, recipe }: { as: React.ElementType; recipe: string }) {
  return (
    <Close data-slot={recipe.slice(3)} render={<Button variant="ghost" className={recipe} size="icon-sm" />}>
      <XIcon />
      <span className="sr-only">{useKitStrings().close}</span>
    </Close>
  )
}
