import { FileIcon } from "@prismshadow/penguin-kit"

const names = ["index.ts", "data.json", "deploy.yml", "photo.png", "talk.mp4", "backup.tar.gz", "schema.sql", "build.sh"]

export function FileIconColor() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {names.map((name) => (
          <FileIcon key={name} name={name} variant="color" aria-label={name} />
        ))}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <FileIcon type="folder" variant="color" /> Closed
        <FileIcon type="folder" open variant="color" /> Open
      </div>
    </div>
  )
}
