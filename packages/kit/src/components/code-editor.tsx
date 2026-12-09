"use client"

import * as React from "react"
import type { DecorationSet, EditorView, ViewUpdate } from "@codemirror/view"
import { loadHighlighter } from "../lib/highlighter"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

type CM = {
  state: typeof import("@codemirror/state")
  view: typeof import("@codemirror/view")
  commands: typeof import("@codemirror/commands")
}

let loading: Promise<CM> | undefined

/** CodeMirror, imported the first time an editor mounts; a failed import is retried next time. */
function loadCodeMirror() {
  loading ??= Promise.all([
    import("@codemirror/state"),
    import("@codemirror/view"),
    import("@codemirror/commands"),
  ]).then(
    ([state, view, commands]) => ({ state, view, commands }),
    (error: unknown) => {
      loading = undefined
      throw error
    }
  )
  return loading
}

/**
 * Syntax colours from the kit's highlighter (the same Shiki grammars and `--code-*` colours as
 * CodeBlock), applied as CodeMirror mark decorations. The document is re-tokenized a moment after
 * typing stops, so a keystroke costs an edit and not a tokenize.
 */
function shikiHighlighting(cm: CM, language: string) {
  const { ViewPlugin, Decoration } = cm.view
  const { RangeSetBuilder, StateEffect } = cm.state
  const refresh = StateEffect.define<null>()
  const marks = new Map<string, ReturnType<typeof Decoration.mark>>()
  const mark = (style: string) => {
    let decoration = marks.get(style)
    if (!decoration) {
      decoration = Decoration.mark({ attributes: { style } })
      marks.set(style, decoration)
    }
    return decoration
  }

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none
      tokenize: ((code: string) => { content: string; color?: string; fontStyle?: number }[][]) | null = null
      timer: ReturnType<typeof setTimeout> | undefined

      constructor(readonly view: EditorView) {
        loadHighlighter(language)
          .then((highlighter) => {
            if (!highlighter) return
            this.tokenize = highlighter.tokenize
            this.view.dispatch({ effects: refresh.of(null) })
          })
          .catch(() => {})
      }

      update(update: ViewUpdate) {
        const refreshed = update.transactions.some((tr) => tr.effects.some((e) => e.is(refresh)))
        if (refreshed) this.decorations = this.build()
        else if (update.docChanged) {
          clearTimeout(this.timer)
          this.timer = setTimeout(() => this.view.dispatch({ effects: refresh.of(null) }), 150)
        }
      }

      build() {
        const builder = new RangeSetBuilder<ReturnType<typeof Decoration.mark>>()
        if (!this.tokenize) return builder.finish()
        const doc = this.view.state.doc
        const lines = this.tokenize(doc.toString())
        lines.forEach((tokens, index) => {
          if (index >= doc.lines) return
          let at = doc.line(index + 1).from
          for (const token of tokens) {
            const end = at + token.content.length
            const styles: string[] = []
            if (token.color && token.color !== "var(--code-foreground)") styles.push(`color:${token.color}`)
            if (token.fontStyle && token.fontStyle & 2) styles.push("font-weight:600")
            if (token.fontStyle && token.fontStyle & 1) styles.push("font-style:italic")
            if (styles.length && end > at) builder.add(at, end, mark(styles.join(";")))
            at = end
          }
        })
        return builder.finish()
      }

      destroy() {
        clearTimeout(this.timer)
      }
    },
    { decorations: (plugin) => plugin.decorations }
  )
}

/**
 * A code editor: CodeMirror 6 with the kit's highlighting and look. CodeMirror loads the first
 * time an editor mounts; until then the text shows, read-only, in the same place.
 */
function CodeEditor({
  className,
  value,
  defaultValue = "",
  onValueChange,
  onSave,
  language = "",
  lineNumbers = true,
  wrap = false,
  readOnly = false,
  placeholder,
  autoFocus = false,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange"> & {
  /** The text, controlled. */
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** ⌘S / Ctrl+S in the editor. The browser's own save is suppressed while it has focus. */
  onSave?: (value: string) => void
  /** A language from the highlighter's list (`ts`, `json`, `python`…). Plain text without one. */
  language?: string
  lineNumbers?: boolean
  wrap?: boolean
  readOnly?: boolean
  placeholder?: string
  autoFocus?: boolean
}) {
  const t = useKitStrings()
  const host = React.useRef<HTMLDivElement>(null)
  const view = React.useRef<InstanceType<CM["view"]["EditorView"]> | null>(null)
  const [ready, setReady] = React.useState(false)
  const initial = React.useRef(value ?? defaultValue)
  // The latest callbacks, read from inside CodeMirror without rebuilding it.
  const latest = React.useRef({ onValueChange, onSave })
  latest.current = { onValueChange, onSave }

  React.useEffect(() => {
    let alive = true
    let created: InstanceType<CM["view"]["EditorView"]> | null = null
    loadCodeMirror()
      .then((cm) => {
        if (!alive || !host.current) return
        const { EditorView, keymap, lineNumbers: gutter, highlightActiveLine, highlightActiveLineGutter, drawSelection, placeholder: hint } = cm.view
        const { EditorState } = cm.state
        const { defaultKeymap, history, historyKeymap, indentWithTab } = cm.commands
        created = new EditorView({
          parent: host.current,
          state: EditorState.create({
            doc: view.current?.state.doc.toString() ?? initial.current,
            extensions: [
              history(),
              drawSelection(),
              highlightActiveLine(),
              ...(lineNumbers ? [gutter(), highlightActiveLineGutter()] : []),
              ...(wrap ? [EditorView.lineWrapping] : []),
              ...(placeholder ? [hint(placeholder)] : []),
              // Read-only stays focusable (editable, but the state refuses changes): the reader can
              // still move the caret, select and copy, and scroll an overflowing editor from the
              // keyboard (WCAG 2.1.1). It does not raise a touch keyboard.
              EditorState.readOnly.of(readOnly),
              EditorView.contentAttributes.of({
                "aria-label": ariaLabel ?? t.codeEditor,
                spellcheck: "false",
                autocorrect: "off",
                autocapitalize: "off",
                ...(readOnly ? { "aria-readonly": "true", inputmode: "none" } : {}),
              }),
              keymap.of([
                {
                  key: "Mod-s",
                  preventDefault: true,
                  run: (v) => {
                    latest.current.onSave?.(v.state.doc.toString())
                    return true
                  },
                },
                indentWithTab,
                ...defaultKeymap,
                ...historyKeymap,
              ]),
              EditorView.updateListener.of((update) => {
                if (update.docChanged) latest.current.onValueChange?.(update.state.doc.toString())
              }),
              shikiHighlighting(cm, language),
              // CodeMirror's own styles are injected unlayered, so its chrome is set here, from the
              // kit's tokens; the frame (edge, radius, focus ring) is the style sheet's.
              EditorView.theme({
                "&": { height: "100%", backgroundColor: "transparent", color: "var(--code-foreground)" },
                "&.cm-focused": { outline: "none" },
                // A fixed line height: with a unitless one, a line whose CJK falls back to another font
                // grows taller than its gutter row, and the line numbers drift.
                // The block padding sits on the scroller, not the content: CodeMirror reads the
                // content's padding only once in view, so the gutter would start 10px above line 1.
                ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.375rem", overflow: "auto", padding: "10px 0" },
                ".cm-content": { padding: "0", caretColor: "var(--foreground)" },
                ".cm-line": { padding: "0 12px" },
                ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "var(--code-number)" },
                ".cm-lineNumbers .cm-gutterElement": { padding: "0 4px 0 12px", minWidth: "2.5ch" },
                // CodeMirror measures line heights only once the editor is in view; until then its
                // gutter rows use a 14px guess. A row is never shorter than one line, so an editor
                // that mounts off screen (or in a full-page capture) already lines up. The width
                // spacer is hidden and keeps its zero height.
                ".cm-gutterElement:not([style*='visibility'])": { minHeight: "1.375rem" },
                ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--code-highlight)" },
                "&:not(.cm-focused) .cm-activeLine, &:not(.cm-focused) .cm-activeLineGutter": { backgroundColor: "transparent" },
                ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)", borderLeftWidth: "1.5px" },
                "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
                  backgroundColor: "var(--selection)",
                },
                ".cm-placeholder": { color: "var(--muted-foreground)" },
              }),
            ],
          }),
        })
        view.current = created
        setReady(true)
        if (autoFocus) created.focus()
      })
      .catch(() => {})
    return () => {
      alive = false
      created?.destroy()
      if (view.current === created) view.current = null
    }
    // Rebuilt only when a setting that shapes the editor changes; the text is carried over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, lineNumbers, wrap, readOnly, placeholder, ariaLabel, t.codeEditor])

  // A controlled value replaced from outside: swap the text, keep the caret's place (clamped).
  React.useEffect(() => {
    const v = view.current
    if (!v || value === undefined) return
    const current = v.state.doc.toString()
    if (current === value) return
    const head = Math.min(v.state.selection.main.head, value.length)
    v.dispatch({ changes: { from: 0, to: current.length, insert: value }, selection: { anchor: head } })
  }, [value, ready])

  return (
    <div
      data-slot="code-editor"
      data-ready={ready || undefined}
      data-wrap={wrap || undefined}
      dir="ltr"
      className={cn("pk-code-editor relative flex min-h-0 min-w-0 flex-col overflow-hidden text-start", className)}
      {...props}
    >
      <div ref={host} className="pk-code-editor-view flex min-h-0 flex-1 flex-col *:min-h-0 *:flex-1" />
      {!ready && (
        <pre data-slot="code-editor-fallback" className="pk-code-editor-fallback min-h-0 flex-1 overflow-auto font-mono">
          {value ?? defaultValue}
        </pre>
      )}
    </div>
  )
}

export { CodeEditor }
