import {
  Modalities,
  Table,
  TableBody,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
  TableRowButton,
  type Modality,
} from "@prismshadow/penguin-kit"

type Model = { name: string; reads: Modality[]; price: string }

const chat: Model[] = [
  { name: "Gemini 4 Neon", reads: ["image", "video", "audio"], price: "$3 / $15" },
  { name: "Claude Opus 5.5", reads: ["image"], price: "$5 / $25" },
]
const images: Model[] = [{ name: "Seedream 5.5", reads: ["image"], price: "$0 / $40" }]

function Rows({ models }: { models: Model[] }) {
  return models.map((model) => (
    <TableRow key={model.name}>
      <TableCell wrap className="font-medium">
        <TableRowButton>{model.name}</TableRowButton>
      </TableCell>
      <TableCell>
        <Modalities kinds={model.reads} className="relative" />
      </TableCell>
      <TableCell className="text-end tabular-nums">{model.price}</TableCell>
    </TableRow>
  ))
}

export function TableGroups() {
  return (
    <Table size="lg" className="max-w-xl">
      <TableHeader>
        <TableRow>
          <TableGroupHead>Chat</TableGroupHead>
          <TableHead>Also reads</TableHead>
          <TableHead className="text-end">Input / output per 1M Tokens</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <Rows models={chat} />
      </TableBody>
      <TableBody>
        <TableRow>
          <TableGroupHead colSpan={3}>Image generation</TableGroupHead>
        </TableRow>
        <Rows models={images} />
      </TableBody>
    </Table>
  )
}
