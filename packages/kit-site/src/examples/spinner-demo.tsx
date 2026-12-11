import {
  Item,
  ItemContent,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"
import { Spinner } from "@prismshadow/penguin-kit"

import { updateDownloadPercent, versions } from "../blocks/demo-data"

export function SpinnerDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-4 [--radius:1rem]">
      <Item variant="muted">
        <ItemMedia>
          <Spinner />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="line-clamp-1">{`Downloading ${versions.update}…`}</ItemTitle>
        </ItemContent>
        <ItemContent className="flex-none justify-end">
          <span className="text-sm tabular-nums">{`${updateDownloadPercent}%`}</span>
        </ItemContent>
      </Item>
    </div>
  )
}
