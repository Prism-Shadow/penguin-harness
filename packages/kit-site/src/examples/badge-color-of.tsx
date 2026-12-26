import { Badge, kindColorsOf } from "@prismshadow/penguin-kit"

const receipts = [
  { id: "r1", what: "Train to Hangzhou", kind: "Travel" },
  { id: "r2", what: "Poster printing", kind: "Design" },
  { id: "r3", what: "Hotel, two nights", kind: "Travel" },
  { id: "r4", what: "Room for the meetup", kind: "Events" },
]

const colors = kindColorsOf([...new Set(receipts.map((receipt) => receipt.kind))].sort())

export function BadgeColorOf() {
  return (
    <ul className="flex w-full max-w-sm flex-col gap-3 text-sm">
      {receipts.map((receipt) => (
        <li key={receipt.id} className="flex items-center justify-between gap-4">
          {receipt.what}
          <Badge color={colors.get(receipt.kind)}>{receipt.kind}</Badge>
        </li>
      ))}
    </ul>
  )
}
