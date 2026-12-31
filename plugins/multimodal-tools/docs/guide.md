# Multimodal tools

## When to use

The answer depends on the web, or the task needs an image, a video, speech, a transcript or a look at a picture.

## How

Read the `multimodal-tools` Skill for the commands (`penguin tools search`, `fetch`, `t2i` and the others) and `deep-research` for a report with sources. `penguin tools list` prints which tools have a model in this Project.

## Limits

- A tool without a model does not run. A person binds one in the Project's model settings.
- Every request costs money, recorded under the Session that made it. Images and video cost most: ask before you make many.
- It reads public pages. A site that needs a sign-in is for `penguin browser`.

## Extend

Another provider for a tool is another model bound to it, with no code. A new kind of tool is a change to this plugin's server module, or a plugin of its own with a command.
