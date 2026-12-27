/**
 * The question in which folder each request belongs, as the block an Agent pastes into its reply:
 * one form, a choice for each request, the known folders and a place for another one. In the
 * language of the requests.
 */
import { oneLine } from "./state.js";

const WORDS = {
  en: {
    title: "Which folder does this belong to?",
    titles: "Which folder does each belong to?",
    other: "Another folder",
    path: (label: string) => `Folder for “${label}”`,
    hint: "Its full path",
    submit: "Start",
  },
  zh: {
    title: "这件事在哪个文件夹里做？",
    titles: "每件事分别在哪个文件夹里做？",
    other: "其他文件夹",
    path: (label: string) => `「${label}」的文件夹`,
    hint: "完整路径",
    submit: "开始",
  },
} as const;

const text = (value: string) => `{${JSON.stringify(value)}}`;

export function folderQuestion(requests: readonly string[], folders: readonly string[]): string {
  const t = WORDS[/\p{Script=Han}/u.test(requests.join("")) ? "zh" : "en"];
  const fields = requests.flatMap((request, i) => {
    // An answer comes back as "label: answer", so the label has no colon and is not repeated.
    const label = `${requests.length > 1 ? `${i + 1}. ` : ""}${oneLine(request, 60).replace(/[:：]/g, " ")}`;
    const bind = `folder${i + 1}`;
    if (folders.length === 0) {
      return [`<Input bind="${bind}" label=${text(label)} placeholder=${text(t.hint)} required />`];
    }
    return [
      `<Choice bind="${bind}" label=${text(label)} options={${JSON.stringify([...folders, t.other])}} required />`,
      `<Input bind="path${i + 1}" label=${text(t.path(label))} placeholder=${text(t.hint)} required show={${bind} == ${JSON.stringify(t.other)}} />`,
    ];
  });
  return [
    `<Form title=${text(requests.length > 1 ? t.titles : t.title)} submit=${text(t.submit)}>`,
    ...fields,
    "</Form>",
  ].join("\n");
}
