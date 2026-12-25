# File Icon

The icon of a file or folder, picked from its name.

Import from `@prismshadow/penguin-kit`: `FileIcon`, `fileKind`, `fileIconVariants`.

## Props

- **FileIcon** `variant?: "color" | "default"`, `name?: string`, `kind?`, `type?: "file" | "folder"`, `open?: boolean`

## Usage

```tsx
import { FileIcon } from "@prismshadow/penguin-kit"
```

```tsx
<>
  <FileIcon name="src/index.ts" />
  <FileIcon type="folder" open />
</>
```

## A whole example

```tsx
import { FileIcon } from "@prismshadow/penguin-kit"

const names = ["index.ts", "package.json", "README.md", "logo.svg", "release.zip", "install.sh", ".env.local", "pnpm-lock.yaml"]

export function FileIconDemo() {
  return (
    <ul className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
      {names.map((name) => (
        <li key={name} className="flex items-center gap-2">
          <FileIcon name={name} />
          {name}
        </li>
      ))}
    </ul>
  )
}
```
