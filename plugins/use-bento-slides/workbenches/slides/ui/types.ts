// A Bento document as this page reads it. The editor's own fields beyond these pass through.

export interface DeckElement {
  id: string;
  type: string;
  role?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  html?: string;
  fill?: string;
  color?: string;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  lineHeight?: number;
  [key: string]: unknown;
}
export interface Slide {
  id: string;
  background?: string;
  notes?: string;
  elements?: DeckElement[];
  [key: string]: unknown;
}
export interface DeckDoc {
  title?: string;
  size?: { width: number; height: number };
  theme?: { background?: string; color?: string; accent?: string; fontFamily?: string };
  assets?: Record<string, string>;
  slides: Slide[];
  [key: string]: unknown;
}

/** A slide with what of its deck it takes its look from. */
export interface Cover extends Pick<DeckDoc, "size" | "theme"> {
  slide: Slide;
}

/** A deck as the list has it. */
export interface DeckRow {
  id: string;
  title: string;
  slides: number;
  mtimeMs: number;
  /** Its first slide, for the picture; null where that is too big for a list. */
  cover?: Cover | null;
}
export interface Version {
  name: string;
  at: number;
  by: "agent" | "editor";
}
export interface TalkMessage {
  role: "user" | "assistant" | "error";
  text: string;
  at?: string;
}
export interface Talk {
  sessionId: string | null;
  status: string | null;
  messages: TalkMessage[];
}
export interface ModelRef {
  provider: string;
  modelId: string;
}
export interface Model extends ModelRef {
  label?: string;
  /** The model's mark as the app's picker draws it; absent from an app older than the field. */
  mark?: { path: string; color: string | null } | null;
}
