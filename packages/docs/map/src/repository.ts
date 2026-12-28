import type { Text } from "./types";

/** What the tree of repositories draws, one group per purpose, top to bottom. */
export interface RepositoryGroup {
  id: string;
  title: Text;
  /** Place ids of the repositories in it, the ones with a guide first. */
  repositories: string[];
}

/** For somebody who wants to work in a repository: where things are, and how to begin. */
export interface RepositoryGuide {
  /** The place on the map this belongs to: `repositories/<name>`. */
  id: string;
  /** `owner/name` on GitHub. */
  github: string;
  /** The folders worth knowing, not all of them. */
  folders: { path: string; note: Text }[];
  /** What kind of contribution belongs here. */
  accepts: Text;
  /** How a merged change gets to the people who use it, and through which place on the map. */
  reaches: Text;
  via?: string;
  /** The Skills to develop with. `github` when the Skill lives in another repository. */
  skills: { name: string; path: string; note: Text; github?: string }[];
  /** The pages to read where there is no Skill, or beside it. */
  docs: { path: string; note: Text; github?: string }[];
  /** What the repository's copy button copies: the whole text, as it stands. */
  prompt: Text;
}
