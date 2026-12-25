import { Item, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit"

const files = ["notes/release.md", "src/upload.ts", "src/upload.test.ts", "assets/cover.png", "README.md", "package.json"]

export function ItemGroupOutline() {
  return (
    <ItemGroup variant="outline" aria-label="Files that will be replaced" className="max-h-40 max-w-sm">
      {files.map((file) => (
        <Item key={file} size="xs">
          <ItemContent>
            <ItemTitle className="font-mono font-normal">{file}</ItemTitle>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
