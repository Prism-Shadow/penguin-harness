import * as React from "react"
import { PencilIcon } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { agents, sessionModels } from "./demo-data"

export const meta = {
  description: {
    en: "Form in a dialog that edits one thing",
    zh: "在对话框里编辑一个对象的表单",
  },
  category: "settings",
  height: 640,
  replaces: "The Web App's edit forms (library/agent/src/web/agents, AgentDialog)",
} as const

const copy = {
  en: {
    edit: "Edit Agent",
    name: "Name",
    nameMissing: "Give the Agent a name.",
    model: "Model",
    modelHint: "New chats start on this model. A chat can switch later.",
    instructions: "Instructions",
    instructionsHint: "The Agent reads them at the start of every chat.",
    instructionsText: "Read the tests before you change code. Keep each commit to one change, and ask before you push.",
    cancel: "Cancel",
    save: "Save",
    discardAsk: "Discard unsaved changes?",
    keepEditing: "Keep editing",
    discard: "Discard",
  },
  zh: {
    edit: "编辑 Agent",
    name: "名称",
    nameMissing: "请填写 Agent 的名称。",
    model: "模型",
    modelHint: "新对话使用这个模型，之后可以在对话里切换。",
    instructions: "指令",
    instructionsHint: "Agent 在每个对话开始时读取。",
    instructionsText: "改代码前先读测试。每个提交只做一处改动，推送前先问我。",
    cancel: "取消",
    save: "保存",
    discardAsk: "放弃未保存的修改？",
    keepEditing: "继续编辑",
    discard: "放弃修改",
  },
}

const models = sessionModels.map((m) => ({ label: m.name, value: m.id as string }))

export default function EditDialog() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const [saved, setSaved] = React.useState({ name: agents.coder.name as string, model: agents.coder.model as string, instructions: t.instructionsText })
  const [draft, setDraft] = React.useState(saved)
  const [open, setOpen] = React.useState(true)
  const [asking, setAsking] = React.useState(false)
  const [pressed, setPressed] = React.useState(false)
  const name = React.useRef<HTMLInputElement>(null)
  const popup = React.useRef<HTMLDivElement>(null)
  const noName = pressed && !draft.name.trim()

  /** Opens with what is saved. Closes, and asks first when something typed would be lost. */
  function change(next: boolean) {
    if (next) setDraft(saved)
    else if (JSON.stringify(draft) !== JSON.stringify(saved)) return setAsking(true)
    setPressed(false)
    setOpen(next)
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setPressed(true)
    if (!draft.name.trim()) return name.current?.focus()
    setSaved(draft)
    setPressed(false)
    setOpen(false)
  }

  function discard() {
    setAsking(false)
    setPressed(false)
    setOpen(false)
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold">{saved.name}</h1>
      <Dialog open={open} onOpenChange={change}>
        <DialogTrigger render={<Button variant="outline" />}>
          <PencilIcon />
          {t.edit}
        </DialogTrigger>
        {/* Open from the start here, so the focus goes to the dialog and not into its first field. */}
        <DialogContent ref={popup} initialFocus={popup} tabIndex={-1}>
          <DialogHeader>
            <DialogTitle>{t.edit}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <form id="agent" noValidate onSubmit={submit}>
              <FieldGroup>
                <Field data-invalid={noName || undefined}>
                  <FieldLabel htmlFor="agent-name">{t.name}</FieldLabel>
                  <Input
                    id="agent-name"
                    ref={name}
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    aria-invalid={noName}
                  />
                  {noName ? <FieldError>{t.nameMissing}</FieldError> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="agent-model">{t.model}</FieldLabel>
                  <Select items={models} value={draft.model} onValueChange={(model) => model && setDraft({ ...draft, model })}>
                    <SelectTrigger id="agent-model">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {models.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>{t.modelHint}</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="agent-instructions">{t.instructions}</FieldLabel>
                  <Textarea
                    id="agent-instructions"
                    value={draft.instructions}
                    onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
                  />
                  <FieldDescription>{t.instructionsHint}</FieldDescription>
                </Field>
              </FieldGroup>
            </form>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => change(false)}>
              {t.cancel}
            </Button>
            <Button type="submit" form="agent">
              {t.save}
            </Button>
          </DialogFooter>
          <AlertDialog open={asking} onOpenChange={setAsking}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t.discardAsk}</AlertDialogTitle>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.keepEditing}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={discard}>
                  {t.discard}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </DialogContent>
      </Dialog>
    </main>
  )
}
