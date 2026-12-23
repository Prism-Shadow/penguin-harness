#!/usr/bin/env node
/**
 * Whether a tag is a release or a release candidate, and what the release workflow does
 * differently for a candidate (.github/workflows/release.yml).
 *
 *   node scripts/release-channel.mjs resolve <tag>
 *       `candidate=true` or `candidate=false`, for $GITHUB_OUTPUT. Fails on a tag that is neither
 *       form.
 *   node scripts/release-channel.mjs notes <tag> <file>
 *       writes a candidate's GitHub Release text; GitHub's list of merged pull requests follows it.
 *
 * A candidate is `v<major>.<minor>.<patch>-rc.<N>`, N from 1. No other pre-release form is
 * published: npm's `rc` tag, the mirror's rc.json and the update checks know this one.
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const NUMBER = "(0|[1-9]\\d*)";
const TAG = new RegExp(`^v${NUMBER}\\.${NUMBER}\\.${NUMBER}(?:-rc\\.([1-9]\\d*))?$`);
const REPO_URL = "https://github.com/Prism-Shadow/penguin-harness";

/** What the release workflow publishes `tag` as. Throws on a tag it does not publish. */
export function releaseChannel(tag) {
  const match = TAG.exec(tag);
  if (match === null) {
    throw new Error(
      `${tag} is neither a release (v0.3.0) nor a release candidate (v0.3.0-rc.1, counted from 1). ` +
        "Nothing is published from it.",
    );
  }
  const candidate = match[4] !== undefined;
  return {
    candidate,
    version: tag.slice(1),
    release: `${match[1]}.${match[2]}.${match[3]}`,
  };
}

/** The text of a candidate's GitHub Release: what it is, how to try it, how to leave it. */
export function candidateNotes(tag) {
  const { candidate, version, release } = releaseChannel(tag);
  if (!candidate)
    throw new Error(`${tag} is a release: its text is changelog/${release}/RELEASE.md`);
  const download = `${REPO_URL}/releases/download/${tag}`;
  return `**This is a release candidate of ${release}, published for testing.** Nobody is updated to it: whoever runs a release keeps being offered releases only. Once you install it, you are offered the next candidates and then ${release} itself, and from there on releases again.

## Install

- Desktop: download the installer for your system below.
- macOS and Linux: \`curl -fsSL ${download}/install.sh | sh\`
- Windows (PowerShell): \`irm ${download}/install.ps1 | iex\`
- An existing command-line install: \`penguin update --release ${tag}\`
- npm: \`npm install -g @prismshadow/penguin-cli@${version}\`

A candidate opens the same data as your installed version and may upgrade it, and an older version is not promised to read it afterwards. Back up \`~/.penguin/data\` first, or point \`PENGUIN_HOME\` at another folder. To leave early, install a release by its version, for example with \`penguin update --release\`.

## What to test

The changes since the last release are described in [\`changelog/unreleased\`](${REPO_URL}/tree/${tag}/changelog/unreleased). Please [open an issue](${REPO_URL}/issues/new/choose) for anything that breaks, and name the version \`${version}\`.
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, tag = "", file] = process.argv.slice(2);
  try {
    if (command === "resolve") {
      console.log(`candidate=${releaseChannel(tag).candidate}`);
    } else if (command === "notes" && file) {
      fs.writeFileSync(file, candidateNotes(tag));
    } else {
      throw new Error("usage: release-channel.mjs resolve <tag> | notes <tag> <file>");
    }
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}
