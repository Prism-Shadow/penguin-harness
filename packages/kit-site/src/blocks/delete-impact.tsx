import { BotIcon, FolderIcon, Trash2Icon } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "Delete with an impact list: the confirm names what the deletion reaches, up to five, then how many more.",
    zh: "带影响清单的删除确认：列出删除会波及的内容，最多五项，其余显示数量。",
  },
  category: "settings",
  height: 560,
  replaces: "PenguinHarness ImpactList (an AlertDialog example)",
} as const

const reached = [
  { name: "Notes Agent", where: "Mia's project", icon: BotIcon },
  { name: "Release Writer", where: "Mia's project", icon: BotIcon },
  { name: "Triage Bot", where: "Support", icon: BotIcon },
  { name: "design-review", where: "Shared folder", icon: FolderIcon },
  { name: "weekly-reports", where: "Shared folder", icon: FolderIcon },
]
const more = 7

export default function DeleteImpact() {
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      {/* The screen behind the dialog is empty; its heading names it for the page outline. */}
      <h1 className="sr-only">Delete a skill</h1>
      <AlertDialog defaultOpen>
        <AlertDialogTrigger render={<Button variant="destructive" />}>
          <Trash2Icon />
          Delete skill
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the "web-research" skill?</AlertDialogTitle>
            <AlertDialogDescription>
              {reached.length + more} agents and folders use it. They keep working without it, but stop searching the web.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ItemGroup aria-label="What this deletion reaches" className="bg-muted/50 rounded-lg border p-1">
            {reached.map((r) => (
              <Item key={r.name} size="xs" className="px-2">
                <ItemMedia variant="icon">
                  <r.icon />
                </ItemMedia>
                <ItemContent className="min-w-0 flex-row items-baseline gap-2">
                  <ItemTitle>{r.name}</ItemTitle>
                  <span className="text-muted-foreground truncate text-sm" title={r.where}>
                    {r.where}
                  </span>
                </ItemContent>
              </Item>
            ))}
            <p className="text-muted-foreground px-2 py-1.5 text-sm">and {more} more</p>
          </ItemGroup>
          <AlertDialogFooter>
            <AlertDialogCancel variant="outline">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive">Delete skill</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
