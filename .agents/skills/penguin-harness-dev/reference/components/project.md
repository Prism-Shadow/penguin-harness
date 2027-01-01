# Project

The space people share: who may open it, its one configuration file, its command policy, and company mode, which runs organizations inside it. What the configuration says about models is `model.md`; accounts and sign-in are `library/auth`.

## Where it lives

| Path | Holds |
| --- | --- |
| `<root>/projects/<project>/.project_config.toml` | models, connections, defaults, command policy, mode 0600 |
| `<root>/projects/<project>/organizations/<org>/` | everything a company is |
| `library/project/src/` | access, lifecycle, members, config service, seed and migrations, policy and vault routes |
| `packages/core/src/state/project-config.ts` | the file as the SDK and the CLI read it |
| `packages/core/src/internal/command-policy*.ts`, `state/command-policy-defaults.ts` | the policy and its default rules |
| `library/organization/src/` | `files.ts` (formats), `store.ts` (disk), `runtime/` (scheduler, reconcile, budget, locks) |
| `packages/web/src/state/project.tsx`, `library/project/src/web/` | switcher, settings |
| `plugins/agent-company/` | how the employees behave, as Skills |

## Rules

Access
- One decision, in `access.ts`, for every route. Not a member: 404, so that nobody learns the Project exists. A member doing an owner's act: 403.
- Being an administrator opens no Project. Do not add a shortcut for it.
- Filter events and lists by the same decision, and end open streams when access is taken away.
- Check access first in every route, before the request says anything about what exists.

The config file
- The file is the only truth. The built-in catalog seeds it once and is never read when a request is built.
- Name a model by the pair `(provider, model_id)`, in two fields. Never join them, guess the provider or look it up by model id: a key would go to another vendor.
- On the server write through `project-config-service.ts` only (`writeRaw` drops the cache); `penguin config` writes the file itself through core, so expect it to change under you. Treat the table a read returns as immutable, and keep fields you do not know.
- Mask keys in every answer and never log them.
- Change the shape with a migration that runs once, in the server's read path, and keeps the user's values.

Command policy
- Off unless the file says `enabled = true`. When it is on it outranks every approval mode, `allow-all` and hooks included.
- `deny` wins over `ask` wherever they stand in the list.
- Screen both `exec_command` and what is typed through `input_command`: else one started shell goes around it.
- A pattern must compile in every supported browser and Node: no inline flags, lookbehind or named groups.
- It guards against accidents, not against an attacker. Do not describe it as a sandbox.

Company mode
- Files are truth; database tables are rebuilt from them on every pass. Report an invalid file and leave it: a person or an Agent edits those files.
- One writer per organization: every write takes the organization's lock, then runs a reconcile pass.
- Never make up for missed work: a slot that passed while the server was down is skipped.
- Facts such as who sent, when and what it cost are written by the server, not by an employee.
- Desk and ticket Sessions carry the source `company`, are in no session list and never wait for a person's approval.
- With the server switch off every organization route answers 404.
- What only a Skill asks for is guidance. State it as enforced only when the server refuses the opposite.

## Change together

- A config field: core's reader, the config service, its masking, the settings page, `penguin config`, `configuration.*.md`, and a migration when the old form is on disk. How long the old form is read is the owner's decision.
- A role or an owner-only act: the route, the web control that hides or disables it, the lists in `web-app.*.md`.
- A default policy rule: `command-policy-defaults.ts`, its tests with commands that must match and that must not, `configuration.*.md`.
- An organization file format: `files.ts`, the `company-*` Skills, `penguin org`, `company-mode.*.md`.

## Prove it

- `library/project/test/` (cache, seed, migrations, rename), core `command-policy.test.ts`, `library/project/test/project-command-policy.test.ts`.
- Access: server `dirs-access.test.ts`, `stream-access-revocation.test.ts`; policy asking a person: `session-policy-ask.test.ts`.
- Company: `library/organization/test/` (`organization-scenario.test.ts` runs whole days), server `organizations-routes.test.ts`, `organizations-delete.test.ts`, CLI `org-commands.test.ts`.
- Web: `project-switch.test.ts`, `project-boot-recovery.test.ts`, `company-*.test.ts`.

## Read more

- `packages/docs/content/configuration.en.md` (Project config, Command policy), `web-app.en.md` (Projects and members), `company-mode.en.md`
