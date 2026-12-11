import { FileIcon } from "@prismshadow/penguin-kit"

const names = ["index.ts", "README.md", "data.json", "schema.sql", "deploy.yml", "build.sh", "photo.png", "backup.tar.gz"]

export function FileIconColor() {
  return (
    <div className="flex flex-col gap-4">
      <ul className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
        {names.map((name) => (
          <li key={name} className="flex items-center gap-2">
            <FileIcon name={name} variant="color" />
            {name}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3 text-sm">
        <FileIcon type="folder" variant="color" /> Collapsed
        <FileIcon type="folder" open variant="color" /> Expanded
      </div>
    </div>
  )
}
