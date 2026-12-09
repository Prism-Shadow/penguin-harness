import { QRCode } from "@prismshadow/penguin-kit"

export function QRCodeSizes() {
  return (
    <div className="flex flex-wrap items-end gap-4">
      <QRCode value="https://penguin.ooo" className="size-24 p-2" />
      <QRCode value="https://penguin.ooo" className="size-32" />
      <QRCode value="https://penguin.ooo" className="size-48" />
    </div>
  )
}
