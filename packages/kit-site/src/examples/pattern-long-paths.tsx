import { ClampedText, ClampedTextContent, ClampedTextTrigger, Truncate } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// demo-data's Windows-installer session: the longest title, and three long paths in one folder.
const files = sessions.windowsInstaller.files!

export function PatternLongPaths() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-3 rounded-xl border p-3 text-sm">
      <Truncate className="font-medium">
        Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18
      </Truncate>
      <ClampedText lines={2}>
        <ClampedTextContent render={<p />} className="text-muted-foreground">
          The upgrade removes the old files but not the folder, because the uninstaller of 0.2.18 still holds a handle on
          it. The new installer waits for that process to exit, then deletes the folder, and logs the path it removed so
          support can check it.
        </ClampedTextContent>
        <ClampedTextTrigger />
      </ClampedText>
      <ul className="flex flex-col gap-1">
        {files.map((f) => (
          <li key={f.path} className="flex min-w-0 items-center gap-2 font-mono text-xs">
            <Truncate position="middle">{f.path}</Truncate>
            <span className="ml-auto shrink-0 tabular-nums">
              <span className="text-success">+{f.added}</span> <span className="text-destructive">−{f.removed}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
