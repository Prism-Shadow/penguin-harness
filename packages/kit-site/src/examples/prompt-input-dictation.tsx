"use client"

import * as React from "react"
import { PaperclipIcon } from "lucide-react"

import {
  PromptInput,
  PromptInputButton,
  PromptInputFooter,
  PromptInputMicrophoneMeter,
  PromptInputSpeechButton,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputSpeechStatus,
} from "@prismshadow/penguin-kit"

export function PromptInputDictation() {
  const [status, setStatus] = React.useState<PromptInputSpeechStatus>("idle")
  const [levels, setLevels] = React.useState<number[]>(() => Array(12).fill(0))
  const [seconds, setSeconds] = React.useState(0)
  const [text, setText] = React.useState("")

  React.useEffect(() => {
    if (status !== "recording") return
    const id = window.setInterval(() => {
      setLevels((current) => [...current.slice(1), Math.round(Math.random() * 90)])
      setSeconds((s) => s + 0.1)
    }, 100)
    return () => window.clearInterval(id)
  }, [status])

  function press() {
    if (status === "idle") {
      setSeconds(0)
      setStatus("recording")
    } else if (status === "recording") {
      setStatus("waiting")
      window.setTimeout(() => {
        setText((t) => (t ? `${t} Migrate settings forms to Field.` : "Migrate settings forms to Field."))
        setStatus("idle")
      }, 1200)
    }
  }

  return (
    <div className="mx-auto w-full max-w-lg py-6">
      <PromptInput onSubmit={() => setText("")}>
        <PromptInputTextarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Type or dictate a message"
        />
        <PromptInputFooter>
          <PromptInputTools>
            {status === "recording" ? (
              <PromptInputMicrophoneMeter levels={levels} seconds={seconds} />
            ) : (
              <PromptInputButton aria-label="Attach files">
                <PaperclipIcon />
              </PromptInputButton>
            )}
          </PromptInputTools>
          <PromptInputSpeechButton status={status} onClick={press} />
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
