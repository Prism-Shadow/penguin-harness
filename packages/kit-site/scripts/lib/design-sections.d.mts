export const INTRO: string
export const SOURCE_RE: RegExp
export interface DesignSection {
  heading: string
  raw: string
  body: string
}
export function splitSections(md: string): DesignSection[]
export function titleOf(md: string): string
export function rawSections(md: string, headings: string[]): string
export function sourceOf(section: DesignSection): { heading: string; hash: string } | null
export function stripSourceMarkers(text: string): string
