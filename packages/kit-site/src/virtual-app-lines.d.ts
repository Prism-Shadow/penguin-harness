/** What is counted of the home page's apps while the site is built (vite.config.ts, scripts/lib/app-lines.mjs). */
declare module "virtual:app-lines" {
  export type AppName = "darkroom" | "florist" | "menu" | "returns" | "roast" | "wall"
  const counted: Record<AppName, { lines: number; kit: number; names: string[] }>
  export default counted
}
