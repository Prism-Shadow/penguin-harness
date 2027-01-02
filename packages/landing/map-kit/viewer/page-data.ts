/** What the script has written into this page (../src/html.ts). */
import type { PageData } from "../src/page";

export const page = JSON.parse(document.getElementById("map-data")!.textContent!) as PageData;
