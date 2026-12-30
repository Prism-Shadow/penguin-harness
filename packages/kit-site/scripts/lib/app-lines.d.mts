export interface Counted {
  lines: number
  drawing: number
  kit: number
  names: string[]
}
export function count(app: string, art?: string): Counted
export function countAll(): Record<string, Counted>
