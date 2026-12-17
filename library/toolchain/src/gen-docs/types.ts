import type {
  MdSessionWorkbenchSummary,
  MdSlotContributorSummary,
  MdSystemAppSummary,
} from "../docs-schema.js";

export interface GenDocsOptions {
  readonly projects: string[];
  readonly outDir: string;
  readonly sourceRoots: string[];
  readonly checkOnly: boolean;
}

export interface ParsedJsDoc {
  summary: string;
  markdown: string;
}

export interface ExtractedMember {
  name: string;
  kind: "method" | "property";
  sig: string;
  summary: string;
}

export interface ExtractedNode {
  kind: "module" | "component";
  name: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  uses: Array<{ field: string; type: string; from: string | null }>;
  provides: Array<{ field: string; type: string }>;
  binds: Array<{ field: string; id: string; type: string }>;
  exports: string[];
  contributes: Record<string, unknown>;
  methods: ExtractedMember[];
}

export interface ExtractedIface {
  name: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  members: ExtractedMember[];
}

export interface ExtractedHttp {
  cls: string;
  slug: string;
  file: string;
  line: number;
  doc: ParsedJsDoc;
  entries: Array<{
    slot?: "routes" | "mounts";
    id: string;
    prefix: string;
    auth: string;
    order: string | number;
    origin: string;
  }>;
  endpoints: Array<{
    method: string;
    path: string;
    auth?: string;
    file?: string;
    line: number;
    mountPrefix?: string;
    entryId?: string;
  }>;
}

export interface ExtractedCli {
  name: string;
  slug: string;
  slot: string;
  file: string;
  line: number;
  brief: string;
  subcommands: string[];
  options: Array<{ flag: string; desc: string; required?: boolean }>;
}

export interface ExtractedWorkbench {
  name: string;
  slug: string;
  relDir: string;
  title: string;
  version: string;
  appCenter: boolean;
  onboarding: boolean;
  doc: ParsedJsDoc;
  tabs: Array<{ id: string; key: string; title: string; renderer: string }>;
  modules: Array<{ name: string; requires: string[]; provides: string[]; contributes: string[] }>;
}

export interface ExtractedPackageDocs {
  pkg: string;
  pkgDesc: string;
  pSlug: string;
  card: Record<string, unknown> | undefined;
  modules: ExtractedNode[];
  components: ExtractedNode[];
  ifaces: ExtractedIface[];
  http: ExtractedHttp[];
  cli: ExtractedCli[];
  workbenches: ExtractedWorkbench[];
  systemApps: MdSystemAppSummary[];
  sessionWorkbenches: MdSessionWorkbenchSummary[];
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}
