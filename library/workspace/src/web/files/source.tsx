import { SourceCode, SourceEditor, type SourceEditorProps } from "@prismshadow/penguin-kit";
import {
  caretAfterReplace,
  languageForFileName,
  lineStartOffset,
  readCodePlace,
  restoreCodePlace,
  useCodeLayout,
} from "@prismshadow/penguin-ui";

const positioning = { readCodePlace, restoreCodePlace, lineStartOffset, caretAfterReplace };

/** Both surfaces share the worker, runtime grammar registration and chunk measurements. */
export function FileSource({
  language,
  code,
  wrap,
}: {
  language: string;
  code: string;
  wrap: boolean;
}) {
  const layout = useCodeLayout({ language, code, wrap, lineNumbers: true });
  return <SourceCode layout={layout} wrap={wrap} className="text-xs leading-relaxed" />;
}

/** Delay tokenizing while typing and always lay out every row under the native text selection. */
export function FileEditor({
  path,
  highlight,
  ...props
}: Omit<SourceEditorProps, "layout" | "positioning"> & { path: string; highlight: boolean }) {
  const layout = useCodeLayout({
    language: languageForFileName(path),
    code: props.value,
    highlight,
    wrap: props.wrap,
    lineNumbers: true,
    overlaid: true,
    settleMs: 200,
  });
  return <SourceEditor {...props} layout={layout} positioning={positioning} />;
}
