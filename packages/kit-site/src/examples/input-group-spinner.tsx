import { LoaderIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@prismshadow/penguin-kit"
import { Spinner } from "@prismshadow/penguin-kit"

import { machines, models, repoFileCount, sessions } from "../blocks/demo-data"

export default function InputGroupSpinner() {
  return (
    <div className="grid w-full max-w-sm gap-4">
      <InputGroup>
        <InputGroupInput placeholder={`Indexing ${repoFileCount.toLocaleString("en-US")} files…`} />
        <InputGroupAddon align="inline-end">
          <Spinner />
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput placeholder={`Connecting to ${machines.buildBox.name}…`} />
        <InputGroupAddon>
          <Spinner />
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput placeholder={sessions.uploadTest.title.en} />
        <InputGroupAddon align="inline-end">
          <InputGroupText>Saving…</InputGroupText>
          <Spinner />
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput placeholder="Loading models…" />
        <InputGroupAddon>
          <LoaderIcon className="animate-spin" />
        </InputGroupAddon>
        <InputGroupAddon align="inline-end">
          <InputGroupText className="text-muted-foreground">
            {`3 of ${Object.keys(models).length}`}
          </InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
