import { QRCode } from "@prismshadow/penguin-kit"

import { siteUrl } from "../blocks/demo-data"

export function QRCodeSizes() {
  return (
    <div className="flex flex-wrap items-end gap-4">
      <QRCode value={siteUrl} className="size-24 p-2" />
      <QRCode value={siteUrl} className="size-32" />
      <QRCode value={siteUrl} className="size-48" />
    </div>
  )
}
