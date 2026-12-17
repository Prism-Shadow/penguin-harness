import { ChevronRightIcon, FolderSearchIcon } from "lucide-react"

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Trace,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The files the Field migration is changing.
const files = sessions.migrate.files!.map((file) => file.path)

export function TraceSheet() {
  return (
    <Trace className="max-w-sm">
      <Sheet>
        <SheetTrigger>
          <TraceLine>
            <TraceIcon>
              <FolderSearchIcon />
            </TraceIcon>
            <TraceTitle>{`Explored ${files.length} files`}</TraceTitle>
            <TraceIcon>
              <ChevronRightIcon />
            </TraceIcon>
          </TraceLine>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{`Explored ${files.length} files`}</SheetTitle>
            <SheetDescription>
              Files read while preparing the response.
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="pb-4">
            <ul className="flex flex-col gap-2 font-mono text-xs">
              {files.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </Trace>
  )
}
