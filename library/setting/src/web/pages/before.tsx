/**
 * What the Settings dialog drew, on the page that has it now. Each of these goes with the commit that
 * draws its page anew.
 */

import { GeneralSection } from "../general-section";
import type { PageProps } from "./page";

export function BeforeGeneral(_props: PageProps) {
 return <GeneralSection />;
}
