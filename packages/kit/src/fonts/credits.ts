/**
 * The bundled fonts' credits, for the app's Credits page: each face the package ships, which
 * themes name it by default, where it comes from, and its licence — title and full text. The
 * licences are the texts in `LICENSES/` (the mirror `scripts/sync-font-licenses.mjs` keeps and
 * `font-licenses.test.ts` holds to the packages), imported whole, so the page shows the very
 * text that ships beside the font files. A test holds this list to that directory: every text
 * credited once, every credit naming its licence, the vendored font's title and source equal to
 * `vendored-fonts.json`.
 *
 * MiSans's licence asks the software to credit the font; the sentence that does so is UI copy
 * and lives in the app's dictionaries, on the same page.
 *
 * The icon families the package's drawings come from are credited on the same page
 * (`ICON_CREDITS`, below), their licence texts in `icons/`, imported
 * whole the same way.
 */
import { THEME_IDS } from "../themes/tokens";
import type { ThemeId } from "../themes/tokens";
import { THEME_FONTS } from "../themes/boot";
import type { BundledFontName } from "../themes/boot";
import ibmPlexSans from "./LICENSES/ibm-plex-sans.txt?raw";
import ibmPlexSansCondensed from "./LICENSES/ibm-plex-sans-condensed.txt?raw";
import jetbrainsMono from "./LICENSES/jetbrains-mono.txt?raw";
import misans from "./LICENSES/misans.txt?raw";
import monaSans from "./LICENSES/mona-sans.txt?raw";
import notoSansSc from "./LICENSES/noto-sans-sc.txt?raw";
import shantellSans from "./LICENSES/shantell-sans.txt?raw";
import lxgwWenkaiGbScreen from "./LICENSES/lxgw-wenkai-gb-screen.txt?raw";
import geist from "./LICENSES/geist.txt?raw";
import geistMono from "./LICENSES/geist-mono.txt?raw";
import kubai from "./icons/kubai.txt?raw";
import lucide from "./icons/lucide.txt?raw";
import octicons from "./icons/octicons.txt?raw";
import simpleIcons from "./icons/simple-icons.txt?raw";

export interface FontCredit {
  /** The licence file's name in `LICENSES/`, without the extension. */
  readonly id: string;
  /** The family's display name. */
  readonly family: string;
  /** The themes that name the family by default; empty for a face only the pairing offers. */
  readonly themes: readonly ThemeId[];
  /** The npm package the face arrives through, or the vendor's download for a vendored face. */
  readonly source: string;
  readonly licenseTitle: string;
  readonly licenseText: string;
}

const OFL = "SIL Open Font License 1.1";

/** The vendored face's manifest entry (`vendored-fonts.json`), spelled here so the list is plain data. */
export const MISANS_LICENSE_TITLE = "MiSans Font Intellectual Property License Agreement";
export const MISANS_SOURCE = "https://hyperos.mi.com/font-download/MiSans.zip";

const namedBy = (family: BundledFontName): readonly ThemeId[] =>
  THEME_IDS.filter((id) => Object.values(THEME_FONTS[id]).includes(family));

export const FONT_CREDITS: readonly FontCredit[] = [
  {
    id: "mona-sans",
    family: "Mona Sans",
    themes: namedBy("Mona Sans"),
    source: "@fontsource-variable/mona-sans",
    licenseTitle: OFL,
    licenseText: monaSans,
  },
  {
    id: "jetbrains-mono",
    family: "JetBrains Mono",
    themes: namedBy("JetBrains Mono"),
    source: "@fontsource-variable/jetbrains-mono",
    licenseTitle: OFL,
    licenseText: jetbrainsMono,
  },
  {
    id: "misans",
    family: "MiSans",
    themes: namedBy("MiSans"),
    source: MISANS_SOURCE,
    licenseTitle: MISANS_LICENSE_TITLE,
    licenseText: misans,
  },
  {
    id: "ibm-plex-sans",
    family: "IBM Plex Sans",
    themes: namedBy("IBM Plex Sans"),
    source: "@fontsource-variable/ibm-plex-sans",
    licenseTitle: OFL,
    licenseText: ibmPlexSans,
  },
  {
    // Declared in Console's `fonts.css` and named by no theme since its uppercase condensed h1
    // went; its files still ship until the dependency is dropped, so it is still credited.
    id: "ibm-plex-sans-condensed",
    family: "IBM Plex Sans Condensed",
    themes: [],
    source: "@fontsource/ibm-plex-sans-condensed",
    licenseTitle: OFL,
    licenseText: ibmPlexSansCondensed,
  },
  {
    id: "noto-sans-sc",
    family: "Noto Sans SC",
    themes: namedBy("Noto Sans SC"),
    source: "@fontsource-variable/noto-sans-sc",
    licenseTitle: OFL,
    licenseText: notoSansSc,
  },
  {
    id: "shantell-sans",
    family: "Shantell Sans",
    themes: namedBy("Shantell Sans"),
    source: "@fontsource-variable/shantell-sans",
    licenseTitle: OFL,
    licenseText: shantellSans,
  },
  {
    // Vendored: the GB2312 slices of the font's web release (`vendored-fonts.json`), under the
    // OFL with the author's permission for web-delivery subsets to keep the font's name.
    id: "lxgw-wenkai-gb-screen",
    family: "LXGW WenKai GB Screen",
    themes: namedBy("LXGW WenKai GB Screen"),
    source: "https://github.com/lxgw/LxgwWenKai-Screen",
    licenseTitle: OFL,
    licenseText: lxgwWenkaiGbScreen,
  },
  {
    // The kit's own faces, for a page without a theme; no theme names them.
    id: "geist",
    family: "Geist",
    themes: [],
    source: "@fontsource-variable/geist",
    licenseTitle: OFL,
    licenseText: geist,
  },
  {
    id: "geist-mono",
    family: "Geist Mono",
    themes: [],
    source: "@fontsource-variable/geist-mono",
    licenseTitle: OFL,
    licenseText: geistMono,
  },
];

export interface IconCredit {
  /** The licence file's name in `icons/`, without the extension. */
  readonly id: string;
  /** The icon family's display name. */
  readonly name: string;
  /** The themes that draw the family's icons. */
  readonly themes: readonly ThemeId[];
  /** Where the drawings come from. */
  readonly source: string;
  readonly licenseTitle: string;
  readonly licenseText: string;
}

/**
 * The icon families in the app, credited beside the fonts. Lucide draws every icon of the kit,
 * Kubai the sidebar's and the settings' icons, Simple Icons the marks of model providers, each in
 * every theme. Octicons are GitHub's path data, which the old library still brings to Agents'
 * older pages. Kubai's line icons may hold material of Lucide and Feather, whose notices are
 * Lucide's text.
 */
export const ICON_CREDITS: readonly IconCredit[] = [
  {
    id: "octicons",
    name: "Octicons",
    themes: [],
    source: "https://github.com/primer/octicons",
    licenseTitle: "MIT License",
    licenseText: octicons,
  },
  {
    id: "lucide",
    name: "Lucide",
    themes: THEME_IDS,
    source: "https://github.com/lucide-icons/lucide",
    licenseTitle: "ISC License",
    licenseText: lucide,
  },
  {
    id: "kubai",
    name: "Kubai Icons",
    themes: THEME_IDS,
    source: "https://github.com/kubai087/kubai-icons",
    licenseTitle: "MIT License",
    licenseText: kubai,
  },
  {
    id: "simple-icons",
    name: "Simple Icons",
    themes: THEME_IDS,
    source: "https://github.com/simple-icons/simple-icons",
    licenseTitle: "CC0 1.0 Universal",
    licenseText: simpleIcons,
  },
];
