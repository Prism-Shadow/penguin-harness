import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsup";
import { FAR_SIDE_SCRIPTS } from "../../scripts/far-side-scripts.mjs";
import { probeSitesDefine } from "../../scripts/probe-sites.mjs";
import { copyDocsBundle } from "../../scripts/docs-bundle.mjs";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  // Explicitly name entries to preserve subpath exports: "./api", "./lock",
  // "./initial-password" and "./reset-admin-password" (lock, initial-password and
  // reset-admin-password are side-effect-free for CLI pre-checks and the offline
  // admin-password rescue); "./secret-file" is the shared symlink-safe writer;
  // "./hmr/manifest" is the host-less harness.json reader the CLI's thin loader
  // resolves the current cli bundle through, "./cli-shim" is the shim module that also
  // answers "which entry runs this command" — the answer that loader and shim both act
  // on — and "./version-report" is the shared
  // assembler `penguin version` and GET /api/version both render (core plus that
  // same reader — no server). There is deliberately no
  // "./platform" subpath: src/hmr/entry.ts (this package's platform artifact
  // compile target — see its own module doc) is compiled straight from source by
  // esbuild in scripts/deploy.mjs, never through this package's published dist,
  // so it has no reason to be a tsup entry or a subpath export.
  entry: {
    index: "src/index.ts",
    "api/types": "src/api/types.ts",
    "ticket-id": "src/organization/ticket-id.ts",
    lock: "src/lock.ts",
    // "./start-progress": the start-progress line format the desktop app reads while it waits
    // for the port announcement — side-effect free, like the lock.
    "start-progress": "src/start-progress.ts",
    // "./machine-status": what `penguin server status` prints. A CONTROLLER runs that command
    // over ssh to ask a machine what it is, so the reader has to be importable without a
    // server — see src/machine-status.ts.
    "machine-status": "src/machine-status.ts",
    // "./model-catalog": the built-in model catalog. No Node dependency — it imports core's
    // browser-safe connection subpath and MMSP's credentials module alone — so the Web App, the
    // component gallery and the CLI bundle the same rows, groups and helpers the server seeds a
    // Project with.
    "model-catalog": "src/model-catalog/index.ts",
    "initial-password": "src/initial-password.ts",
    "reset-admin-password": "src/reset-admin-password.ts",
    "auth-token": "src/auth-token.ts",
    // "./session-scope": the session credential's pure route table and claim checks, which the
    // CLI's tests hold every `penguin org` write to.
    "auth/session-scope": "src/auth/session-scope.ts",
    "secret-file": "src/secret-file.ts",
    "hmr/manifest": "src/hmr/manifest.ts",
    "pushed-build": "src/hmr/pushed-build.ts",
    "harness-meta": "src/harness-meta.ts",
    "cli-shim": "src/services/cli-shim.ts",
    "version-report": "src/version-report.ts",
    // "./plugin": the surface plugin PACKAGES compile against. Plugins live outside
    // this bundle entirely — they are configuration resolved from the installation,
    // not platform capability.
    "plugin/index": "src/plugin/index.ts",
    // "./plugin/loader": the module resolver the CLI host shares — the plugin bases, the
    // Project closure and the table reader its `cli.commands` discovery reads plugins'
    // data halves through, without importing a package.
    "plugin/loader": "src/plugin/loader.ts",
    // "./cli/manifest": the server package's `cli.commands` data half — the declarations
    // the CLI host reads on every start to list and dispatch the serve group. Light on
    // purpose: nothing but the kernel decorators, so help never loads the service.
    "cli/module": "src/cli/module.ts",
    // "./cli/serve": the serve group's code half — `registerCliCommands`, imported by the
    // host only when a dispatch names one of the package's keys.
    "cli/serve": "src/cli/serve.ts",
    // "./cli": the five resource commands (agent/project/schedule/cost/config) and the
    // server-backed command code they share (connection client, sign-in session, table
    // renderer, approval parsing). The CLI's build collects their @Component contributions
    // and its commands import them back through this subpath.
    "cli/index": "src/cli/index.ts",
  },
  format: ["esm"],
  target: "node24",
  // PENGUIN_BUILD_JS_ONLY=1 skips the declarations: scripts/dev-prebuild.mjs builds this
  // package only so that the dev CLI's runtime imports of it resolve, and nothing at
  // runtime reads a .d.ts. The declaration pass is most of a full build's time. The
  // declarations an earlier full build left are kept rather than cleaned, so the CLI's and
  // the desktop's typecheck still find this package's types after a dev start.
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
  // Where each telemetry probe is recorded, for the performance panel's links (see that module).
  define: probeSitesDefine(["packages/server/src"]),
  // The hot-update mechanism is a package for the boundary, not for npm (it is `private`):
  // inlined here so this package's published dist stays self-contained. So is the theme-pack
  // validator, a private source package; its own dependencies (css-tree, fflate) stay imports and
  // are this package's dependencies. And so is the UI package's clean-baseline rule table, the
  // one subpath of it the server imports (`@prismshadow/penguin-ui/pack-rules`, which reaches
  // nothing but two small modules): the published UI package does not export it.
  noExternal: [
    // The domain libraries are server code by another address: a hot push ships the
    // server bundle alone, so its migrations and connection module ride in it.
    "@prismshadow/penguin-library-db",
    "@prismshadow/penguin-library-docs",
    "@prismshadow/penguin-library-setting",
    "@prismshadow/penguin-library-auth",
    "@prismshadow/penguin-library-observability",
    "@prismshadow/penguin-library-trace",
    "@prismshadow/penguin-library-project",
    "@prismshadow/penguin-library-session",
    "@prismshadow/penguin-library-messaging",
    "@prismshadow/penguin-library-organization",
    "@prismshadow/penguin-library-platform",
    "@prismshadow/penguin-library-plugin",
    "@prismshadow/penguin-library-agent",
    "@prismshadow/penguin-library-agent-api",
    "@prismshadow/penguin-library-http",
    "@prismshadow/penguin-library-machine",
    "@prismshadow/penguin-library-model",
    "@prismshadow/penguin-library-sandbox",
    "@prismshadow/penguin-library-terminal",
    "@prismshadow/penguin-library-workbench",
    // The CLI face: the `cli` subpath re-exports it, and the `lock` entry its lock reader.
    "@prismshadow/penguin-library-cli",
    "@prismshadow/penguin-library-workspace",

    "@prismshadow/penguin-hmr",
    "@prismshadow/penguin-theme-pack",
    "@prismshadow/penguin-ui",
  ],
  // Scripts that run somewhere else, as REAL files beside the bundles: the release installers
  // a remote install feeds to the far side (the one thing that has to arrive before the CLI
  // does; everything after is a `penguin` subcommand the machine already has). Each is
  // resolved next to this module at runtime, so each has to exist in dist/ —
  // which `files: ["dist"]` is what npm ships. tsup only emits its entries, and these are
  // copied and never imported, so nothing in the module graph would pull them along. A
  // missing source throws here, failing the build rather than shipping a package whose
  // Machines page dies at "prepare the installer".
  //
  // The SET comes from scripts/far-side-scripts.mjs, shared with the hot push that has to
  // ship the same one (see that module): two hand-kept copies drifted once already.
  onSuccess: async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const repo = path.join(here, "..", "..");
    for (const { name, from } of FAR_SIDE_SCRIPTS) {
      fs.copyFileSync(path.join(repo, from), path.join(here, "dist", name));
    }
    if (!jsOnly) copyDocsBundle(repo, path.join(here, "dist"));
  },
});
