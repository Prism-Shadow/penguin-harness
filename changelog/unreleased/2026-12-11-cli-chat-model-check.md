# `penguin chat` says at once when its model cannot run, with the command that fixes it

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `cli`
- **PR:** [#2164](https://github.com/Prism-Shadow/penguin-harness/pull/2164)

[中文版](2026-12-11-cli-chat-model-check.zh.md)

- When a new chat opens, it reads the Project's models and checks the model the Session will run on: the one named with `--model-id`, else the Project's default. If the Project has no default model, the model is not one of the Project's, or no API key reaches it, one line under the banner says so and names the `penguin config model` command that fixes it, before any message is typed. With no key, the command sets the group's key (`penguin config model add --provider <group> --api-key <key>`), or the model's own when the model stores a base URL of its own, and the line also names the environment variable the server would read the key from when there is one. A model whose endpoint is called without a key, such as an open vLLM or MMSP server, needs none. The commands carry `--project-id` outside the default Project, and against a remote `--server` the line says to run them on that machine.
- A model picked with `/switch-model` before the first message is checked the same way.
- `run`, `chat` and the other commands now word the server's `model_credential_missing` refusal with the `penguin config model add … --api-key` command, as they already did for `no_default_model`, instead of "Configure it on the Models page first". The Web App's wording is unchanged.
- The banner's model reads "none (the Project has no default model)" when there is no default; the line under it gives the commands.
