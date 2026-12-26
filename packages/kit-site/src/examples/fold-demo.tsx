import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit"

const licenses = [
  { name: "React", license: "MIT" },
  { name: "Base UI", license: "MIT" },
  { name: "Lucide", license: "ISC" },
  { name: "Geist", license: "OFL-1.1" },
]

export default function FoldDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-2 text-sm">
      <p className="text-muted-foreground">© 2026 PenguinHarness contributors</p>
      <Fold>
        <FoldTrigger>Licenses</FoldTrigger>
        <FoldContent>
          <ul className="flex flex-col gap-1 pt-1">
            {licenses.map((item) => (
              <li key={item.name} className="flex justify-between gap-4">
                <span>{item.name}</span>
                <span className="text-muted-foreground">{item.license}</span>
              </li>
            ))}
          </ul>
        </FoldContent>
      </Fold>
    </div>
  )
}
