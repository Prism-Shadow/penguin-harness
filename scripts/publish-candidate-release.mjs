#!/usr/bin/env node
/**
 * Publishes a release candidate's GitHub Release, which release.yml leaves as a draft with its
 * files attached.
 *
 *   node scripts/publish-candidate-release.mjs <tag>
 *
 * The repository's releases are immutable: from the moment one is published it takes no more
 * files. The action that creates it keeps a release a draft until every upload is done, but
 * publishes a pre-release first and uploads afterwards, which GitHub then refuses. So a
 * candidate is asked for as a draft, and this step makes it public once every file the job built
 * is on it, whole: the patterns in RELEASE_FILES, one a line, the same the action was given.
 *
 * It may be run again: a draft is read and published anew, and a candidate that is already
 * public with all its files is left as it is.
 *
 * Needs GH_TOKEN with write access to the repository's contents, without which GitHub shows no
 * draft, and GITHUB_REPOSITORY; GITHUB_API_URL is Actions' own.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { releaseChannel } from "./release-channel.mjs";

const TRIES = 5;

/** One GitHub API answer. A failure that may pass, and only that, is tried again. */
async function github(route, init = {}) {
  const base = process.env.GITHUB_API_URL ?? "https://api.github.com";
  const url = `${base}/repos/${process.env.GITHUB_REPOSITORY}/${route}`;
  for (let attempt = 1; ; attempt++) {
    let failure;
    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${process.env.GH_TOKEN}`,
          "x-github-api-version": "2022-11-28",
        },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return await response.json();
      failure = `HTTP ${response.status} ${(await response.text()).slice(0, 300)}`;
      if (response.status < 500 && response.status !== 429) attempt = TRIES;
    } catch (error) {
      failure = error.message;
    }
    if (attempt >= TRIES) throw new Error(`${init.method ?? "GET"} ${route}: ${failure}`);
    await sleep(attempt * 1000);
  }
}

/** Every row of a paged list. */
async function every(route) {
  const rows = [];
  for (let page = 1; ; page++) {
    const batch = await github(`${route}?per_page=100&page=${page}`);
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
}

/** The files the patterns name, by the name they are attached under. A pattern that names none is a file missing. */
function builtFiles(patterns) {
  const files = new Map();
  for (const pattern of patterns) {
    const found = fs.globSync(pattern);
    if (found.length === 0) throw new Error(`no file matches ${pattern}, which a release carries`);
    for (const file of found) files.set(path.basename(file), file);
  }
  return files;
}

/** What keeps `assets` from being the built files. */
function shortcomings(files, assets) {
  const attached = new Map(assets.map((asset) => [asset.name, asset]));
  const problems = [];
  for (const [name, file] of files) {
    const asset = attached.get(name);
    const bytes = fs.readFileSync(file);
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    if (asset === undefined) problems.push(`${name} is not attached`);
    else if (asset.state !== "uploaded") problems.push(`${name} is ${asset.state}, not uploaded`);
    else if (asset.size !== bytes.length || (asset.digest && asset.digest !== digest))
      problems.push(`${name} is not the file this job built`);
  }
  return problems;
}

async function publish(tag) {
  if (!releaseChannel(tag).candidate) {
    throw new Error(`${tag} is a release, which the action publishes itself once it is complete`);
  }
  const patterns = (process.env.RELEASE_FILES ?? "").split("\n").map((line) => line.trim());
  const files = builtFiles(patterns.filter(Boolean));
  if (files.size === 0) throw new Error("RELEASE_FILES names no file");

  const releases = (await every("releases")).filter((release) => release.tag_name === tag);
  if (releases.length !== 1) {
    throw new Error(
      `GitHub holds ${releases.length} releases for ${tag}, not one. ` +
        (releases.length === 0 ? "Re-run the job." : "Delete the drafts, then re-run the job."),
    );
  }
  const { id, draft } = releases[0];
  const problems = shortcomings(files, await every(`releases/${id}/assets`));
  if (problems.length > 0) {
    throw new Error(
      `the ${draft ? "draft" : "published release"} of ${tag} is incomplete:\n  ${problems.join("\n  ")}`,
    );
  }
  if (draft) {
    await github(`releases/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ draft: false, prerelease: true, make_latest: "false" }),
    });
  }
  const now = await github(`releases/${id}`);
  if (now.draft || !now.prerelease) {
    throw new Error(`${tag} is ${now.draft ? "still a draft" : "not marked as a pre-release"}`);
  }
  console.log(
    `${tag} is ${draft ? "published" : "already published"} as a pre-release with all ${files.size} files: ${now.html_url}`,
  );
}

try {
  const [tag] = process.argv.slice(2);
  if (!tag) throw new Error("usage: publish-candidate-release.mjs <tag>");
  await publish(tag);
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
