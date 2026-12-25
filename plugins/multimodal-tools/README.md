# Multimodal tools

Use the Project's models to write text, read an image, search the web, fetch a page, generate an image, a video or speech, and transcribe a recording. An Agent runs them with `penguin tools …` through the plugin's `multimodal-tools` Skill; the Web App uses the same tools for dictation and reading replies aloud.

Each tool runs on the model bound to it in the Project's model settings (image understanding uses the Project's vision model). Run `penguin tools list` to see which tools have a model. Every request is recorded with the Project's usage and priced like a chat request, under the Session that made it.

What a tool generates belongs to its Session: it is saved in the Project directory, and removed once the Session is gone. Local files reach a tool only through `--image`, `--audio` and `--ref`, and generated files are saved into `--out`. The Skill's [command examples](skills/multimodal-tools/SKILL.md) cover following, saving and cancelling a long run.

Image and video generation can start from reference images: pass up to 8 to `t2i` or `t2v` with `--ref <file>` (PNG, JPEG, GIF or WebP, checked by their bytes, at most 20 MiB each) or `--ref-url <http(s) URL>`, and the model makes the new image or video from the prompt and those images. Their Tokens are recorded as image input and priced at the model's image input price. A model its row marks without image input refuses them before anything is sent; turn image input on for the model in the model settings if it does take images, or bind one that does.

The plugin's second Skill, [`deep-research`](skills/deep-research/SKILL.md), builds a research project on search and fetch: it splits the question into sub-questions, hands the independent ones to subagents, reads primary sources rather than search snippets, keeps a source log, and writes a Markdown report with numbered sources into the Workspace (`research/<slug>/report.md`), with a short answer in the chat. It reads the web only through `penguin tools`, never the agent browser.

The plugin is preinstalled: its server module, which serves the commands and the Web App's routes, runs for every Project, and the models page's **Test connection** sends each tool model a request it takes.

The plugin also carries **Image Studio**, opened from the App Center or the Agent's tabs. Describe an image in the message box, optionally add up to 8 reference images for it to be based on, choose its aspect ratio and send it: each brief opens a Session of the Agent, which runs `penguin tools t2i` in it, and the studio shows and downloads the images that Session's runs generated. Select **Use as reference** on an image to base the next one on it. Reopen a brief from History to see its images again; a cancelled or failed brief stays there, marked as having no image. With the plugin off in the Project, earlier images stay viewable and new briefs wait until it is on again.
